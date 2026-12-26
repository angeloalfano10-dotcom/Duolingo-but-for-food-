import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { cookRemote } from '../cook-remote.ts';
import { listRemote } from '../list-remote.ts';
import { offlineData, sqliteJournalStore, SyncFailure } from '../offline.ts';

const onion = {
  id: 'onions',
  name: 'Onion',
  amount: '3',
  aisle: 'Produce',
  forDishes: ['dish-1'],
  probablyHave: false,
  ticked: false,
};

const bread = {
  id: 'bread',
  name: 'Bread',
  amount: '2',
  aisle: 'Bakery',
  forDishes: ['dish-2'],
  probablyHave: false,
  ticked: false,
};

function c8Server(initial = [onion, bread]) {
  const items = new Map(initial.map((item) => [item.id, { ...item, forDishes: [...item.forDishes] }]));
  const versions = new Map(initial.map((item) => [item.id, 1]));
  const mutations = new Map();
  const calls = [];
  let listError = null;
  let versionsError = null;
  let tickError = null;
  let tickResult;

  const server = {
    items,
    revisions: versions,
    mutations,
    calls,
    setListError(error) {
      listError = error;
    },
    setVersionsError(error) {
      versionsError = error;
    },
    setTickError(error) {
      tickError = error;
    },
    setTickResult(value) {
      tickResult = value;
    },
    async rpc(name, args) {
      calls.push({ name, args });
      if (name === 'get_shopping_list') {
        if (listError) return { data: null, error: listError };
        return {
          data: [...items.values()].map((item) => ({ ...item, forDishes: [...item.forDishes] })),
        };
      }
      if (name === 'tick_shopping_item') {
        if (tickError) return { data: null, error: tickError };
        if (tickResult !== undefined) return { data: tickResult };
        const { item: id, ticked, expected_version: expected, mutation_id: mutationId } = args;
        const prior = mutations.get(mutationId);
        if (prior) {
          if (prior.item !== id || prior.ticked !== ticked) {
            return {
              data: null,
              error: { code: '23505', message: 'This tick was already sent with different data.' },
            };
          }
          return { data: prior.version };
        }
        const item = items.get(id);
        if (!item) {
          return { data: null, error: { code: '42501', message: 'List item unavailable.' } };
        }
        const version = versions.get(id);
        if (expected !== null && expected !== undefined && version !== expected) {
          return {
            data: null,
            error: { code: '40001', message: 'The list item changed on another phone.' },
          };
        }
        if (item.ticked !== ticked) {
          item.ticked = ticked;
          versions.set(id, version + 1);
        }
        const resulting = versions.get(id);
        mutations.set(mutationId, { item: id, ticked, version: resulting });
        return { data: resulting };
      }
      return { data: null, error: { code: '42883', message: `Unknown function ${name}` } };
    },
    async versions(household) {
      calls.push({ name: 'versions', household });
      if (versionsError) return { data: null, error: versionsError };
      return { data: [...versions.entries()].map(([id, version]) => ({ id, version })) };
    },
  };
  return server;
}

async function expectFailure(promise, kind) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof SyncFailure, `expected SyncFailure, got ${error}`);
    assert.equal(error.kind, kind);
    return true;
  });
}

async function memoryStore() {
  const db = new DatabaseSync(':memory:');
  const store = await sqliteJournalStore({
    execAsync: async (sql) => db.exec(sql),
    getFirstAsync: async (sql, ...args) => db.prepare(sql).get(...args) ?? null,
    getAllAsync: async (sql, ...args) => db.prepare(sql).all(...args),
    runAsync: async (sql, ...args) => db.prepare(sql).run(...args),
  });
  return { db, store };
}

test('listRemote joins C8 list rows with their item revisions', async () => {
  const server = c8Server();
  const remote = listRemote({ household: 'home', rpc: server.rpc, versions: server.versions });

  const list = await remote.list();
  assert.deepEqual(
    list.map(({ item, revision }) => ({ id: item.id, revision })),
    [
      { id: 'onions', revision: '1' },
      { id: 'bread', revision: '1' },
    ],
  );
  assert.deepEqual(server.calls.map((call) => call.name), ['get_shopping_list', 'versions']);
  assert.deepEqual(server.calls[0].args, { household: 'home' });
  assert.equal(server.calls[1].household, 'home');

  list[0].item.forDishes.push('extra');
  assert.deepEqual(server.items.get('onions').forDishes, ['dish-1']);
});

test('listRemote classifies read failures and malformed replies', async () => {
  const server = c8Server();
  const remote = listRemote({ household: 'home', rpc: server.rpc, versions: server.versions });

  server.setListError({ code: '42501', message: 'Household unavailable.' });
  await expectFailure(remote.list(), 'rejected');
  server.setListError(null);

  server.setVersionsError({ message: 'Failed to fetch', status: 0 });
  await expectFailure(remote.list(), 'retry');
  server.setVersionsError(null);

  const malformed = listRemote({
    household: 'home',
    rpc: async () => ({ data: [{ id: 'onions' }] }),
    versions: server.versions,
  });
  await expectFailure(malformed.list(), 'retry');

  const missingRevision = listRemote({
    household: 'home',
    rpc: async () => ({ data: [onion] }),
    versions: async () => ({ data: [] }),
  });
  await expectFailure(missingRevision.list(), 'retry');

  const badRevision = listRemote({
    household: 'home',
    rpc: async () => ({ data: [onion] }),
    versions: async () => ({ data: [{ id: 'onions', version: 0 }] }),
  });
  await expectFailure(badRevision.list(), 'retry');
});

test('listRemote ticks with the revision and mutation ID, then reloads the item', async () => {
  const server = c8Server();
  const remote = listRemote({ household: 'home', rpc: server.rpc, versions: server.versions });

  const updated = await remote.tick('onions', true, '1', 'mut-1');
  assert.equal(updated.item.id, 'onions');
  assert.equal(updated.item.ticked, true);
  assert.equal(updated.revision, '2');

  const tickCall = server.calls.find((call) => call.name === 'tick_shopping_item');
  assert.deepEqual(tickCall.args, {
    item: 'onions',
    ticked: true,
    expected_version: 1,
    mutation_id: 'mut-1',
  });
  assert.equal(server.calls.filter((call) => call.name === 'get_shopping_list').length, 1);
});

test('listRemote carries the optional ticker display name and rejects malformed names', async () => {
  const server = c8Server();
  const remote = listRemote({ household: 'home', rpc: server.rpc, versions: server.versions });
  const before = await remote.list();
  assert.equal('tickedByName' in before[0].item, false);

  server.items.get('onions').tickedByName = 'Sam';
  const updated = await remote.tick('onions', true, '1', 'mut-name');
  assert.equal(updated.item.tickedByName, 'Sam');
  assert.equal('tickedByName' in updated.item, true);

  const malformed = listRemote({
    household: 'home',
    rpc: async () => ({ data: [{ ...onion, tickedByName: '   ' }] }),
    versions: async () => ({ data: [{ id: 'onions', version: 1 }] }),
  });
  await expectFailure(malformed.list(), 'retry');
});

test('listRemote replay and conflicts follow C8 tick rules', async () => {
  const server = c8Server();
  const remote = listRemote({ household: 'home', rpc: server.rpc, versions: server.versions });

  const first = await remote.tick('onions', true, '1', 'mut-1');
  assert.equal(first.revision, '2');

  const replay = await remote.tick('onions', true, '1', 'mut-1');
  assert.equal(replay.revision, '2');
  assert.equal(server.revisions.get('onions'), 2);

  await expectFailure(remote.tick('onions', false, '1', 'mut-1'), 'conflict');
  await expectFailure(remote.tick('onions', false, '1', 'mut-2'), 'conflict');
  assert.equal(server.items.get('onions').ticked, true);

  server.setTickError({ message: 'Failed to fetch' });
  await expectFailure(remote.tick('onions', false, '2', 'mut-3'), 'retry');
  server.setTickError({ code: '42501', message: 'Household unavailable.' });
  await expectFailure(remote.tick('onions', false, '2', 'mut-4'), 'rejected');
  server.setTickError(null);

  const network = listRemote({
    household: 'home',
    rpc: async () => {
      throw new Error('offline');
    },
    versions: server.versions,
  });
  await expectFailure(network.tick('onions', false, '2', 'mut-5'), 'retry');

  const before = server.calls.filter((call) => call.name === 'tick_shopping_item').length;
  await expectFailure(remote.tick('onions', false, 'r1', 'mut-6'), 'rejected');
  assert.equal(server.calls.filter((call) => call.name === 'tick_shopping_item').length, before);

  server.setTickResult('not-a-version');
  await expectFailure(remote.tick('onions', false, '2', 'mut-7'), 'retry');
  server.setTickResult(undefined);

  const vanished = listRemote({
    household: 'home',
    rpc: async (name) => (name === 'tick_shopping_item' ? { data: 2 } : { data: [] }),
    versions: async () => ({ data: [] }),
  });
  await expectFailure(vanished.tick('onions', false, '1', 'mut-8'), 'retry');
});

test('cookRemote sends the C3 arguments and classifies failures', async () => {
  const calls = [];
  const remote = cookRemote({
    household: 'home',
    photoKey: async (uri, mutationId) => `${mutationId}:${uri}`,
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: 'cook-1' };
    },
  });
  const cook = {
    title: 'Curry',
    cookedAt: '2026-12-20T00:00:00Z',
    dishId: 'dish-1',
    versionId: 'version-1',
    photoUrl: 'file:///photo.jpg',
    feedback: 'Nice',
    eaterIds: ['person-1'],
  };
  assert.equal(await remote(cook, 'mut-1'), 'cook-1');
  assert.deepEqual(calls[0], {
    name: 'save_recipe_cook',
    args: {
      household: 'home',
      cook_title: 'Curry',
      cook_time: '2026-12-20T00:00:00Z',
      dish: 'dish-1',
      version: 'version-1',
      photo: 'mut-1:file:///photo.jpg',
      notes: 'Nice',
      eaters: ['person-1'],
      mutation_id: 'mut-1',
    },
  });

  const minimal = { title: 'Soup', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [] };
  const failing = (response) => cookRemote({
    household: 'home',
    photoKey: async () => '',
    rpc: async () => response,
  });
  await expectFailure(
    failing({ data: null, error: { code: '23505', message: 'Changed retry' } })(minimal, 'm2'),
    'conflict',
  );
  await expectFailure(
    failing({ data: null, error: { code: '42501', message: 'Unauthorized' } })(minimal, 'm3'),
    'rejected',
  );
  await expectFailure(
    failing({ data: null, error: { message: 'Failed to fetch' } })(minimal, 'm4'),
    'retry',
  );
  await expectFailure(failing({ data: null })(minimal, 'm5'), 'retry');

  const throwing = cookRemote({
    household: 'home',
    photoKey: async () => '',
    rpc: async () => {
      throw new Error('offline');
    },
  });
  await expectFailure(throwing(minimal, 'm6'), 'retry');
});

test('offline queue applies multiple list ticks in order after reconstruction', async () => {
  const { db, store } = await memoryStore();
  const server = c8Server();
  const remote = listRemote({ household: 'home', rpc: server.rpc, versions: server.versions });
  let next = 0;
  let connected = true;
  const options = {
    actor: 'me',
    household: 'home',
    store,
    online: () => connected,
    now: () => 1000,
    newId: () => `tick-${++next}`,
    api: { cooks: async () => [], propose: async (input) => input },
    remote: { saveCook: async () => 'unused', ...remote },
  };

  let data = offlineData(options);
  await data.api.list();
  connected = false;
  await data.api.tickItem('onions', true);
  await data.api.tickItem('onions', false);
  await data.api.tickItem('onions', true);
  data = offlineData(options);
  assert.equal((await data.api.list())[0].ticked, true);

  connected = true;
  await data.flush();
  const tickCalls = server.calls.filter((call) => call.name === 'tick_shopping_item');
  assert.equal(tickCalls.length, 3);
  assert.deepEqual(tickCalls.map((call) => call.args.expected_version), [1, 2, 3]);
  assert.deepEqual(tickCalls.map((call) => call.args.mutation_id), ['tick-1', 'tick-2', 'tick-3']);
  assert.equal(server.items.get('onions').ticked, true);
  assert.equal(server.revisions.get('onions'), 4);
  assert.deepEqual(await data.pending(), []);
  assert.equal((await data.api.list())[0].ticked, true);
  db.close();
});

test('a stale server revision blocks a queued tick until the user keeps the server state', async () => {
  const { db, store } = await memoryStore();
  const server = c8Server();
  const remote = listRemote({ household: 'home', rpc: server.rpc, versions: server.versions });
  let next = 0;
  let connected = true;
  const options = {
    actor: 'me',
    household: 'home',
    store,
    online: () => connected,
    now: () => 1000,
    newId: () => `tick-${++next}`,
    api: { cooks: async () => [], propose: async (input) => input },
    remote: { saveCook: async () => 'unused', ...remote },
  };

  const data = offlineData(options);
  await data.api.list();
  connected = false;
  await data.api.tickItem('onions', true);
  server.revisions.set('onions', 2);
  connected = true;
  await data.flush();

  const [entry] = await data.pending();
  assert.equal(entry.blocked, 'conflict');
  const attempts = server.calls.filter((call) => call.name === 'tick_shopping_item').length;
  await data.resolveTick(entry.id, 'use-server');
  await data.flush();
  assert.deepEqual(await data.pending(), []);
  assert.equal((await data.api.list())[0].ticked, false);
  assert.equal(server.items.get('onions').ticked, false);
  assert.equal(server.calls.filter((call) => call.name === 'tick_shopping_item').length, attempts);
  db.close();
});

test('resolveTick retry rebases to the server revision and reapplies the latest intent', async () => {
  const { db, store } = await memoryStore();
  const server = c8Server();
  const remote = listRemote({ household: 'home', rpc: server.rpc, versions: server.versions });
  let next = 0;
  let connected = true;
  const options = {
    actor: 'me',
    household: 'home',
    store,
    online: () => connected,
    now: () => 1000,
    newId: () => `tick-${++next}`,
    api: { cooks: async () => [], propose: async (input) => input },
    remote: { saveCook: async () => 'unused', ...remote },
  };

  const data = offlineData(options);
  await data.api.list();
  connected = false;
  await data.api.tickItem('onions', true);
  await data.api.tickItem('onions', false);
  server.items.get('onions').ticked = true;
  server.revisions.set('onions', 2);
  connected = true;
  await data.flush();

  const blocked = await data.pending();
  assert.equal(blocked[0].blocked, 'conflict');
  await data.resolveTick(blocked[0].id, 'retry');
  await data.flush();
  assert.deepEqual(await data.pending(), []);
  assert.equal(server.items.get('onions').ticked, false);
  assert.equal(server.revisions.get('onions'), 3);
  assert.equal((await data.api.list())[0].ticked, false);
  db.close();
});
