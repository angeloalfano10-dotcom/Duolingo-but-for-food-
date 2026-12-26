import assert from 'node:assert/strict';
import test from 'node:test';
import { RequestError } from '../_shared/backend.mjs';
import { proposeHandler } from '../_shared/propose-handler.mjs';

const id = '00000000-0000-0000-0000-000000000011';
const caller = { actor: id, authorization: 'Bearer cook' };

function request(body, method = 'POST') {
  return new Request('https://test.invalid/propose', {
    method,
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
}

test('proposal creation reads through the caller session and writes against the exact version', async () => {
  let writes = 0;
  let available = false;
  const submit = proposeHandler({
    authenticate: async () => caller,
    async request(path, credentials) {
      assert.equal(credentials.authorization, caller.authorization);
      if (path.includes('/cooks')) {
        assert.match(path, /select=dish_id%2Cversion_id%2Chousehold_id/);
        return available ? [{ dish_id: 'dish', version_id: 'v1', household_id: 'home' }] : [];
      }
      assert.match(path, /\/people\?/);
      assert.match(path, /household_id=eq\.home/);
      assert.match(path, /select=allergies/);
      return [{ allergies: [' Peanuts '] }, { allergies: [] }];
    },
    async rpc(name, args, credentials) {
      if (name === 'get_recipe') {
        assert.equal(credentials.authorization, caller.authorization);
        return { version: { id: 'v1', ingredients: [{ id: 'salt', name: 'Salt', unit: 'tsp', quantity: 2 }], steps: [] } };
      }
      writes++;
      assert.equal(credentials.service, true);
      assert.equal(args.expected_base, 'v1');
      assert.equal(args.actor, id);
      assert.deepEqual(args.edits, [{ target: 'ingredient', targetId: 'salt', field: 'quantity', from: 2, to: 1 }]);
      return { id: 'proposal' };
    },
  });
  assert.equal((await submit(request({ cookId: id, feedback: 'Use 1 tsp of salt.' }))).status, 404);
  assert.equal(writes, 0);
  available = true;
  assert.deepEqual(await (await submit(request({ cookId: id, feedback: 'Use 1 tsp of salt.' }))).json(), { id: 'proposal' });
  assert.equal(writes, 1);
});

test('rejects bad methods and input before reading the recipe', async () => {
  const untouched = {
    authenticate: async () => { throw new Error('should not authenticate'); },
    request: async () => { throw new Error('should not read'); },
    rpc: async () => { throw new Error('should not write'); },
  };
  const submit = proposeHandler(untouched);
  assert.equal((await submit(request(undefined, 'GET'))).status, 405);

  const db = {
    authenticate: async () => caller,
    request: async () => { throw new Error('should not read'); },
    rpc: async () => { throw new Error('should not write'); },
  };
  const withCaller = proposeHandler(db);
  assert.equal((await withCaller(request({ cookId: 'not-a-uuid', feedback: 'Use less salt.' }))).status, 400);
  assert.equal((await withCaller(request({ cookId: id, feedback: 'x'.repeat(1001) }))).status, 400);
  assert.equal((await withCaller(request({ cookId: id, feedback: 3 }))).status, 400);
  assert.equal((await withCaller(request('{'))).status, 400);
});

test('authentication failures surface before any cook read', async () => {
  const submit = proposeHandler({
    authenticate: async () => { throw new RequestError(401, 'Sign in first.'); },
    request: async () => { throw new Error('should not read'); },
    rpc: async () => { throw new Error('should not write'); },
  });
  assert.equal((await submit(request({ cookId: id, feedback: 'Use less salt.' }))).status, 401);
});

test('returns not found and stale-recipe conflicts without persisting', async () => {
  let rpcCalls = 0;
  let writes = 0;
  let cook = { dish_id: null, version_id: null, household_id: 'home' };
  const submit = proposeHandler({
    authenticate: async () => caller,
    request: async (path) => {
      assert.match(path, /\/cooks\?/);
      return [cook];
    },
    rpc: async (name) => {
      rpcCalls++;
      if (name === 'get_recipe') return { version: { id: 'v1' } };
      writes++;
      return { id: 'proposal' };
    },
  });

  assert.equal((await submit(request({ cookId: id, feedback: 'Use less salt.' }))).status, 404);
  assert.equal(rpcCalls, 0);

  cook = { dish_id: 'dish', version_id: 'v-old', household_id: 'home' };
  assert.equal((await submit(request({ cookId: id, feedback: 'Use less salt.' }))).status, 409);
  assert.equal(rpcCalls, 1);
  assert.equal(writes, 0);
});


test('returns not found when the recipe payload has no version', async () => {
  let writes = 0;
  const submit = proposeHandler({
    authenticate: async () => caller,
    request: async (path) => (path.includes('/cooks')
      ? [{ dish_id: 'dish', version_id: 'v1', household_id: 'home' }]
      : [{ allergies: [] }]),
    rpc: async (name) => {
      if (name === 'get_recipe') return {};
      writes++;
      return {};
    },
  });
  assert.equal((await submit(request({ cookId: id, feedback: 'Use less salt.' }))).status, 404);
  assert.equal(writes, 0);
});

test('household allergies reach the proposal engine and malformed people rows are ignored', async () => {
  const version = {
    id: 'v1',
    dishId: 'dish',
    number: 1,
    servings: 2,
    minutes: 10,
    ingredients: [{ id: 'peanuts', name: 'Peanuts', quantity: 50, unit: 'g', estimated: false }],
    steps: [{ id: 'serve', text: 'Serve hot.' }],
    createdAt: '2026-12-26T12:00:00Z',
  };
  let saved;
  const submit = (people) => proposeHandler({
    authenticate: async () => caller,
    request: async (path) => (path.includes('/cooks')
      ? [{ dish_id: 'dish', version_id: 'v1', household_id: 'home' }]
      : people),
    async rpc(name, args) {
      if (name === 'get_recipe') return { version };
      saved = args;
      return { id: 'proposal' };
    },
  });
  const feedback = 'Change the serving step to “Serve hot with peanuts.”';

  assert.equal((await submit([{ allergies: [] }])(request({ cookId: id, feedback }))).status, 200);
  assert.deepEqual(saved.edits, [
    { target: 'step', targetId: 'serve', field: 'text', from: 'Serve hot.', to: 'Serve hot with peanuts.' },
  ]);
  assert.equal(saved.confidence_level, 'high');

  saved = null;
  const blocked = submit([{ allergies: [' Nuts '] }, null, { allergies: 'nope' }, { allergies: [7, ' '] }]);
  assert.equal((await blocked(request({ cookId: id, feedback }))).status, 200);
  assert.deepEqual(saved.edits, []);
  assert.equal(saved.confidence_level, 'low');

  saved = null;
  const malformed = submit(null);
  assert.equal((await malformed(request({ cookId: id, feedback: 'Use less salt.' }))).status, 200);
  assert.equal(saved.edits.length, 0);
});
