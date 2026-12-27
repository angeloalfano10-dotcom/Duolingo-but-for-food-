import assert from 'node:assert/strict';
import test from 'node:test';
import { createDataService } from '../data-service.ts';
import { DataError, fromRemoteError } from '../errors.ts';
import { listRemote } from '../list-remote.ts';
import { offlineData } from '../offline.ts';
import { createSupabaseApi } from '../supabase-api.ts';
import { createFakeSupabase, functionError } from './fake-supabase.mjs';
import { deferred, openSqlite } from './support.mjs';

const ACTOR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const HH = '11111111-1111-4111-8111-111111111111';
const HH2 = '22222222-2222-4222-8222-222222222222';
const MUTATION = '33333333-3333-4333-8333-333333333333';
const ITEM = '44444444-4444-4444-8444-444444444444';
const PERSON = '55555555-5555-4555-8555-555555555555';
const DISH = '66666666-6666-4666-8666-666666666666';
const session = (id) => ({ access_token: 'token', user: { id } });

function setup(extra = {}) {
  return createFakeSupabase({
    session: session(ACTOR),
    households: [
      { id: HH, name: 'Home', created_at: '2026-12-01' },
      { id: HH2, name: 'Other', created_at: '2026-12-02' },
    ],
    householdMembers: [
      { household_id: HH, user_id: ACTOR, role: 'owner' },
      { household_id: HH2, user_id: ACTOR, role: 'member' },
    ],
    ...extra,
  });
}

const ended = (error) => error instanceof DataError && error.code === 'unauthenticated';
const listItem = (name = 'Milk', amount = '2 L') => ({
  id: ITEM, name, amount, aisle: 'Dairy', forDishes: [], probablyHave: false, ticked: false, version: 1,
});

test('selected household restores on cold start, but only if it is still a membership', async () => {
  const { store, db } = await openSqlite();
  const fake = setup();
  try {
    const first = await createDataService({ client: fake.client, householdId: HH2, offline: { store } });
    assert.equal(first.household.id, HH2);
    first.dispose();
    const queriesBefore = fake.calls.queries.length;
    const second = await createDataService({ client: fake.client, offline: { store, online: () => false } });
    assert.equal(second.household.id, HH2);
    assert.equal(fake.calls.queries.length, queriesBefore);
    second.dispose();
    fake.state.tables.household_members.pop();
    const fallback = await createDataService({ client: fake.client, offline: { store } });
    assert.equal(fallback.household.id, HH);
    fallback.dispose();
  } finally { db.close(); }
});

test('signed-out or switched service cannot expose cache, issue new writes or retry as another actor', async () => {
  const fake = setup({
    people: [{ id: PERSON, household_id: HH, name: 'Private', allergies: [], dislikes: [], loves: [] }],
    rpc: { async add_shopping_list_item() { return { data: ITEM }; } },
  });
  const { store, db } = await openSqlite();
  const service = await createDataService({ client: fake.client, offline: { store } });
  try {
    assert.equal((await service.api.people())[0].name, 'Private');
    const callback = fake.state.authCallback;
    const rpcCount = fake.calls.rpc.length;
    fake.state.session = null;
    callback('SIGNED_OUT', null);
    assert.equal(service.runtime, null);
    await assert.rejects(() => service.api.people(), ended);
    await assert.rejects(() => service.online.people(), ended);
    await assert.rejects(() => service.households.list(), ended);
    await assert.rejects(() => service.addListItem({ name: 'Milk' }), ended);
    // Re-sign-in of the same actor must create a fresh service, not revive this instance.
    callback('SIGNED_IN', session(ACTOR));
    await assert.rejects(() => service.api.people(), ended);
    assert.equal(fake.calls.rpc.length, rpcCount);
  } finally { service.dispose(); db.close(); }

  const switched = setup({
    rpc: {
      async add_shopping_list_item() { return { data: null, error: { code: 'PGRST301', message: 'expired' } }; },
    },
    auth: { async refreshSession() { return { data: { session: session('different-user') }, error: null }; } },
  });
  const stale = await createDataService({ client: switched.client });
  await assert.rejects(() => stale.addListItem({ name: 'Milk' }), ended);
  assert.equal(switched.calls.rpc.filter((entry) => entry.name === 'add_shopping_list_item').length, 1);
  await assert.rejects(() => stale.households.list(), ended);
  stale.dispose();
});

test('account switch during asynchronous photo/bootstrap setup rejects the old service', async () => {
  const fake = setup();
  const start = deferred();
  const finish = deferred();
  const pending = createDataService({
    client: fake.client,
    async photoUploader() {
      start.resolve();
      await finish.promise;
      return undefined;
    },
  });
  await start.promise;
  fake.state.authCallback('SIGNED_IN', session('different-user'));
  finish.resolve();
  await assert.rejects(pending, ended);
  assert.equal(fake.state.authUnsubscribed, true);
});

test('C5 client forwards stable mutation UUID for text, URL and photo imports', async () => {
  const fake = setup({
    functions: {
      async 'import-recipe'() { return { dishId: DISH }; },
      async 'photo-upload'() { return { objectKey: `${HH}/${MUTATION}.jpg` }; },
    },
  });
  const api = createSupabaseApi({
    client: fake.client, householdId: HH,
    readPhoto: async () => ({ base64: 'aGVsbG8=', mediaType: 'image/jpeg' }),
  });
  for (const input of [{ text: 'Recipe' }, { url: 'https://example.test' }, { photoUri: 'file://photo.jpg' }]) {
    assert.equal(await api.importDish({ ...input, mutationId: MUTATION }), DISH);
  }
  const imports = fake.calls.functions.filter(({ name }) => name === 'import-recipe');
  assert.equal(imports.length, 3);
  imports.forEach(({ body }) => assert.equal(body.mutationId, MUTATION));
  const uploaded = fake.calls.functions.find(({ name }) => name === 'photo-upload');
  assert.match(new TextDecoder().decode(uploaded.body), new RegExp(MUTATION));
  await assert.rejects(() => api.importDish({ photoUri: 'file://photo.jpg', mutationId: 'bad' }),
    (error) => error instanceof DataError && error.code === 'invalid_input');
  assert.equal(fake.calls.functions.filter(({ name }) => name === 'photo-upload').length, 1);
});

test('offline add survives reconstruction, transport loss and replay without duplicate contributions', async () => {
  const { store, db } = await openSqlite();
  let connected = false;
  let now = 0;
  let server;
  let lostReply = true;
  const requests = [];
  let contributions = 0;
  const addRemote = listRemote({
    household: HH, snapshot: true, versions: async () => ({ data: [] }),
    async rpc(name, args) {
      if (name === 'add_shopping_list_item') {
        requests.push(args);
        if (!server) { server = listItem(); contributions++; }
        if (lostReply) { lostReply = false; throw Error('lost response after commit'); }
        return { data: ITEM };
      }
      return { data: server ? [server] : [] };
    },
  });
  const localChanges = [];
  const options = {
    actor: ACTOR, household: HH, store, api: {},
    online: () => connected, now: () => now, newId: () => MUTATION,
    remote: { ...addRemote, saveCook: async () => 'cook' },
    onListChange: () => localChanges.push('changed'),
  };
  let data = offlineData(options);
  const input = { name: 'Milk', amount: '2 l', mutationId: MUTATION };
  try {
    assert.equal(await data.addListItem(input), MUTATION);
    assert.equal(await data.addListItem(input), MUTATION);
    assert.equal((await data.pending()).length, 1);
    assert.equal((await data.api.list())[0].id, MUTATION);
    await assert.rejects(() => data.api.tickItem(MUTATION, true), /waiting to sync/);
    data.dispose();
    data = offlineData(options);
    assert.equal((await data.api.list())[0].name, 'Milk');
    const other = offlineData({ ...options, actor: 'other' });
    assert.deepEqual(await other.pending(), []);
    await assert.rejects(() => other.api.list(), /not been saved/);
    other.dispose();

    connected = true;
    await data.flush();
    assert.equal((await data.pending())[0].attempts, 1);
    now += 2000;
    await data.flush();
    assert.deepEqual(await data.pending(), []);
    assert.equal(await data.addListItem(input), ITEM);
    const list = await data.api.list();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, ITEM);
    assert.equal(list[0].aisle, 'Dairy');
    assert.equal(contributions, 1);
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[0], requests[1]);
    assert.equal(requests[0].mutation_id, MUTATION);
    assert.equal(requests[0].quantity, 2000);
    assert.equal(requests[0].unit, 'ml');
    await assert.rejects(() => data.addListItem({ ...input, amount: '3 l' }), /different data/);
    assert.ok(localChanges.length >= 2);
  } finally { data.dispose(); db.close(); }
});

test('manual add service uses the offline queue and emits local list changes', async () => {
  const fake = setup({
    rpc: {
      async add_shopping_list_item() { return { data: ITEM }; },
      async get_shopping_list_snapshot() { return { data: [listItem()] }; },
    },
  });
  const { store, db } = await openSqlite();
  let connected = true;
  const service = await createDataService({ client: fake.client, offline: { store, online: () => connected } });
  connected = false;
  let changes = 0;
  const stop = service.subscribeList(() => { changes++; });
  try {
    assert.equal(await service.api.addListItem({ name: 'Milk', amount: '2 l', mutationId: MUTATION }), MUTATION);
    assert.equal((await service.pending())[0].kind, 'add');
    assert.equal(fake.calls.rpc.length, 0);
    assert.ok(changes >= 1);
    connected = true;
    await service.flush();
    assert.equal((await service.api.list())[0].id, ITEM);
    assert.deepEqual(await service.pending(), []);
    assert.ok(changes >= 2);
  } finally { stop(); service.dispose(); db.close(); }
});

test('PT429 retries rather than discarding an addition; permanent rejection can be discarded', async () => {
  const { store, db } = await openSqlite();
  let connected = false;
  let now = 0;
  let error = { code: 'PT429', message: 'Rate limited' };
  const transport = listRemote({
    household: HH, snapshot: true, versions: async () => ({ data: [] }),
    rpc: async () => ({ data: null, error }),
  });
  const data = offlineData({
    actor: ACTOR, household: HH, store, api: {}, online: () => connected, now: () => now,
    newId: () => MUTATION, remote: { ...transport, saveCook: async () => 'cook' },
  });
  try {
    await data.addListItem({ name: 'Milk' });
    connected = true;
    await data.flush();
    assert.equal((await data.pending())[0].attempts, 1);
    assert.equal((await data.pending())[0].blocked, undefined);
    error = { code: '42501', message: 'Household unavailable' };
    now = 2000;
    await data.flush();
    assert.equal((await data.pending())[0].blocked, 'rejected');
    await data.discardBlockedListAdd(MUTATION);
    assert.deepEqual(await data.pending(), []);
  } finally { data.dispose(); db.close(); }
});

test('a saved allergy change invalidates earlier offline Tonight recommendations', async () => {
  const { store, db } = await openSqlite();
  let connected = true;
  const data = offlineData({
    actor: ACTOR, household: HH, store, online: () => connected, newId: () => MUTATION,
    api: {
      tonight: async () => ({ dishId: DISH, reason: 'Saved.', missing: [], minutes: 10 }),
      savePerson: async (person) => ({ ...person, id: PERSON }),
    },
    remote: {},
  });
  const tonight = { eaterIds: [PERSON], mode: 'normal', exclude: [] };
  try {
    assert.equal((await data.api.tonight(tonight)).dishId, DISH);
    await data.api.savePerson({ id: PERSON, name: 'Sam', allergies: ['peanuts'], dislikes: [], loves: [] });
    connected = false;
    await assert.rejects(() => data.api.tonight(tonight), /not been saved/);
  } finally { data.dispose(); db.close(); }
});

test('Edge and API failures map to stable codes without losing upstream detail', async () => {
  const fake = setup({
    functions: {
      async look(_body, state) {
        return { __error: state.nextError };
      },
      async 'import-recipe'(_body, state) {
        return { __error: state.nextError };
      },
    },
  });
  fake.state.nextError = undefined;
  const api = createSupabaseApi({
    client: fake.client,
    householdId: HH,
    readPhoto: async () => ({ base64: 'aGVsbG8=', mediaType: 'image/jpeg' }),
    photoConsent: true,
  });
  const lookInput = { photoUri: 'file://photo.jpg', versionId: DISH, stepId: 'step-1' };
  const cases = [
    [429, 'limit_reached', 'Photo check allowance reached.', 'limit_reached', 429,
      () => api.look(lookInput)],
    [503, 'ai_unavailable', 'Photo checks are temporarily unavailable.', 'ai_disabled', 503,
      () => api.look(lookInput)],
    [422, 'unsafe_url', 'Use a public link.', 'invalid_input', 422,
      () => api.importDish({ url: 'javascript:alert(1)' })],
    [422, 'photo_unreadable', 'That JPEG could not be read.', 'invalid_input', 422,
      () => api.importDish({ text: 'Recipe' })],
    [502, 'provider_failed', 'Photo checks are temporarily unavailable.', 'unavailable', 502,
      () => api.look(lookInput)],
  ];
  for (const [status, code, message, expected, expectedStatus, run] of cases) {
    fake.state.nextError = functionError(status, { error: code, message });
    await assert.rejects(run, (error) => {
      assert.ok(error instanceof DataError);
      assert.equal(error.code, expected);
      assert.equal(error.remoteCode, code);
      assert.equal(error.status, expectedStatus);
      assert.equal(error.message, message);
      return true;
    });
  }
  // Older Edge deployments returned only prose in `error`; status still maps predictably.
  fake.state.nextError = functionError(503, { error: 'AI requests are disabled.' });
  await assert.rejects(() => api.look(lookInput), (error) => {
    assert.ok(error instanceof DataError);
    assert.equal(error.code, 'unavailable');
    assert.equal(error.status, 503);
    assert.equal(error.message, 'AI requests are disabled.');
    return true;
  });
  const direct = fromRemoteError({ code: 'rate_limited', message: 'Slow down.', status: 429 });
  assert.equal(direct.code, 'limit_reached');
  assert.equal(direct.remoteCode, 'rate_limited');
  assert.equal(fromRemoteError({ code: 'PT402', message: 'Allowance.' }).code, 'limit_reached');
  assert.equal(fromRemoteError({ code: 'PT503', message: 'Off.' }).code, 'ai_disabled');
});

test('account deletion completes on the retry 401 after processing and clears local data', async () => {
  const { store, db } = await openSqlite();
  let calls = 0;
  const fake = setup({
    people: [{ id: PERSON, household_id: HH, name: 'Private', allergies: [], dislikes: [], loves: [] }],
    functions: {
      async 'account-delete'() {
        calls++;
        if (calls === 1) return { status: 'processing' };
        return {
          __error: functionError(401, { error: 'unauthorized', message: 'Sign in first.' }),
        };
      },
    },
  });
  const service = await createDataService({ client: fake.client, offline: { store } });
  try {
    assert.equal((await service.api.people())[0].name, 'Private');
    assert.deepEqual(await service.deleteAccount(), { status: 'processing' });
    assert.notEqual(service.runtime, null);
    assert.deepEqual(await service.deleteAccount(), { status: 'deleted' });
    assert.equal(service.runtime, null);
    assert.equal(await store.read(JSON.stringify([ACTOR, HH])), null);
    await assert.rejects(() => service.api.people(), ended);
  } finally { service.dispose(); db.close(); }
});

test('signOut falls back to local session removal when the network is unavailable', async () => {
  const { store, db } = await openSqlite();
  const fake = setup({
    auth: {
      async signOut(options) {
        if (options?.scope === 'local') return { error: null };
        return { error: { message: 'Failed to fetch', status: 0 } };
      },
    },
  });
  const service = await createDataService({ client: fake.client, offline: { store } });
  try {
    await service.signOut();
    const calls = fake.calls.auth.filter((call) => call.action === 'signOut');
    assert.deepEqual(calls.map((call) => call.options), [undefined, { scope: 'local' }]);
    assert.equal(service.runtime, null);
    assert.equal(await store.read(JSON.stringify([ACTOR, HH])), null);
  } finally { service.dispose(); db.close(); }
});
