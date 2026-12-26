import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { RequestError, supabaseRequest } from '../_shared/backend.mjs';
import { revenueCatHandler } from '../_shared/revenuecat.mjs';
import { trackAi } from '../_shared/meter.mjs';

const actor = '00000000-0000-0000-0000-000000000011';
const other = '00000000-0000-0000-0000-000000000012';
const reservationLimits = {
  requestId: 'reservation', operation: 'look', model: 'vision',
  maxInputTokens: 4096, maxOutputTokens: 256, maxAttempts: 2,
};

function webhookRequest(authorization, event) {
  return new Request('https://test.invalid', {
    method: 'POST',
    headers: { authorization },
    body: JSON.stringify({ event }),
  });
}

function snapshot(entitlements, subscriptions, requestDate = '2026-12-26T15:00:00Z') {
  return Response.json({
    request_date: requestDate,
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
  const unconfigured = makeWebhook({ apiKey: '', fetcher: async () => snapshot({}, {}) });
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

  const network = makeWebhook({
    fetcher: async () => { throw new Error('network down'); },
  });
  assert.equal((await network.handler(webhookRequest('secret', { type: 'RENEWAL', app_user_id: actor }))).status, 502);

  const unreadable = makeWebhook({
    fetcher: async () => new Response('not json', { status: 200 }),
  });
  assert.equal((await unreadable.handler(webhookRequest('secret', { type: 'RENEWAL', app_user_id: actor }))).status, 502);
});

test('RevenueCat webhook is idempotent for duplicate deliveries and records expired entitlements as inactive', async () => {
  const { writes, handler } = makeWebhook({
    fetcher: async () => snapshot(
      { paid: { expires_date: '2027-01-26T00:00:00Z', product_identifier: 'plus' } },
      { plus: { is_sandbox: false } },
    ),
  });
  const event = { type: 'RENEWAL', app_user_id: actor };
  assert.equal((await handler(webhookRequest('secret', event))).status, 200);
  assert.equal((await handler(webhookRequest('secret', event))).status, 200);
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[0], writes[1]);

  const expired = makeWebhook({
    fetcher: async () => snapshot(
      { paid: { expires_date: '2026-12-25T00:00:00Z', product_identifier: 'plus' } },
      { plus: { is_sandbox: false } },
    ),
  });
  assert.equal((await expired.handler(webhookRequest('secret', event))).status, 200);
  assert.equal(expired.writes[0][1].has_plus, false);
});

test('RevenueCat webhook bounds alias-fetch concurrency and returns 502 on lookup timeout', async () => {
  const aliases = Array.from({ length: 6 }, (_, index) =>
    '00000000-0000-0000-0000-' + String(index + 200).padStart(12, '0'));
  const writes = [];
  let active = 0;
  let maxActive = 0;
  const bounded = revenueCatHandler({
    db: { rpc: async (...args) => { writes.push(args); } },
    bearer: 'secret', apiKey: 'service', plusId: 'paid', householdId: 'shared',
    concurrency: 2,
    fetcher: async () => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active--;
      return snapshot({}, {});
    },
  });
  const response = await bounded(webhookRequest('secret', {
    type: 'TRANSFER', app_user_id: aliases[0], aliases,
  }));
  assert.equal(response.status, 200);
  assert.equal(maxActive, 2);
  assert.equal(writes.length, 6);

  let fetches = 0;
  const slowFetcher = async (_url, init) => {
    fetches++;
    return await new Promise((_resolve, reject) => {
      const abort = () => reject(new Error('aborted'));
      if (init?.signal?.aborted) abort();
      else init?.signal?.addEventListener('abort', abort, { once: true });
    });
  };
  const timedOut = revenueCatHandler({
    db: { rpc: async () => {} },
    bearer: 'secret', apiKey: 'service', plusId: 'paid', householdId: 'shared',
    concurrency: 1, aliasTimeoutMs: 20, totalTimeoutMs: 1000, fetcher: slowFetcher,
  });
  assert.equal((await timedOut(webhookRequest('secret', {
    type: 'RENEWAL', app_user_id: actor,
  }))).status, 502);
  assert.equal(fetches, 1);

  const budgeted = revenueCatHandler({
    db: { rpc: async () => {} },
    bearer: 'secret', apiKey: 'service', plusId: 'paid', householdId: 'shared',
    concurrency: 1, aliasTimeoutMs: 1000, totalTimeoutMs: 15, fetcher: slowFetcher,
  });
  assert.equal((await budgeted(webhookRequest('secret', {
    type: 'RENEWAL', app_user_id: actor,
  }))).status, 502);
});

test('RevenueCat webhook applies its shared delivery limit before provider work', async () => {
  let fetched = 0;
  let writes = 0;
  const limited = revenueCatHandler({
    db: {
      rpc: async () => { writes++; },
      consumeRateLimit: async (bucket, maxRequests, windowSeconds) => {
        assert.equal(bucket, 'webhook:revenuecat');
        assert.equal(maxRequests, 120);
        assert.equal(windowSeconds, 60);
        return { allowed: false, retryAfter: 9 };
      },
    },
    bearer: 'secret', apiKey: 'service', plusId: 'paid', householdId: 'shared',
    fetcher: async () => { fetched++; return snapshot({}, {}); },
  });
  const response = await limited(webhookRequest('secret', {
    type: 'RENEWAL', app_user_id: actor,
  }));
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '9');
  assert.equal(fetched, 0);
  assert.equal(writes, 0);
});

test('reserve runs first, provider bounds are loaded, and unanswered calls retain usage', async () => {
  const rpc = [];
  const db = {
    rpc: async (...args) => {
      rpc.push(args);
      if (args[0] === 'ai_request_limits') return reservationLimits;
      return 'reservation';
    },
  };
  const meter = trackAi(db, 'vision', 'look',
    async (context) => {
      assert.equal(rpc[0][0], 'reserve_ai_request');
      assert.equal(rpc[1][0], 'ai_request_limits');
      assert.deepEqual(context.limits, reservationLimits);
      return { verdict: 'unclear', usage: { prompt_tokens: 42, completion_tokens: 5 } };
    },
  );
  await meter({ caller: { actor }, household: 'household' });
  assert.deepEqual(rpc[2], ['finish_ai_request', {
    request_id: 'reservation', result: 'unanswered', tokens_in: 42, tokens_out: 5,
  }, { service: true }]);
});

test('an answered model call records its tokens and cost basis, and a thrown provider call preserves usage on failure', async () => {
  const rpc = [];
  const db = {
    rpc: async (...args) => {
      rpc.push(args);
      if (args[0] === 'ai_request_limits') return reservationLimits;
      return 'reservation';
    },
  };
  const answered = trackAi(db, 'vision', 'look', async () => ({
    verdict: 'ready', usage: { prompt_tokens: 120, completion_tokens: 8 },
  }));
  await answered({ caller: { actor }, household: 'household' });
  assert.deepEqual(rpc[2][1], {
    request_id: 'reservation', result: 'answered', tokens_in: 120, tokens_out: 8,
  });

  rpc.length = 0;
  const failing = trackAi(db, 'vision', 'import', async () => {
    const error = new Error('provider down');
    error.usage = { prompt_tokens: 30, completion_tokens: 4 };
    throw error;
  });
  await assert.rejects(() => failing({ caller: { actor }, household: 'household' }), /provider down/);
  assert.deepEqual(rpc[2], ['finish_ai_request', {
    request_id: 'reservation', result: 'failed', tokens_in: 30, tokens_out: 4,
  }, { service: true }]);

  rpc.length = 0;
  const unknown = trackAi(db, 'vision', 'import', async () => { throw new Error('provider down'); });
  await assert.rejects(() => unknown({ caller: { actor }, household: 'household' }), /provider down/);
  assert.deepEqual(rpc[2][1], {
    request_id: 'reservation', result: 'failed', tokens_in: null, tokens_out: null,
  });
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

test('a rejected reservation never calls the provider, and a missing model fails closed before reserving', async () => {
  let calls = 0;
  let reservations = 0;
  const rejected = trackAi({ rpc: async () => { reservations++; throw new Error('Disabled'); } }, 'vision', 'look',
    async () => { calls++; });
  await assert.rejects(() => rejected({ caller: { actor }, household: 'household' }), /Disabled/);
  assert.equal(calls, 0);
  assert.equal(reservations, 1);

  calls = 0;
  reservations = 0;
  const missingModel = trackAi({ rpc: async () => { reservations++; return 'reservation'; } }, undefined, 'look',
    async () => { calls++; });
  await assert.rejects(
    () => missingModel({ caller: { actor }, household: 'household' }),
    (error) => error instanceof RequestError && error.status === 503,
  );
  assert.equal(calls, 0);
  assert.equal(reservations, 0);

  calls = 0;
  const noReservation = trackAi({ rpc: async () => null }, 'vision', 'look', async () => { calls++; });
  await assert.rejects(
    () => noReservation({ caller: { actor }, household: 'household' }),
    (error) => error instanceof RequestError && error.status === 503
      && error.message === 'AI metering returned no reservation.',
  );
  assert.equal(calls, 0);

  calls = 0;
  const rpc = [];
  const noLimits = trackAi({
    rpc: async (...args) => {
      rpc.push(args);
      return args[0] === 'reserve_ai_request' ? 'reservation' : null;
    },
  }, 'vision', 'look', async () => { calls++; });
  await assert.rejects(
    () => noLimits({ caller: { actor }, household: 'household' }),
    (error) => error instanceof RequestError && error.status === 503
      && error.message === 'AI request limits are unavailable.',
  );
  assert.equal(calls, 0);
  assert.deepEqual(rpc.at(-1), ['finish_ai_request', {
    request_id: 'reservation', result: 'failed', tokens_in: null, tokens_out: null,
  }, { service: true }]);
});

test('provider token bounds and retry limits come from the stored reservation', async () => {
  const contexts = [];
  const limits = { ...reservationLimits, maxOutputTokens: 96, maxAttempts: 3 };
  const meter = trackAi({
    rpc: async (name) => {
      if (name === 'ai_request_limits') return limits;
      return 'reservation';
    },
  }, 'vision', 'look', async (context) => {
    contexts.push(context);
    return { verdict: 'ready', usage: { prompt_tokens: 1, completion_tokens: 1 } };
  });
  await meter({ caller: { actor }, household: 'household' });
  assert.deepEqual(contexts[0].limits, limits);
});

test('a preflight configuration failure consumes no reservation and no provider call', async () => {
  let reservations = 0;
  let calls = 0;
  const meter = trackAi({ rpc: async () => { reservations++; return 'reservation'; } }, 'vision', 'look',
    async () => { calls++; },
    { preflight() { throw new RequestError(503, 'Photo checks are temporarily unavailable.'); } });
  await assert.rejects(
    () => meter({ caller: { actor }, household: 'household' }),
    (error) => error instanceof RequestError && error.status === 503,
  );
  assert.equal(reservations, 0);
  assert.equal(calls, 0);
});

test('metering failures are fail-closed and do not hide the original provider error', async () => {
  const finishDown = {
    rpc: async (name) => {
      if (name === 'reserve_ai_request') return 'reservation';
      if (name === 'ai_request_limits') return reservationLimits;
      throw new Error('finish down');
    },
  };
  const success = trackAi(finishDown, 'vision', 'look', async () => ({ verdict: 'ready' }));
  await assert.rejects(() => success({ caller: { actor }, household: 'household' }), /finish down/);

  const original = console.error;
  console.error = () => {};
  try {
    const providerFailure = trackAi({
      rpc: async (name) => {
        if (name === 'reserve_ai_request') return 'reservation';
        if (name === 'ai_request_limits') return reservationLimits;
        throw new Error('finish down');
      },
    }, 'vision', 'look', async () => { throw new Error('provider down'); });
    await assert.rejects(() => providerFailure({ caller: { actor }, household: 'household' }), /provider down/);
  } finally {
    console.error = original;
  }
});

test('import drafts are classified by their text when metered through trackAi', async () => {
  const rpc = [];
  const db = {
    rpc: async (...args) => {
      rpc.push(args);
      if (args[0] === 'ai_request_limits') return reservationLimits;
      return 'reservation';
    },
  };
  const ok = trackAi(db, 'vision', 'import', async () => ({
    text: 'Pancakes\n2 servings', usage: { prompt_tokens: 10, completion_tokens: 5 },
  }));
  await ok({ caller: { actor }, household: 'household' });
  assert.equal(rpc[2][1].result, 'answered');
  assert.equal(rpc[2][1].tokens_in, 10);

  rpc.length = 0;
  const blank = trackAi(db, 'vision', 'import', async () => ({
    text: '   ', usage: { prompt_tokens: 10, completion_tokens: 0 },
  }));
  await blank({ caller: { actor }, household: 'household' });
  assert.equal(rpc[2][1].result, 'unanswered');
});

test('server errors map to consistent HTTP statuses and include safe user-facing messages', async () => {
  const make = (code, message, status = 400) => supabaseRequest({
    url: 'https://db.test', publicKey: 'anon', serviceKey: 'service',
    fetcher: async () => Response.json({ code, message }, { status }),
  });
  const rpc = (db, name = 'reserve_ai_request') => db.rpc(name, {}, { service: true });

  await assert.rejects(
    () => rpc(make('PT402', 'Photo check allowance reached.')),
    (error) => error instanceof RequestError && error.status === 429 && error.message === 'Photo check allowance reached.',
  );
  await assert.rejects(
    () => rpc(make('PT503', 'AI requests are disabled.')),
    (error) => error instanceof RequestError && error.status === 503 && error.message === 'AI requests are disabled.',
  );
  await assert.rejects(
    () => rpc(make('42501', 'Household unavailable.'), 'finish_ai_request'),
    (error) => error instanceof RequestError && error.status === 403 && error.message === 'Household unavailable.',
  );
  await assert.rejects(
    () => rpc(make('PGRST202', 'Could not find the function public.reserve_ai_request', 404)),
    (error) => error instanceof RequestError && error.status === 503
      && error.message === 'AI metering is temporarily unavailable.',
  );
  await assert.rejects(
    () => rpc(make('40001', 'stale'), 'get_recipe'),
    (error) => error instanceof RequestError && error.status === 409
      && error.message === 'The recipe has changed. Refresh it and try again.',
  );
});

test('every provider-calling function goes through the AI meter and off switch', () => {
  const look = readFileSync(new URL('../look/index.ts', import.meta.url), 'utf8');
  const propose = readFileSync(new URL('../propose/index.ts', import.meta.url), 'utf8');
  const importFn = new URL('../import-recipe/index.ts', import.meta.url);
  assert.match(look, /trackAi\(/);
  assert.match(look, /'look'/);
  assert.match(look, /preflight/);
  assert.match(propose, /trackAi\(/);
  assert.match(propose, /'living_recipe'/);
  // Photo transcription for import is metered on the C5 branch's import function when it lands here.
  let source = null;
  try {
    source = readFileSync(importFn, 'utf8');
  } catch {
    // The import function is not on this branch yet; its metering is covered by the C5/C10 merge checklist.
  }
  if (source !== null) {
    assert.match(source, /reserveImportRequest|reserve_ai_request/);
    assert.match(source, /finishImportRequest|finish_ai_request/);
  }
});
