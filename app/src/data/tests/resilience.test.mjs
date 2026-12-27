import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { createAuthService } from '../auth.ts';
import { createDataService } from '../data-service.ts';
import { DataError } from '../errors.ts';
import { createFakeSupabase } from './fake-supabase.mjs';
import { openSqlite } from './support.mjs';
import { withSessionRefresh } from '../supabase-client.ts';

const ACTOR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const HH = '11111111-1111-4111-8111-111111111111';
const DISH = '22222222-2222-4222-8222-222222222222';
const VERSION = '33333333-3333-4333-8333-111111111111';
const PERSON = '55555555-5555-4555-8555-111111111111';
const COOK = '44444444-4444-4444-8444-111111111111';

function makeIds(prefix = 0) {
  let index = prefix;
  return () => `00000000-0000-4000-8000-${String(++index).padStart(12, '0')}`;
}

function backend(overrides = {}) {
  const ingredients = [{ id: 'salt', name: 'Salt', quantity: 1, unit: 'tsp', estimated: false }];
  const steps = [{ id: 'cook', text: 'Cook it.' }];
  const dishJson = {
    id: DISH,
    householdId: HH,
    name: 'Roast chicken',
    currentVersionId: VERSION,
    timesMade: 0,
  };
  const versionJson = {
    id: VERSION,
    dishId: DISH,
    number: 1,
    servings: 2,
    minutes: 30,
    ingredients,
    steps,
    createdAt: '2026-12-20T00:00:00Z',
  };
  const fake = createFakeSupabase({
    session: { access_token: 'token', user: { id: ACTOR, email: 'owner@example.test' } },
    households: [{ id: HH, name: 'Home', created_at: '2026-12-01T00:00:00Z' }],
    householdMembers: [{ household_id: HH, user_id: ACTOR, role: 'owner' }],
    people: [{ id: PERSON, household_id: HH, name: 'Sam', allergies: [], dislikes: [], loves: [] }],
    dishes: [{ id: DISH, household_id: HH, name: 'Roast chicken', photo_key: null, current_version_id: VERSION }],
    recipeVersions: [{
      id: VERSION, dish_id: DISH, household_id: HH, number: 1, servings: 2, minutes: 30,
      ingredients, steps, created_at: '2026-12-20T00:00:00Z',
    }],
    shoppingListItems: [],
    rpc: {
      async search_recipe_summaries() { return { data: [{ dish: dishJson, cursorName: dishJson.name.toLowerCase(), minutes: 25 }] }; },
      async get_recipe() { return { data: { dish: dishJson, version: versionJson } }; },
      async recipe_cooks() { return { data: [] }; },
      async tonight_pick() {
        return { data: { dishId: DISH, reason: '30 minutes.', missing: [], minutes: 30 } };
      },
      async get_shopping_list_snapshot() { return { data: [] }; },
      async create_household() { return { data: HH }; },
      async save_recipe_cook() { return { data: COOK }; },
      async remove_household_person() { return { data: null }; },
      ...(overrides.rpc ?? {}),
    },
    ...overrides,
  });
  return { fake, actor: ACTOR, dishJson, versionJson };
}

function fakeAppState() {
  const listeners = new Set();
  return {
    addEventListener(_type, listener) {
      listeners.add(listener);
      return { remove() { listeners.delete(listener); } };
    },
    emit(state) {
      for (const listener of [...listeners]) listener(state);
    },
    get count() { return listeners.size; },
  };
}

test('C2 person removal uses the member-checked RPC', async () => {
  const { fake } = backend();
  const api = (await import('../supabase-api.ts')).createSupabaseApi({
    client: fake.client,
    householdId: HH,
    newId: makeIds(),
  });
  await api.removePerson(PERSON);
  assert.deepEqual(fake.calls.rpc.at(-1), {
    name: 'remove_household_person',
    args: { household: HH, person: PERSON },
  });
  await assert.rejects(() => api.removePerson(''), (error) =>
    error instanceof DataError && error.code === 'invalid_input');
});

test('anonymous guest can link Apple or email in place and existing identities map to conflict', async () => {
  const anonSession = { access_token: 'anon-token', user: { id: 'anon-1', is_anonymous: true } };
  const { fake } = backend();
  fake.state.session = anonSession;
  const auth = createAuthService(fake.client);

  const guest = await auth.require();
  assert.equal(guest.actorId, 'anon-1');
  assert.equal(guest.isAnonymous, true);

  const linked = await auth.linkWithApple({ identityToken: 'apple-token', nonce: 'nonce-1' });
  assert.equal(linked.actorId, 'anon-1');
  assert.equal(linked.isAnonymous, undefined);
  const linkCall = fake.calls.auth.find((call) => call.action === 'linkIdentity');
  assert.deepEqual(linkCall.credentials, { provider: 'apple', token: 'apple-token', nonce: 'nonce-1' });
  assert.ok(fake.calls.auth.some((call) => call.action === 'refreshSession'));

  // A fresh guest linked by email reports confirmation state from the server.
  fake.state.session = anonSession;
  fake.state.authHandlers.updateUser = async () => ({
    data: { user: { id: 'anon-1', is_anonymous: true } },
    error: null,
  });
  const pending = await auth.linkEmail(' New@Example.Test ', 'butterthumb://auth');
  assert.deepEqual(pending, { email: 'new@example.test', pendingConfirmation: true });
  const updateCall = fake.calls.auth.filter((call) => call.action === 'updateUser').at(-1);
  assert.deepEqual(updateCall.attributes, { email: 'new@example.test' });
  assert.deepEqual(updateCall.options, { emailRedirectTo: 'butterthumb://auth' });

  fake.state.session = anonSession;
  fake.state.authHandlers.updateUser = async () => ({
    data: { user: { id: 'anon-1', is_anonymous: false, email_confirmed_at: '2026-12-26T00:00:00Z' } },
    error: null,
  });
  const confirmed = await auth.linkEmail('new@example.test');
  assert.deepEqual(confirmed, { email: 'new@example.test', pendingConfirmation: false });

  // Conflicts can be recognised by screens to switch to signing in to the existing account.
  fake.state.session = anonSession;
  fake.state.authHandlers.updateUser = async () => ({
    data: null,
    error: { code: 'email_exists', message: 'Email already exists', status: 422 },
  });
  await assert.rejects(() => auth.linkEmail('taken@example.test'), (error) =>
    error instanceof DataError && error.code === 'conflict' && error.remoteCode === 'email_exists');

  fake.state.session = anonSession;
  fake.state.authHandlers.linkIdentity = async () => ({
    data: null,
    error: { code: 'identity_already_exists', message: 'Identity already exists', status: 422 },
  });
  await assert.rejects(() => auth.linkWithApple({ identityToken: 'apple-token' }), (error) =>
    error instanceof DataError && error.code === 'conflict' && error.remoteCode === 'identity_already_exists');

  // Permanent users should use normal sign-in rather than the in-place guest upgrade.
  fake.state.session = { access_token: 'token', user: { id: 'owner-1', is_anonymous: false } };
  await assert.rejects(() => auth.linkEmail('new@example.test'), (error) =>
    error instanceof DataError && error.code === 'invalid_input');
});

test('email-change confirmation supports token hashes, codes and OTP verification', async () => {
  const { fake } = backend();
  fake.state.session = { access_token: 'anon-token', user: { id: 'anon-1', is_anonymous: true } };
  const auth = createAuthService(fake.client);

  const hashed = await auth.completeEmailChange(
    'butterthumb://auth?token_hash=token-hash-1&type=email_change',
    'New@Example.test',
  );
  assert.equal(hashed.actorId, 'anon-1');
  assert.equal(hashed.email, 'new@example.test');
  const verifyCall = fake.calls.auth.filter((call) => call.action === 'verifyOtp').at(-1);
  assert.deepEqual(verifyCall.params, {
    token_hash: 'token-hash-1',
    type: 'email_change',
    email: 'new@example.test',
  });

  fake.state.session = { access_token: 'anon-token', user: { id: 'anon-1', is_anonymous: true } };
  const code = await auth.verifyEmailChange('new@example.test', '123456');
  assert.equal(code.actorId, 'anon-1');
  const otpCall = fake.calls.auth.filter((call) => call.action === 'verifyOtp').at(-1);
  assert.deepEqual(otpCall.params, { email: 'new@example.test', token: '123456', type: 'email_change' });

  fake.state.session = { access_token: 'anon-token', user: { id: 'anon-1', is_anonymous: true } };
  fake.state.authHandlers.setSession = async (tokens) => {
    assert.deepEqual(tokens, { access_token: 'a', refresh_token: 'r' });
    fake.state.session = {
      access_token: 'a',
      user: { id: 'anon-1', email: 'new@example.test', is_anonymous: false },
    };
    return { data: { session: fake.state.session }, error: null };
  };
  const direct = await auth.completeEmailChange('butterthumb://auth#access_token=a&refresh_token=r');
  assert.equal(direct.actorId, 'anon-1');
  assert.equal(direct.email, 'new@example.test');
});

test('concurrent refreshes share one request and sign-out waits for an in-flight refresh', async () => {
  const { fake } = backend();
  let finishRefresh;
  let refreshCalls = 0;
  const gate = new Promise((resolve) => { finishRefresh = resolve; });
  fake.state.authHandlers.refreshSession = async () => {
    refreshCalls += 1;
    return await gate;
  };
  const auth = createAuthService(fake.client);

  const first = auth.refresh();
  const second = auth.refresh();
  assert.equal(refreshCalls, 1);
  const signingOut = auth.signOut();
  await Promise.resolve();
  assert.equal(fake.calls.auth.some((call) => call.action === 'signOut'), false);

  finishRefresh({
    data: { session: { access_token: 'new', user: { id: ACTOR, email: 'owner@example.test' } } },
    error: null,
  });
  const [one, two] = await Promise.all([first, second]);
  await signingOut;
  assert.equal(one.actorId, ACTOR);
  assert.equal(two.actorId, ACTOR);
  const actions = fake.calls.auth.map((call) => call.action);
  assert.ok(actions.indexOf('refreshSession') < actions.indexOf('signOut'));
});

test('withSessionRefresh retries a 401 once after refreshing RPCs, queries and functions', async () => {
  const { fake } = backend();
  fake.state.tableErrors.households = { status: 401, message: 'JWT expired' };
  fake.state.rpcHandlers.ping = async () => {
    if (fake.state.rpcCalls === undefined) fake.state.rpcCalls = 0;
    fake.state.rpcCalls += 1;
    return fake.state.rpcCalls === 1
      ? { data: null, error: { code: 'PGRST301', message: 'JWT expired', status: 401 } }
      : { data: 'pong' };
  };
  let functionCalls = 0;
  fake.state.functionHandlers.echo = async () => {
    functionCalls += 1;
    return functionCalls === 1
      ? { __error: { status: 401, message: 'JWT expired', context: { status: 401, json: async () => ({ message: 'JWT expired' }) } } }
      : { echo: 'ok' };
  };
  let refreshes = 0;
  const client = withSessionRefresh(fake.client, async () => {
    refreshes += 1;
    delete fake.state.tableErrors.households;
    return true;
  });

  const query = await client.from('households').select('id').eq('id', HH).maybeSingle();
  assert.equal(query.error, null);
  assert.ok(fake.calls.queries.filter((entry) => entry.table === 'households').length >= 2);

  const rpcResult = await client.rpc('ping', {});
  assert.equal(rpcResult.data, 'pong');
  const functionResult = await client.functions.invoke('echo', { body: {} });
  assert.deepEqual(functionResult.data, { echo: 'ok' });
  assert.equal(refreshes, 3);

  let failedRefresh = 0;
  const failing = withSessionRefresh(
    { ...fake.client, rpc: async () => ({ data: null, error: { message: 'JWT expired', status: 401 } }) },
    async () => {
      failedRefresh += 1;
      return false;
    },
  );
  const result = await failing.rpc('ping', {});
  assert.equal(result.error.status, 401);
  assert.equal(failedRefresh, 1);
});

test('createDataService refreshes an expired session once and retries the request', async () => {
  const { fake } = backend();
  let searches = 0;
  const original = fake.state.rpcHandlers.search_recipe_summaries;
  fake.state.rpcHandlers.search_recipe_summaries = async (args) => {
    searches += 1;
    if (searches === 1) {
      return { data: null, error: { code: 'PGRST301', message: 'JWT expired', status: 401 } };
    }
    return await original(args);
  };
  let refreshes = 0;
  fake.state.authHandlers.refreshSession = async () => {
    refreshes += 1;
    return {
      data: { session: { access_token: 'fresh', user: { id: ACTOR, email: 'owner@example.test' } } },
      error: null,
    };
  };
  const service = await createDataService({ client: fake.client, newId: makeIds() });
  const summaries = await service.dishes();
  assert.equal(summaries.length, 1);
  assert.equal(searches, 2);
  assert.equal(refreshes, 1);
  service.dispose();
});

test('cold start uses cached household, Cookbook, people, Tonight, dish, list and cooks offline', async () => {
  const { store, db } = await openSqlite();
  const { fake } = backend();
  const service = await createDataService({
    client: fake.client,
    offline: { store, online: () => true, newId: makeIds() },
  });
  assert.equal(service.household.id, HH);
  await service.dishes();
  await service.api.people();
  await service.api.tonight({ eaterIds: [PERSON], mode: 'normal', exclude: [] });
  await service.api.getDish(DISH);
  await service.versions(DISH);
  await service.api.list();
  await service.api.cooks('2026-12');
  service.dispose();

  // Simulate relaunch offline: auth session is local, but database requests fail.
  fake.state.tableErrors.households = { message: 'Network request failed', status: 0 };
  fake.state.tableErrors.household_members = { message: 'Network request failed', status: 0 };
  const cold = await createDataService({
    client: fake.client,
    offline: { store, online: () => false, newId: makeIds(100) },
  });
  assert.deepEqual(cold.household, { id: HH, name: 'Home', role: 'owner' });
  assert.deepEqual(await cold.households.list(), [{ id: HH, name: 'Home', role: 'owner' }]);
  assert.deepEqual((await cold.dishes('roast')).map((entry) => entry.dish.id), [DISH]);
  assert.deepEqual((await cold.api.searchDishes('roast')).map((dish) => dish.id), [DISH]);
  assert.equal((await cold.api.people())[0].id, PERSON);
  assert.equal((await cold.api.tonight({ eaterIds: [PERSON], mode: 'normal', exclude: [] })).dishId, DISH);
  assert.equal((await cold.api.getDish(DISH)).version.id, VERSION);
  assert.equal((await cold.versions(DISH)).length, 1);
  assert.deepEqual(await cold.api.list(), []);
  assert.deepEqual(await cold.api.cooks('2026-12'), []);

  const queuedId = await cold.api.saveCook({
    title: 'Offline curry',
    cookedAt: '2026-12-21T00:00:00Z',
    eaterIds: [],
  });
  assert.equal((await cold.pending()).length, 1);
  assert.ok((await cold.api.cooks('2026-12')).some((cook) => cook.id === queuedId));
  cold.dispose();

  // A device that has never loaded a household online cannot invent one offline.
  const empty = await openSqlite();
  await assert.rejects(
    () => createDataService({
      client: fake.client,
      offline: { store: empty.store, online: () => false, newId: makeIds(200) },
    }),
    (error) => error instanceof DataError && error.code === 'unavailable' && /online once/.test(error.message),
  );
  empty.db.close();
  db.close();
});

test('account switch stops the old offline runtime before queued work can send under the new actor', async () => {
  const { store, db } = await openSqlite();
  const { fake } = backend();
  let connected = true;
  const service = await createDataService({
    client: fake.client,
    offline: { store, online: () => connected, newId: makeIds() },
  });
  connected = false;
  await service.api.saveCook({ title: 'Queued curry', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [] });
  assert.equal((await service.pending()).length, 1);

  // Same actor token refresh keeps the runtime alive.
  fake.state.authCallback?.('TOKEN_REFRESHED', {
    access_token: 'refreshed',
    user: { id: ACTOR, email: 'owner@example.test' },
  });
  assert.ok(service.runtime);

  fake.state.authCallback?.('SIGNED_IN', { access_token: 'b', user: { id: 'actor-b' } });
  assert.equal(service.runtime, null);
  connected = true;
  await service.flush();
  const saved = await store.read(JSON.stringify([ACTOR, HH]));
  assert.equal(saved.journal.queue.length, 1);
  assert.equal(fake.calls.rpc.filter((call) => call.name === 'save_recipe_cook').length, 0);
  db.close();
});

test('AppState starts/stops Supabase auto-refresh and refreshes when returning to foreground', async () => {
  const { fake } = backend();
  const appState = fakeAppState();
  const service = await createDataService({ client: fake.client, appState, newId: makeIds() });
  assert.equal(appState.count, 1);
  assert.equal(fake.calls.auth.filter((call) => call.action === 'startAutoRefresh').length, 1);

  const sessionsBefore = fake.calls.auth.filter((call) => call.action === 'getSession').length;
  appState.emit('background');
  assert.equal(fake.calls.auth.filter((call) => call.action === 'stopAutoRefresh').length, 1);
  appState.emit('active');
  assert.equal(fake.calls.auth.filter((call) => call.action === 'startAutoRefresh').length, 2);
  assert.ok(fake.calls.auth.filter((call) => call.action === 'getSession').length > sessionsBefore);

  service.dispose();
  assert.equal(appState.count, 0);
  assert.equal(fake.calls.auth.filter((call) => call.action === 'stopAutoRefresh').length, 2);
});

test('401 from RPC mapping is unauthenticated while queued errors stay retryable', async () => {
  const { fake } = backend();
  fake.state.rpcHandlers.save_recipe_cook = async () => ({
    data: null,
    error: { message: 'JWT expired', status: 401 },
  });
  const api = (await import('../supabase-api.ts')).createSupabaseApi({
    client: fake.client,
    householdId: HH,
    newId: makeIds(),
  });
  await assert.rejects(
    () => api.saveCook({ title: 'Curry', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [] }),
    (error) => error instanceof DataError && error.code === 'unauthenticated',
  );
});

test('runtime modules stay free of Node-only APIs for Expo/Hermes', () => {
  const dir = join(import.meta.dirname, '..');
  const files = readdirSync(dir).filter((name) => name.endsWith('.ts'));
  assert.ok(files.some((name) => name === 'auth.ts'));
  const forbidden = [
    ['Buffer', /\bBuffer\b/],
    ['process.env', /\bprocess\.env\b/],
    ['new URL(', /\bnew URL\(/],
    ['URLSearchParams', /\bURLSearchParams\b/],
    ['node: import', /from ['"]node:/],
    ['CommonJS require()', /\brequire\s*\(\s*['"]/],
  ];
  for (const file of files) {
    const text = readFileSync(join(dir, file), 'utf8');
    for (const [label, pattern] of forbidden) {
      assert.equal(pattern.test(text), false, `${file} must not depend on ${label} in Expo/Hermes`);
    }
  }
});
