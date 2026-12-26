import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { offlineData, sqliteJournalStore, SyncFailure } from '../offline.ts';

async function setup() {
  const db = new DatabaseSync(':memory:');
  const store = await sqliteJournalStore({
    execAsync: async (sql) => db.exec(sql),
    getFirstAsync: async (sql, ...args) => db.prepare(sql).get(...args) ?? null,
    getAllAsync: async (sql, ...args) => db.prepare(sql).all(...args),
    runAsync: async (sql, ...args) => db.prepare(sql).run(...args),
  });
  let next = 0;
  let connected = true;
  let time = 1000;
  let item = { item: { id: 'onions', ticked: false }, revision: 'r1' };
  const attempts = [];
  const options = {
    actor: 'me', household: 'home', store, online: () => connected, now: () => time,
    newId: () => 'mutation-' + ++next,
    api: { cooks: async () => [], propose: async (input) => input },
    remote: {
      saveCook: async (_cook, id) => { attempts.push(id); return 'server-' + id; },
      list: async () => [item],
      tick: async (id, ticked, revision) => {
        if (revision !== item.revision) throw new SyncFailure('conflict', 'Revision changed');
        item = { item: { id, ticked }, revision: item.revision + 'x' };
        return item;
      },
    },
  };
  return { db, options, attempts, offline: () => { connected = false; }, online: () => { connected = true; },
    advance: () => { time += 2000; }, remoteEdit: () => { item = { ...item, revision: 'external' }; } };
}

test('queued cooks and ticks survive reconstruction and replay by household', async () => {
  const env = await setup();
  let data = offlineData(env.options);
  await data.api.list();
  env.offline();
  const id = await data.api.saveCook({ title: 'Curry', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [] });
  await data.api.tickItem('onions', true);
  data = offlineData(env.options);
  assert.equal((await data.api.list())[0].ticked, true);
  assert.equal((await data.api.cooks('2026-12'))[0].id, id);
  assert.equal((await offlineData({ ...env.options, household: 'elsewhere' }).pending()).length, 0);
  env.online();
  await data.flush();
  assert.deepEqual(env.attempts, [id]);
  assert.deepEqual(await data.pending(), []);
  assert.equal((await data.api.propose({ cookId: id, feedback: 'more salt' })).cookId, 'server-' + id);
  env.db.close();
});

test('retry preserves the mutation ID and backs off across reconstruction', async () => {
  const env = await setup();
  env.offline();
  const data = offlineData(env.options);
  const id = await data.api.saveCook({ title: 'Curry', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [] });
  env.online();
  const original = env.options.remote.saveCook;
  env.options.remote.saveCook = async (_cook, key) => {
    env.attempts.push(key);
    throw new SyncFailure('retry', 'Lost connection');
  };
  await data.flush();
  env.options.remote.saveCook = original;
  await offlineData(env.options).flush();
  assert.deepEqual(env.attempts, [id]);
  env.advance();
  await offlineData(env.options).flush();
  assert.deepEqual(env.attempts, [id, id]);
  assert.deepEqual(await data.pending(), []);
  env.db.close();
});

test('a changed server revision blocks the tick until a user resolves it', async () => {
  const env = await setup();
  const data = offlineData(env.options);
  await data.api.list();
  env.offline();
  await data.api.tickItem('onions', true);
  env.remoteEdit();
  env.online();
  await data.flush();
  const [entry] = await data.pending();
  assert.equal(entry.blocked, 'conflict');
  await data.resolveTick(entry.id, 'retry');
  await data.flush();
  assert.equal((await data.api.list())[0].ticked, true);
  assert.deepEqual(await data.pending(), []);
  env.db.close();
});
