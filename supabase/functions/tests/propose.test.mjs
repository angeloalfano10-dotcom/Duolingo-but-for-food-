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
    async rpc(name, args, credentials) {
      if (name === 'get_proposal_context') {
        assert.equal(credentials.authorization, caller.authorization);
        assert.deepEqual(args, { cook: id });
        return available ? {
          dishId: 'dish', householdId: 'home', cookVersionId: 'v1', allergies: [' Peanuts '],
          version: { id: 'v1', ingredients: [{ id: 'salt', name: 'Salt', unit: 'tsp', quantity: 2 }], steps: [] },
        } : null;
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
  let context = null;
  const submit = proposeHandler({
    authenticate: async () => caller,
    rpc: async (name) => {
      rpcCalls++;
      if (name === 'get_proposal_context') return context;
      writes++;
      return { id: 'proposal' };
    },
  });

  assert.equal((await submit(request({ cookId: id, feedback: 'Use less salt.' }))).status, 404);
  assert.equal(rpcCalls, 1);

  context = { dishId: 'dish', cookVersionId: 'v-old', householdId: 'home', version: { id: 'v1' } };
  assert.equal((await submit(request({ cookId: id, feedback: 'Use less salt.' }))).status, 409);
  assert.equal(rpcCalls, 2);
  assert.equal(writes, 0);
});


test('returns not found when the recipe payload has no version', async () => {
  let writes = 0;
  const submit = proposeHandler({
    authenticate: async () => caller,
    rpc: async (name) => {
      if (name === 'get_proposal_context') return {};
      writes++;
      return {};
    },
  });
  assert.equal((await submit(request({ cookId: id, feedback: 'Use less salt.' }))).status, 404);
  assert.equal(writes, 0);
});

test('household allergies reach the proposal engine and malformed values are ignored', async () => {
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
  const submit = (allergies) => proposeHandler({
    authenticate: async () => caller,
    async rpc(name, args) {
      if (name === 'get_proposal_context') return { version, allergies, householdId: 'home', dishId: 'dish' };
      saved = args;
      return { id: 'proposal' };
    },
  });
  const feedback = 'Change the serving step to “Serve hot with peanuts.”';

  assert.equal((await submit([])(request({ cookId: id, feedback }))).status, 200);
  assert.deepEqual(saved.edits, [
    { target: 'step', targetId: 'serve', field: 'text', from: 'Serve hot.', to: 'Serve hot with peanuts.' },
  ]);
  assert.equal(saved.confidence_level, 'high');

  saved = null;
  const blocked = submit([' Nuts ', null, 7, ' ']);
  assert.equal((await blocked(request({ cookId: id, feedback }))).status, 200);
  assert.deepEqual(saved.edits, []);
  assert.equal(saved.confidence_level, 'low');

  saved = null;
  const malformed = submit(null);
  assert.equal((await malformed(request({ cookId: id, feedback: 'Use less salt.' }))).status, 200);
  assert.equal(saved.edits.length, 0);
});
