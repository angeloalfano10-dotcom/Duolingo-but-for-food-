import assert from 'node:assert/strict';
import test from 'node:test';
import { revenueCatHandler } from '../_shared/revenuecat.mjs';
import { trackAi } from '../_shared/meter.mjs';

const actor = '00000000-0000-0000-0000-000000000011';

test('untrusted RevenueCat events cannot grant an entitlement and authenticated events reconcile the provider snapshot', async () => {
  const writes = [];
  const webhook = revenueCatHandler({
    db: { rpc: async (...args) => writes.push(args) },
    bearer: 'secret', apiKey: 'service', plusId: 'paid', householdId: 'shared',
    fetcher: async (url) => {
      assert.equal(url, 'https://api.revenuecat.com/v1/subscribers/' + actor);
      return Response.json({ request_date: '2026-12-26T15:00:00Z',
        subscriber: { entitlements: {
          paid: { expires_date: '2027-01-26T00:00:00Z', product_identifier: 'plus' },
          shared: { expires_date: '2027-01-26T00:00:00Z', product_identifier: 'household' },
        }, subscriptions: { plus: { is_sandbox: false }, household: { is_sandbox: true } } } });
    },
  });
  const request = (value) => new Request('https://test.invalid', { method: 'POST', headers: { authorization: value },
    body: JSON.stringify({ event: { type: 'CANCELLATION', app_user_id: actor, entitlement_ids: ['shared'] } }) });

  assert.equal((await webhook(request('forged'))).status, 401);
  assert.equal(writes.length, 0);
  assert.equal((await webhook(request('secret'))).status, 200);
  assert.deepEqual(writes[0], ['record_revenuecat_entitlements', {
    actor, has_plus: true, plus_end: '2027-01-26T00:00:00Z', has_household: false,
    household_end: null, observed: '2026-12-26T15:00:00Z',
  }, { service: true }]);
});

test('reserve runs first and unanswered model calls retain usage without consuming a successful check', async () => {
  const rpc = [];
  const meter = trackAi({ rpc: async (...args) => { rpc.push(args); return 'reservation'; } }, 'vision', 'look',
    async () => {
      assert.equal(rpc[0][0], 'reserve_ai_request');
      return { verdict: 'unclear', usage: { prompt_tokens: 42, completion_tokens: 5 } };
    },
  );
  await meter({ caller: { actor }, household: 'household' });
  assert.deepEqual(rpc[1], ['finish_ai_request', {
    request_id: 'reservation', result: 'unanswered', tokens_in: 42, tokens_out: 5,
  }, { service: true }]);
});

test('a rejected reservation never calls the provider', async () => {
  let calls = 0;
  const meter = trackAi({ rpc: async () => { throw new Error('Disabled'); } }, 'vision', 'look',
    async () => { calls++; });
  await assert.rejects(() => meter({ caller: { actor }, household: 'household' }), /Disabled/);
  assert.equal(calls, 0);
});
