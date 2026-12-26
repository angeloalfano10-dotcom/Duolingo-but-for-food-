import assert from 'node:assert/strict';
import test from 'node:test';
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
