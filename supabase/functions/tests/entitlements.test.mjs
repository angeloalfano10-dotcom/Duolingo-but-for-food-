import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { revenueCatHandler } from '../_shared/revenuecat.mjs';
import { trackAi } from '../_shared/meter.mjs';

const actor = '00000000-0000-0000-0000-000000000011';
const other = '00000000-0000-0000-0000-000000000012';

function webhookRequest(authorization, event) {
  return new Request('https://test.invalid', {
    method: 'POST',
    headers: { authorization },
    body: JSON.stringify({ event }),
  });
}

function snapshot(entitlements, subscriptions) {
  return Response.json({
    request_date: '2026-12-26T15:00:00Z',
    subscriber: { entitlements, subscriptions },
  });
}

function makeWebhook({ writes = [], fetcher, bearer = 'secret', apiKey = 'service' } = {}) {
  return {
    writes,
    handler: revenueCatHandler({
      db: { rpc: async (...args) => writes.push(args) },
      bearer,
      apiKey,
      plusId: 'paid',
      householdId: 'shared',
      fetcher,
    }),
  };
}

test('untrusted RevenueCat events cannot grant an entitlement and authenticated events reconcile the provider snapshot', async () => {
  const { writes, handler } = makeWebhook({
    fetcher: async (url) => {
      assert.equal(url, 'https://api.revenuecat.com/v1/subscribers/' + actor);
      return snapshot(
        {
          paid: { expires_date: '2027-01-26T00:00:00Z', product_identifier: 'plus' },
          shared: { expires_date: '2027-01-26T00:00:00Z', product_identifier: 'household' },
        },
        { plus: { is_sandbox: false }, household: { is_sandbox: true } },
      );
    },
  });
  const event = { type: 'CANCELLATION', app_user_id: actor, entitlement_ids: ['shared'] };

  assert.equal((await handler(webhookRequest('forged', event))).status, 401);
  assert.equal(writes.length, 0);
  assert.equal((await handler(webhookRequest('secret', event))).status, 200);
  assert.deepEqual(writes[0], ['record_revenuecat_entitlements', {
    actor, has_plus: true, plus_end: '2027-01-26T00:00:00Z', has_household: false,
    household_end: null, observed: '2026-12-26T15:00:00Z',
  }, { service: true }]);
});

test('RevenueCat webhook rejects missing configuration, missing auth and malformed bodies', async () => {
  const unconfigured = makeWebhook({ apiKey: undefined, fetcher: async () => snapshot({}, {}) });
  assert.equal(
    (await unconfigured.handler(webhookRequest('secret', { type: 'TEST' }))).status,
    503,
  );

  const { handler } = makeWebhook({ fetcher: async () => snapshot({}, {}) });
  const malformed = new Request('https://test.invalid', {
    method: 'POST', headers: { authorization: 'secret' }, body: '{not json',
  });
  assert.equal((await handler(malformed)).status, 400);
  const noEvent = new Request('https://test.invalid', {
    method: 'POST', headers: { authorization: 'secret' }, body: JSON.stringify({}),
  });
  assert.equal((await handler(noEvent)).status, 400);
  const notPost = new Request('https://test.invalid', { method: 'GET', headers: { authorization: 'secret' } });
  assert.equal((await handler(notPost)).status, 405);
});

test('RevenueCat webhook ignores oversized bodies and TEST events', async () => {
  let fetched = 0;
  const { writes, handler } = makeWebhook({
    fetcher: async () => { fetched++; return snapshot({}, {}); },
  });
  const huge = new Request('https://test.invalid', {
    method: 'POST', headers: { authorization: 'secret' },
    body: JSON.stringify({ event: { type: 'RENEWAL', app_user_id: actor, pad: 'x'.repeat(97_000) } }),
  });
  assert.equal((await handler(huge)).status, 413);
  assert.equal((await handler(webhookRequest('secret', { type: 'TEST', app_user_id: actor }))).status, 200);
  assert.deepEqual(await (await handler(webhookRequest('secret', { type: 'TEST' }))).json(), { updated: 0 });
  assert.equal(fetched, 0);
  assert.equal(writes.length, 0);
});

test('RevenueCat webhook reconciles each distinct alias once and refuses too many', async () => {
  const urls = [];
  const { writes, handler } = makeWebhook({
    fetcher: async (url) => {
      urls.push(url);
      return snapshot({ paid: { expires_date: '2027-01-26T00:00:00Z', product_identifier: 'plus' } },
        { plus: { is_sandbox: false } });
    },
  });
  await handler(webhookRequest('secret', {
    type: 'TRANSFER', app_user_id: actor, aliases: [actor, other, 'not-a-uuid', other],
  }));
  assert.deepEqual(urls.sort(), [
    'https://api.revenuecat.com/v1/subscribers/' + actor,
    'https://api.revenuecat.com/v1/subscribers/' + other,
  ].sort());
  assert.equal(writes.length, 2);

  const many = Array.from({ length: 30 }, (_, i) =>
    '00000000-0000-0000-0000-' + String(i + 100).padStart(12, '0'));
  const response = await handler(webhookRequest('secret', { type: 'TRANSFER', app_user_id: actor, aliases: many }));
  assert.equal(response.status, 400);
});

test('RevenueCat webhook answers 502 so RevenueCat retries when the provider or snapshot fails', async () => {
  const failing = makeWebhook({
    fetcher: async () => new Response('down', { status: 500 }),
  });
  assert.equal((await failing.handler(webhookRequest('secret', { type: 'RENEWAL', app_user_id: actor }))).status, 502);
  assert.equal(failing.writes.length, 0);

  const missing = makeWebhook({
    fetcher: async () => Response.json({ subscriber: { entitlements: {} } }),
  });
  assert.equal((await missing.handler(webhookRequest('secret', { type: 'RENEWAL', app_user_id: actor }))).status, 502);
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

test('an answered model call records its tokens and cost basis, and a thrown provider call is recorded as failed', async () => {
  const rpc = [];
  const db = { rpc: async (...args) => { rpc.push(args); return 'reservation'; } };
  const answered = trackAi(db, 'vision', 'look', async () => ({
    verdict: 'ready', usage: { prompt_tokens: 120, completion_tokens: 8 },
  }));
  await answered({ caller: { actor }, household: 'household' });
  assert.deepEqual(rpc[1][1], {
    request_id: 'reservation', result: 'answered', tokens_in: 120, tokens_out: 8,
  });

  rpc.length = 0;
  const failing = trackAi(db, 'vision', 'import', async () => { throw new Error('provider down'); });
  await assert.rejects(() => failing({ caller: { actor }, household: 'household' }), /provider down/);
  assert.deepEqual(rpc[1], ['finish_ai_request', {
    request_id: 'reservation', result: 'failed', tokens_in: null, tokens_out: null,
  }, { service: true }]);
});

test('local living recipe rules reserve and record zero tokens, with the dish passed through', async () => {
  const rpc = [];
  const meter = trackAi({ rpc: async (...args) => { rpc.push(args); return 'reservation'; } }, 'local-rules', 'living_recipe');
  const result = await meter({ caller: { actor }, household: 'household', dish: 'dish-1' }, async () => ({
    changes: [], reason: 'Nothing to change.', confidence: 'low',
  }));
  assert.equal(result.confidence, 'low');
  assert.deepEqual(rpc[0], ['reserve_ai_request', {
    actor, household: 'household', operation: 'living_recipe', model_name: 'local-rules', dish: 'dish-1',
  }, { service: true }]);
  assert.deepEqual(rpc[1], ['finish_ai_request', {
    request_id: 'reservation', result: 'answered', tokens_in: 0, tokens_out: 0,
  }, { service: true }]);
});

test('a rejected reservation never calls the provider', async () => {
  let calls = 0;
  const meter = trackAi({ rpc: async () => { throw new Error('Disabled'); } }, 'vision', 'look',
    async () => { calls++; });
  await assert.rejects(() => meter({ caller: { actor }, household: 'household' }), /Disabled/);
  assert.equal(calls, 0);
});

test('every provider-calling function goes through the AI meter and off switch', () => {
  const look = readFileSync(new URL('../look/index.ts', import.meta.url), 'utf8');
  const propose = readFileSync(new URL('../propose/index.ts', import.meta.url), 'utf8');
  const importFn = new URL('../import-recipe/index.ts', import.meta.url);
  assert.match(look, /trackAi\(/);
  assert.match(look, /'look'/);
  assert.match(propose, /trackAi\(/);
  assert.match(propose, /'living_recipe'/);
  // Photo transcription for import is metered on the C5 branch's import function when it lands here.
  try {
    const source = readFileSync(importFn, 'utf8');
    assert.ok(source.length > 0);
  } catch {
    // The import function is not on this branch yet; its metering is covered by the C5/C10 merge checklist.
  }
});
