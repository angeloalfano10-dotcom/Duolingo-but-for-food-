import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { createHouseholdService } from '../households.ts';
import { offlineData, sqliteJournalStore, writeHouseholdCache } from '../offline.ts';
import { encodeLookImage } from '../look-wire.ts';
import { encodePhotoUpload } from '../photo-wire.ts';
import { createPhotoService } from '../photos.ts';
import { createSupabaseApi } from '../supabase-api.ts';
import { createFakeSupabase } from './fake-supabase.mjs';
import { deferred, openSqlite } from './support.mjs';

const HH = '11111111-1111-4111-8111-111111111111';
const ACTOR = '55555555-5555-4555-8555-999999999999';
const PERSON = '55555555-5555-4555-8555-111111111111';
const DISH = '22222222-2222-4222-8222-222222222222';
const VERSION = '33333333-3333-4333-8333-111111111111';
const UPLOAD = '22222222-2222-4222-8222-222222222222';

function parsePrelude(buffer) {
  const bytes = new Uint8Array(buffer);
  const first = bytes.indexOf(10);
  const second = bytes.indexOf(10, first + 1);
  assert.ok(first > 0 && second > first);
  const decoder = new TextDecoder();
  return {
    lines: [decoder.decode(bytes.subarray(0, first)), decoder.decode(bytes.subarray(first + 1, second))],
    payload: bytes.subarray(second + 1),
  };
}

test('compact Look and photo-upload bodies preserve metadata and exact JPEG bytes', () => {
  const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xd9, 0, 1, 2, 3);
  const base64 = Buffer.from(jpeg).toString('base64');
  const photo = parsePrelude(encodePhotoUpload(HH, UPLOAD, base64));
  assert.deepEqual(photo.lines, [HH, UPLOAD]);
  assert.deepEqual([...photo.payload], [...jpeg]);

  const look = parsePrelude(encodeLookImage('version-1', 'step 2', base64));
  assert.deepEqual(look.lines, ['version-1', 'step%202']);
  assert.equal(look.payload[0], 0x31); // final metadata line "1\n" is included before the JPEG
  assert.deepEqual([...look.payload.subarray(2)], [...jpeg]);
  const text = new TextDecoder().decode(new Uint8Array(encodeLookImage('version-1', 'step 2', base64)));
  assert.ok(text.startsWith('version-1\nstep%202\n1\n'));
});

test('photo signing caches URLs, coalesces concurrent batches, expires and bounds fallback concurrency', async () => {
  const makeClient = ({ batch = true, delay = 0 } = {}) => {
    const state = { calls: [], active: 0, peak: 0 };
    const storage = {
      from(bucket) {
        const signed = (paths) => paths.map((path) => ({ path, signedUrl: `/object/sign/${bucket}/${path}?token=x` }));
        return {
          ...(batch ? {
            async createSignedUrls(paths) {
              state.calls.push({ kind: 'batch', paths: [...paths] });
              state.active += 1;
              state.peak = Math.max(state.peak, state.active);
              if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
              state.active -= 1;
              return { data: signed(paths), error: null };
            },
          } : {}),
          async createSignedUrl(path) {
            state.calls.push({ kind: 'one', path });
            state.active += 1;
            state.peak = Math.max(state.peak, state.active);
            if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
            state.active -= 1;
            return { data: { signedUrl: `/object/sign/${bucket}/${path}?token=x` }, error: null };
          },
        };
      },
    };
    const client = { rpc() {}, from() {}, functions: { invoke() {} }, auth: {}, channel() {}, storage };
    return { client, state };
  };

  let now = 1_000;
  const { client, state } = makeClient({ batch: true, delay: 5 });
  const service = createPhotoService(client, { signedUrlSeconds: 100, now: () => now });
  const first = await service.resolveMany(['a.jpg', 'b.jpg']);
  assert.equal(first.get('a.jpg'), '/object/sign/household-photos/a.jpg?token=x');
  assert.equal(state.calls.length, 1);
  await service.resolveMany(['b.jpg', 'a.jpg', 'c.jpg']);
  assert.deepEqual(state.calls[1].paths, ['c.jpg']);
  assert.equal(state.calls.length, 2);
  await service.resolve('a.jpg');
  assert.equal(state.calls.length, 2);

  const concurrent = await Promise.all([
    service.resolveMany(['d.jpg', 'e.jpg']),
    service.resolveMany(['d.jpg', 'e.jpg']),
  ]);
  assert.equal(concurrent[0].size, 2);
  assert.equal(concurrent[1].size, 2);
  assert.equal(state.calls.filter((call) => call.paths && call.paths.includes('d.jpg')).length, 1);

  // Cache lifetime is 80s for a 100s signed URL (20% safety margin).
  now += 80_001;
  await service.resolve('a.jpg');
  assert.equal(state.calls.at(-1).kind, 'one');

  const fallback = makeClient({ batch: false, delay: 5 });
  const fallbackService = createPhotoService(fallback.client, { signedUrlSeconds: 900 });
  const keys = Array.from({ length: 12 }, (_, index) => `photo-${index}.jpg`);
  const urls = await fallbackService.resolveMany(keys);
  assert.equal(urls.size, 12);
  assert.ok(fallback.state.peak <= 4, `expected capped signing concurrency, saw ${fallback.state.peak}`);
  const callsAfterBatch = fallback.state.calls.length;
  await fallbackService.resolveMany(keys);
  assert.equal(fallback.state.calls.length, callsAfterBatch, 'cached keys do not re-sign');
});

test('household bootstrap starts both independent queries in parallel', async () => {
  const started = [];
  const releases = new Map();
  const client = {
    from(table) {
      const builder = {
        select() { return builder; },
        eq() { return builder; },
        order() { return builder; },
        then(resolve, reject) {
          started.push(table);
          const gate = new Promise((release) => releases.set(table, release));
          return gate.then(() => resolve({
            data: table === 'households'
              ? [{ id: HH, name: 'Home', created_at: '2026-12-01T00:00:00Z' }]
              : [{ household_id: HH, user_id: ACTOR, role: 'owner' }],
            error: null,
          }), reject);
        },
      };
      return builder;
    },
  };
  const service = createHouseholdService(client, ACTOR);
  const pending = service.list();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(started.sort(), ['household_members', 'households']);
  releases.get('households')();
  releases.get('household_members')();
  assert.deepEqual(await pending, [{ id: HH, name: 'Home', role: 'owner' }]);
});

test('Supabase reads deduplicate, cache briefly and invalidate on mutations', async () => {
  const dishJson = {
    id: DISH, householdId: HH, name: 'Roast chicken', currentVersionId: VERSION, timesMade: 0,
  };
  const versionJson = {
    id: VERSION, dishId: DISH, number: 1, servings: 2, minutes: 30,
    ingredients: [{ id: 'salt', name: 'Salt', quantity: 1, unit: 'tsp', estimated: false }],
    steps: [{ id: 'cook', text: 'Cook it.' }],
    createdAt: '2026-12-20T00:00:00Z',
  };
  let searchCalls = 0;
  let recipeCalls = 0;
  let searchDelay = 0;
  const fake = createFakeSupabase({
    session: { access_token: 'token', user: { id: ACTOR, email: 'owner@example.test' } },
    households: [{ id: HH, name: 'Home', created_at: '2026-12-01T00:00:00Z' }],
    householdMembers: [{ household_id: HH, user_id: ACTOR, role: 'owner' }],
    people: [{ id: PERSON, household_id: HH, name: 'Sam', allergies: [], dislikes: [], loves: [] }],
    dishes: [{ id: DISH, household_id: HH, name: 'Roast chicken', photo_key: null, current_version_id: VERSION }],
    recipeVersions: [],
    rpc: {
      async search_recipe_summaries() {
        searchCalls += 1;
        if (searchDelay > 0) await new Promise((resolve) => setTimeout(resolve, searchDelay));
        return { data: [{ dish: dishJson, cursorName: 'roast chicken', minutes: 30, photoKey: null }] };
      },
      async get_recipe() {
        recipeCalls += 1;
        return { data: { dish: dishJson, version: versionJson } };
      },
      async save_household_person(args) {
        return {
          data: {
            id: PERSON, household_id: HH, name: args.person_name,
            allergies: args.person_allergies, dislikes: args.person_dislikes, loves: args.person_loves,
          },
        };
      },
      async restore_recipe_version() { return { data: versionJson }; },
      async create_household() { return { data: HH }; },
    },
    functions: { async 'import-recipe'() { return { dishId: DISH, draft: { name: 'Imported soup' } }; } },
  });
  let now = 1_000;
  let nextId = 0;
  const api = createSupabaseApi({
    client: fake.client,
    householdId: HH,
    cacheTtlMs: 500,
    now: () => now,
    newId: () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`,
  });

  await api.dishes();
  await api.dishes();
  assert.equal(searchCalls, 1);

  searchDelay = 10;
  await Promise.all([api.dishes('soup'), api.searchDishes('soup')]);
  assert.equal(searchCalls, 2, 'concurrent identical reads share one request');

  await api.people();
  await api.people();
  assert.equal(fake.calls.queries.filter((query) => query.table === 'people').length, 1);
  await api.savePerson({ id: PERSON, name: 'Sam', allergies: [], dislikes: [], loves: [] });
  await api.people();
  assert.equal(fake.calls.queries.filter((query) => query.table === 'people').length, 2);
  now += 501;
  await api.people();
  assert.equal(fake.calls.queries.filter((query) => query.table === 'people').length, 3);

  await api.importDish({ text: 'Soup\n- 1 onion' });
  await api.dishes();
  assert.equal(searchCalls, 3, 'import invalidates the cookbook cache');

  await api.getDish(DISH);
  await api.getDish(DISH);
  assert.equal(recipeCalls, 1);
  await api.restoreVersion(DISH, VERSION);
  await api.getDish(DISH);
  assert.equal(recipeCalls, 2);
});

test('realtime list subscriptions share one channel and coalesce bursts', async () => {
  const channels = [];
  const removed = [];
  const client = {
    rpc: async () => ({ data: null }),
    from() { return { select() { return this; }, eq() { return this; }, order() { return this; } }; },
    functions: { invoke: async () => ({ data: {} }) },
    auth: {},
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
    channel(name) {
      const entry = { name, callbacks: [], subscribed: false };
      channels.push(entry);
      const builder = {
        on(_type, _filter, callback) {
          entry.callbacks.push(callback);
          return builder;
        },
        subscribe() {
          entry.subscribed = true;
          return { unsubscribe: async () => {} };
        },
      };
      return builder;
    },
    async removeChannel(channel) { removed.push(channel); },
  };
  const api = createSupabaseApi({ client, householdId: HH });
  const counts = [0, 0, 0];
  const unsubscribes = counts.map((_, index) => api.subscribeList(() => { counts[index] += 1; }));
  assert.equal(channels.length, 1);
  assert.equal(channels[0].name, `shopping-list:${HH}`);
  assert.equal(channels[0].subscribed, true);
  assert.equal(channels[0].callbacks.length, 1);

  const trigger = () => { for (const callback of channels[0].callbacks) callback(); };
  trigger();
  assert.deepEqual(counts, [1, 1, 1]);
  for (let index = 0; index < 20; index += 1) trigger();
  assert.deepEqual(counts, [1, 1, 1], 'burst events wait for the trailing notification');
  await new Promise((resolve) => setTimeout(resolve, 70));
  assert.deepEqual(counts, [2, 2, 2], 'one trailing notification covers the burst');

  unsubscribes[0]();
  assert.equal(removed.length, 0, 'remaining listeners keep the shared channel');
  unsubscribes[1]();
  unsubscribes[2]();
  assert.equal(removed.length, 1, 'last listener closes the shared channel');
});

test('offline list/cooks hot paths avoid re-reading cached sections and coalesce concurrent list loads', async () => {
  const { store, db } = await openSqlite();
  const reads = [];
  const writes = [];
  const wrapped = {
    read(scope, sections) {
      reads.push(sections ? [...sections] : null);
      return store.read(scope, sections);
    },
    write(scope, expectedVersion, journal, sections) {
      writes.push(sections ? [...sections] : null);
      return store.write(scope, expectedVersion, journal, sections);
    },
    removeScope: store.removeScope,
    removeActor: store.removeActor,
  };
  let listCalls = 0;
  const data = offlineData({
    actor: ACTOR,
    household: 'home',
    store: wrapped,
    online: () => true,
    newId: () => 'm1',
    api: {
      cooks: async () => [],
      propose: async (input) => input,
      getDish: async (id) => ({ id }),
    },
    remote: {
      list: async () => {
        listCalls += 1;
        return [{ item: { id: 'onions', name: 'Onion', amount: '1', aisle: 'Produce', forDishes: [], probablyHave: false, ticked: false }, revision: 'r1' }];
      },
      saveCook: async () => 'cook',
      tick: async () => { throw new Error('unused'); },
    },
  });
  const lists = await Promise.all([data.api.list(), data.api.list()]);
  assert.equal(listCalls, 1);
  assert.deepEqual(lists.map((entries) => entries[0].id), ['onions', 'onions']);
  assert.equal(reads.some((sections) => sections && sections.includes('list') && sections.includes('queue')), false);
  await data.api.cooks('2026-12');
  assert.equal(reads.some((sections) => sections && sections.includes('history') && sections.includes('queue')), false);
  assert.deepEqual(writes.at(-1), ['history']);
  data.dispose();
  db.close();
});

test('journal cache sections are bounded and household cache skips unchanged writes', async () => {
  const { store, db, sql } = await openSqlite();
  const scope = JSON.stringify(['bounded', 'home']);
  const data = offlineData({
    actor: 'bounded',
    household: 'home',
    store,
    online: () => true,
    newId: () => 'm1',
    api: {
      getDish: async (id) => ({ dish: { id }, version: { id } }),
      versions: async (id) => [{ id: `version-${id}` }],
      cooks: async () => [],
      propose: async (input) => input,
    },
    remote: { list: async () => [], saveCook: async () => 'cook', tick: async () => { throw new Error('unused'); } },
  });
  for (let index = 0; index < 105; index += 1) await data.api.getDish(`dish-${index}`);
  for (let index = 0; index < 55; index += 1) await data.versions(`dish-${index}`);
  for (let month = 1; month <= 26; month += 1) {
    await data.api.cooks(`2025-${String(month).padStart(2, '0')}`);
  }
  const journal = (await store.read(scope)).journal;
  assert.equal(Object.keys(journal.dishes).length, 100);
  assert.equal(Object.keys(journal.versions).length, 50);
  assert.equal(Object.keys(journal.history).length, 24);
  assert.equal(journal.dishes['dish-0'], undefined);
  assert.equal(journal.dishes['dish-104'].dish.id, 'dish-104');
  data.dispose();

  const cache = { households: [{ id: HH, name: 'Home', role: 'owner' }], selectedHouseholdId: HH };
  await writeHouseholdCache(store, 'cache-actor', cache);
  const writes = () => sql.filter((statement) => /^(?:insert into|update) butterthumb_journals/i.test(statement)).length;
  const afterFirst = writes();
  await writeHouseholdCache(store, 'cache-actor', cache);
  assert.equal(writes(), afterFirst, 'unchanged household cache is not rewritten');
  await writeHouseholdCache(store, 'cache-actor', { ...cache, selectedHouseholdId: 'other-home' });
  assert.equal(writes(), afterFirst + 1);
  db.close();
});

test('SQLite journal store enables WAL and clears an actor with one bulk delete', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'butterthumb-journal-'));
  const path = join(directory, 'journal.db');
  const db = new DatabaseSync(path);
  try {
    const statements = [];
    const database = {
      async execAsync(statement) { statements.push(statement); db.exec(statement); },
      async getFirstAsync(statement, ...args) { return db.prepare(statement).get(...args) ?? null; },
      async getAllAsync(statement, ...args) { return db.prepare(statement).all(...args); },
      async runAsync(statement, ...args) { statements.push(statement); return db.prepare(statement).run(...args); },
    };
    const store = await sqliteJournalStore(database);
    const mode = db.prepare('PRAGMA journal_mode').get();
    assert.equal(String(mode.journal_mode).toLowerCase(), 'wal');
    for (let index = 0; index < 25; index += 1) {
      await store.write(JSON.stringify(['actor-a', `home-${index}`]), 0, {
        queue: [], dishes: {}, history: {}, receipts: {},
      });
    }
    await store.write(JSON.stringify(['actor-b', 'home']), 0, {
      queue: [], dishes: {}, history: {}, receipts: {},
    });
    statements.length = 0;
    await store.removeActor('actor-a');
    assert.equal(statements.filter((statement) => /delete from butterthumb_journals/i.test(statement)).length, 1);
    assert.equal(await store.read(JSON.stringify(['actor-a', 'home-0'])), null);
    assert.notEqual(await store.read(JSON.stringify(['actor-b', 'home'])), null);
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('signed URL cache sanitizes expiry, bounds entries and clears in-flight results on sign-out', async () => {
  let calls = 0;
  let gate = null;
  const client = {
    storage: {
      from(bucket) {
        return {
          async createSignedUrl(path) {
            calls += 1;
            if (gate) await gate.promise;
            return { data: { signedUrl: `/object/sign/${bucket}/${path}?token=x` }, error: null };
          },
          async createSignedUrls(paths) {
            calls += 1;
            return {
              data: paths.map((path) => ({ path, signedUrl: `/object/sign/${bucket}/${path}?token=x` })),
              error: null,
            };
          },
        };
      },
    },
  };

  let now = 1_000;
  const service = createPhotoService(client, {
    signedUrlSeconds: Number.NaN,
    maxCachedUrls: 2,
    now: () => now,
  });
  await service.resolve('a.jpg');
  await service.resolve('a.jpg');
  assert.equal(calls, 1, 'invalid signedUrlSeconds falls back to a finite cache lifetime');
  now += 840_001;
  await service.resolve('a.jpg');
  assert.equal(calls, 2, 'fallback lifetime expires instead of caching forever');

  calls = 0;
  await service.resolveMany(['a.jpg', 'b.jpg', 'c.jpg']);
  const afterBatch = calls;
  await service.resolve('a.jpg');
  assert.equal(calls, afterBatch + 1, 'maxCachedUrls evicts the least recently used signed URL');

  calls = 0;
  gate = deferred();
  const pending = service.resolve('clear-during-flight.jpg');
  await new Promise((resolve) => setImmediate(resolve));
  service.clearCache();
  gate.resolve();
  await pending;
  gate = null;
  await service.resolve('clear-during-flight.jpg');
  assert.equal(calls, 2, 'a signing request started before clear does not repopulate the cache');

  const immediate = createPhotoService(client, { signedUrlSeconds: 0 });
  calls = 0;
  await immediate.resolve('zero.jpg');
  await immediate.resolve('zero.jpg');
  assert.equal(calls, 1, 'zero expiry is sanitized to the default lifetime');
});

test('Supabase read cache does not retain a stale in-flight response after mutation invalidation', async () => {
  const dishJson = (name) => ({
    id: DISH, householdId: HH, name, currentVersionId: VERSION, timesMade: 0,
  });
  const firstStarted = deferred();
  const firstRelease = deferred();
  let calls = 0;
  const fake = createFakeSupabase({
    session: { access_token: 'token', user: { id: ACTOR, email: 'owner@example.test' } },
    households: [{ id: HH, name: 'Home', created_at: '2026-12-01T00:00:00Z' }],
    householdMembers: [{ household_id: HH, user_id: ACTOR, role: 'owner' }],
    rpc: {
      async search_recipe_summaries() {
        calls += 1;
        if (calls === 1) {
          firstStarted.resolve();
          await firstRelease.promise;
          return { data: [{ dish: dishJson('Old soup'), cursorName: 'old soup', minutes: 10, photoKey: null }] };
        }
        return { data: [{ dish: dishJson('New soup'), cursorName: 'new soup', minutes: 10, photoKey: null }] };
      },
    },
    functions: { async 'import-recipe'() { return { dishId: DISH, draft: { name: 'Imported' } }; } },
  });
  const api = createSupabaseApi({ client: fake.client, householdId: HH, cacheTtlMs: 60_000 });
  const stale = api.dishes();
  await firstStarted.promise;
  await api.importDish({ text: 'Soup\n- 1 onion' });
  const fresh = await api.dishes();
  assert.equal(fresh[0].dish.name, 'New soup');
  assert.equal(calls, 2, 'callers after invalidation start a fresh request instead of joining the stale one');
  firstRelease.resolve();
  await stale;
  const cachedFresh = await api.dishes();
  assert.equal(cachedFresh[0].dish.name, 'New soup', 'late stale response must not overwrite the new cache entry');
  assert.equal(calls, 2);
});

test('realtime coalescing delivers the final state across timer boundaries and resubscription', async () => {
  const channels = [];
  const removed = [];
  const client = {
    rpc: async () => ({ data: null }),
    from() {
      const builder = {
        select() { return builder; },
        eq() { return builder; },
        order() { return builder; },
        then(resolve) { return Promise.resolve(resolve({ data: [], error: null })); },
      };
      return builder;
    },
    functions: { invoke: async () => ({ data: {} }) },
    auth: {},
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) },
    channel(name) {
      const entry = { name, callbacks: [] };
      channels.push(entry);
      const builder = {
        on(_type, _filter, callback) { entry.callbacks.push(callback); return builder; },
        subscribe() { return { unsubscribe: async () => {} }; },
      };
      return builder;
    },
    async removeChannel(channel) { removed.push(channel); },
  };
  const api = createSupabaseApi({ client, householdId: HH });
  let state = 0;
  const seen = [];
  const unsubscribe = api.subscribeList(() => seen.push(state));
  const trigger = () => {
    state += 1;
    for (const callback of channels.at(-1).callbacks) callback();
  };

  trigger();
  assert.deepEqual(seen, [1]);
  for (let index = 0; index < 20; index += 1) trigger();
  assert.deepEqual(seen, [1], 'burst waits for the trailing notification');
  await new Promise((resolve) => setTimeout(resolve, 70));
  assert.equal(seen.at(-1), state, 'final burst state is delivered');

  // Stagger events across the 50 ms trailing boundary.
  trigger();
  await new Promise((resolve) => setTimeout(resolve, 40));
  trigger();
  await new Promise((resolve) => setTimeout(resolve, 25));
  trigger();
  await new Promise((resolve) => setTimeout(resolve, 20));
  trigger();
  await new Promise((resolve) => setTimeout(resolve, 70));
  assert.equal(seen.at(-1), state, 'staggered final state is delivered');
  assert.ok(seen.length < state, 'staggered events are coalesced');

  unsubscribe();
  assert.equal(removed.length, 1);
  assert.equal(api.dispose !== undefined, true);
  const oldCallback = channels[0].callbacks[0];
  const seenAgain = [];
  const unsubscribeAgain = api.subscribeList(() => seenAgain.push(state));
  assert.equal(channels.length, 2);
  oldCallback();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(seenAgain, [], 'a stale channel callback does not notify the new subscription');
  trigger();
  await new Promise((resolve) => setTimeout(resolve, 70));
  assert.equal(seenAgain.at(-1), state);
  unsubscribeAgain();
  api.dispose();
  assert.equal(removed.length, 2, 'dispose closes the active shared channel');
});

test('SupabaseApi dispose clears read caches and closes the list channel', async () => {
  let peopleQueries = 0;
  const removed = [];
  const fake = createFakeSupabase({
    session: { access_token: 'token', user: { id: ACTOR, email: 'owner@example.test' } },
    households: [{ id: HH, name: 'Home', created_at: '2026-12-01T00:00:00Z' }],
    householdMembers: [{ household_id: HH, user_id: ACTOR, role: 'owner' }],
    people: [{ id: PERSON, household_id: HH, name: 'Sam', allergies: [], dislikes: [], loves: [] }],
  });
  const originalFrom = fake.client.from.bind(fake.client);
  fake.client.from = (table, ...args) => {
    if (table === 'people') peopleQueries += 1;
    return originalFrom(table, ...args);
  };
  const originalChannel = fake.client.channel.bind(fake.client);
  fake.client.channel = (name) => {
    const channel = originalChannel(name);
    const originalSubscribe = channel.subscribe.bind(channel);
    channel.subscribe = () => {
      originalSubscribe();
      return channel;
    };
    return channel;
  };
  fake.client.removeChannel = async (channel) => { removed.push(channel); };
  const api = createSupabaseApi({ client: fake.client, householdId: HH, cacheTtlMs: 60_000 });
  api.subscribeList(() => {});
  await api.people();
  await api.people();
  assert.equal(peopleQueries, 1, 'read cache serves repeated reads');
  api.dispose();
  assert.equal(removed.length, 1);
  await api.people();
  assert.equal(peopleQueries, 2, 'dispose drops cached reads');
});
