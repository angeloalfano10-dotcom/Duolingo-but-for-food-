import assert from 'node:assert/strict';
import test from 'node:test';
import { proposeHandler } from '../_shared/propose-handler.mjs';

test('proposal creation reads through the caller session and writes against the exact version', async () => {
  const id = '00000000-0000-0000-0000-000000000011';
  const caller = { actor: id, authorization: 'Bearer cook' };
  let writes = 0;
  let available = false;
  const submit = proposeHandler({
    authenticate: async () => caller,
    async request(path, credentials) {
      assert.equal(credentials.authorization, caller.authorization);
      return path.includes('/cooks') ? (available ? [{ dish_id: 'dish', version_id: 'v1' }] : []) : [];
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
  const request = () => new Request('https://test.invalid/propose', {
    method: 'POST', body: JSON.stringify({ cookId: id, feedback: 'Use 1 tsp of salt.' }),
  });
  assert.equal((await submit(request())).status, 404);
  assert.equal(writes, 0);
  available = true;
  assert.deepEqual(await (await submit(request())).json(), { id: 'proposal' });
  assert.equal(writes, 1);
});
