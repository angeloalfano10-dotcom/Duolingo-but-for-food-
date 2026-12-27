import assert from 'node:assert/strict';
import test from 'node:test';
import { handler, RequestError, supabaseRequest } from '../_shared/backend.mjs';
import {
  headerMutationId,
  isReplayResult,
  lookupIdempotency,
  parseMutationId,
  resolveMutationId,
} from '../_shared/ai-idempotency.mjs';
import { lookHandler } from '../_shared/look-handler.mjs';
import { trackAi } from '../_shared/meter.mjs';
import { observe } from '../_shared/observability.mjs';
import { proposeHandler } from '../_shared/propose-handler.mjs';

const actor = '00000000-0000-0000-0000-000000000011';
const household = '00000000-0000-0000-0000-000000000101';
const versionId = '00000000-0000-0000-0000-000000000201';
const cookId = '00000000-0000-0000-0000-000000000301';
const mutation = '10000000-0000-4000-8000-000000000001';
const token = 'Bearer user-token';
const tinyJpeg = Uint8Array.of(255, 216, 255, 225, 0, 5, 71, 80, 83, 255, 218, 0, 2, 12, 255, 0, 255, 217, 99);

function post(body, headers = { authorization: token }) {
  return new Request('https://test.invalid/functions/v1/demo', {
    method: 'POST',
    headers,
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
}

test('mutation id parsing accepts header or body UUIDs and rejects conflicts or malformed values', () => {
  assert.equal(parseMutationId(undefined), null);
  assert.equal(parseMutationId(''), null);
  assert.equal(parseMutationId(` ${mutation.toUpperCase()} `), mutation);
  assert.throws(() => parseMutationId('not-a-uuid'), (error) => error instanceof RequestError && error.status === 400);
  assert.equal(headerMutationId(post({}, { authorization: token, 'idempotency-key': mutation })), mutation);
  assert.equal(headerMutationId(post({}, { authorization: token, 'x-mutation-id': mutation })), mutation);
  assert.equal(headerMutationId(post({}, { authorization: token })), null);
  assert.equal(resolveMutationId(mutation, mutation), mutation);
  assert.throws(
    () => resolveMutationId(mutation, '10000000-0000-4000-8000-000000000002'),
    (error) => error instanceof RequestError && error.status === 400,
  );
});

test('structured request logs include correlation fields and never the request body', async () => {
  const logs = [];
  const errors = [];
  const originalLog = console.log;
  const originalError = console.error;
  console.log = (line) => logs.push(String(line));
  console.error = (line) => errors.push(String(line));
  try {
    const endpoint = handler(async () => ({ ok: true }), { route: '/functions/v1/demo' });
    const response = await endpoint(post({ secret: 'never-log-this' }, {
      authorization: token, 'x-request-id': 'req-123',
    }));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-request-id'), 'req-123');
    assert.equal(logs.length, 1);
    const entry = JSON.parse(logs[0]);
    assert.equal(entry.event, 'http_request');
    assert.equal(entry.level, 'info');
    assert.equal(entry.request_id, 'req-123');
    assert.equal(entry.route, '/functions/v1/demo');
    assert.equal(entry.method, 'POST');
    assert.equal(entry.status, 200);
    assert.equal(typeof entry.duration_ms, 'number');
    assert.ok(!logs[0].includes('never-log-this'));

    const failing = handler(async () => {
      throw new RequestError(503, 'Unavailable.', 'PT503');
    }, { route: '/functions/v1/demo' });
    const failed = await failing(post({}, { authorization: token, 'x-request-id': 'bad id with spaces' }));
    assert.equal(failed.status, 503);
    assert.match(failed.headers.get('x-request-id') ?? '', /^[0-9a-f-]{36}$/);
    assert.equal(errors.length, 1);
    const failedEntry = JSON.parse(errors[0]);
    assert.equal(failedEntry.level, 'error');
    assert.equal(failedEntry.status, 503);
    assert.equal(failedEntry.error_code, 'PT503');

    const observed = observe('import-recipe', async () => Response.json({ ok: true }));
    const observedResponse = await observed(new Request('https://test.invalid/functions/v1/import-recipe', {
      method: 'POST', headers: { 'x-request-id': 'req-import' },
    }));
    assert.equal(observedResponse.headers.get('x-request-id'), 'req-import');
    assert.equal(logs.length, 2);
    assert.equal(JSON.parse(logs[1]).route, 'import-recipe');
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
});

test('auth verification cache avoids repeated Auth round trips within its TTL and expires safely', async () => {
  let authCalls = 0;
  const fetcher = async (url) => {
    if (String(url).endsWith('/auth/v1/user')) {
      authCalls++;
      return Response.json({ id: actor });
    }
    return Response.json({});
  };
  let now = 1000;
  const db = supabaseRequest({
    url: 'https://supabase.test', publicKey: 'anon', serviceKey: 'service', fetcher,
    authCacheTtlMs: 30_000, authCacheMaxEntries: 8, now: () => now,
  });
  const authRequest = (bearer = token) => new Request('https://test.invalid', {
    headers: { authorization: bearer },
  });
  assert.equal((await db.authenticate(authRequest())).actor, actor);
  assert.equal((await db.authenticate(authRequest())).actor, actor);
  assert.equal(authCalls, 1);
  now += 30_001;
  await db.authenticate(authRequest());
  assert.equal(authCalls, 2);
  await db.authenticate(authRequest('Bearer other-token'));
  assert.equal(authCalls, 3);
});

test('auth cache bypass observes revocation immediately while cached entries stay bounded by TTL', async () => {
  let authCalls = 0;
  let revoked = false;
  const fetcher = async (url) => {
    if (String(url).endsWith('/auth/v1/user')) {
      authCalls++;
      if (revoked) return Response.json({ message: 'Unauthorized' }, { status: 401 });
      return Response.json({ id: actor });
    }
    return Response.json({});
  };
  const db = supabaseRequest({
    url: 'https://supabase.test', publicKey: 'anon', serviceKey: 'service', fetcher,
    authCacheTtlMs: 30_000,
  });
  const request = () => new Request('https://test.invalid', { headers: { authorization: token } });
  assert.equal((await db.authenticate(request())).actor, actor);
  assert.equal((await db.authenticate(request())).actor, actor);
  assert.equal(authCalls, 1);
  revoked = true;
  assert.equal((await db.authenticate(request())).actor, actor, 'hot cache stays within its TTL');
  await assert.rejects(
    () => db.authenticate(request(), { bypassCache: true }),
    (error) => error instanceof RequestError && error.status === 401,
    'privacy endpoints bypass the cache and see revocation immediately',
  );
  assert.equal(authCalls, 2);
});

test('Look idempotent header replay returns the stored answer before decoding the photo or reading the recipe', async () => {
  const stored = { verdict: 'ready', headline: 'Stored answer.', detail: 'Stored detail.' };
  let lookup;
  let recipeReads = 0;
  let assessments = 0;
  const db = {
    authenticate: async () => ({ actor, authorization: token }),
    consumeRateLimit: async () => ({ allowed: true, retryAfter: 0 }),
    rpc: async (name, args, credentials) => {
      lookup = { name, args, credentials };
      return { replay: true, response: stored };
    },
    request: async () => { recipeReads++; return []; },
  };
  const endpoint = lookHandler(db, async () => { assessments++; return { verdict: 'unclear' }; });
  const response = await endpoint(new Request('https://test.invalid/functions/v1/look', {
    method: 'POST',
    headers: { authorization: token, 'idempotency-key': mutation },
    body: 'unreadable-because-replay-skips-decoding',
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), stored);
  assert.equal(lookup.name, 'lookup_ai_idempotency');
  assert.equal(lookup.args.p_actor, actor);
  assert.equal(lookup.args.p_feature, 'look');
  assert.equal(lookup.args.p_mutation_id, mutation);
  assert.deepEqual(lookup.credentials, { service: true });
  assert.equal(recipeReads, 0);
  assert.equal(assessments, 0);
});

test('Look passes body mutation ids to the metered assessment and replays conflicting pending ids', async () => {
  let seen;
  let pending = false;
  const db = {
    authenticate: async () => ({ actor, authorization: token }),
    consumeRateLimit: async () => ({ allowed: true, retryAfter: 0 }),
    rpc: async (name) => {
      assert.equal(name, 'lookup_ai_idempotency');
      return pending ? { pending: true } : null;
    },
    request: async () => [{
      household_id: household,
      steps: [{ id: 'cook', text: 'Cook the soup.' }],
    }],
  };
  const endpoint = lookHandler(db, async (context) => {
    seen = context;
    return { verdict: 'not_yet' };
  });
  const response = await endpoint(post({
    versionId, stepId: 'cook', jpeg: Buffer.from(tinyJpeg).toString('base64'), consent: true,
    mutationId: mutation,
  }));
  assert.equal(response.status, 200);
  assert.equal(seen.idempotency.mutationId, mutation);
  assert.equal((await response.json()).verdict, 'not_yet');

  pending = true;
  const busy = await endpoint(post({
    versionId, stepId: 'cook', jpeg: Buffer.from(tinyJpeg).toString('base64'), consent: true,
    mutationId: mutation,
  }));
  assert.equal(busy.status, 429);
  assert.equal(busy.headers.get('retry-after'), '1');
});

test('trackAi uses idempotent begin/complete RPCs, replays stored responses and cleans up failures', async () => {
  const calls = [];
  const db = {
    rpc: async (name, args, credentials) => {
      calls.push([name, args, credentials]);
      if (name === 'begin_ai_request_idempotent') {
        return { replay: false, requestId: 'reservation-id' };
      }
      if (name === 'ai_request_limits') return { maxOutputTokens: 100, maxAttempts: 2 };
      if (name === 'complete_ai_request_idempotent') return null;
      return null;
    },
  };
  let generated = 0;
  const meter = trackAi(db, 'vision-test', 'look', async (context) => {
    generated++;
    assert.equal(context.limits.maxAttempts, 2);
    return { verdict: 'ready', usage: { prompt_tokens: 12, completion_tokens: 3 } };
  }, {
    idempotentResponse: (result) => ({ verdict: result.verdict, stored: true }),
  });
  await meter({ caller: { actor }, household, idempotency: { mutationId: mutation } });
  assert.equal(generated, 1);
  assert.equal(calls[0][0], 'begin_ai_request_idempotent');
  assert.deepEqual(calls[0][1], {
    p_actor: actor,
    p_household: household,
    p_operation: 'look',
    p_model_name: 'vision-test',
    p_dish: null,
    p_mutation_id: mutation,
  });
  assert.equal(calls[0][2].service, true);
  assert.equal(calls[2][0], 'complete_ai_request_idempotent');
  assert.deepEqual(calls[2][1], {
    p_request_id: 'reservation-id',
    p_result: 'answered',
    p_tokens_in: 12,
    p_tokens_out: 3,
    p_actor: actor,
    p_feature: 'look',
    p_mutation_id: mutation,
    p_response: { verdict: 'ready', stored: true },
  });

  const replayDb = {
    rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === 'begin_ai_request_idempotent') {
        return { replay: true, response: { verdict: 'ready', stored: true } };
      }
      return null;
    },
  };
  let replayGenerated = 0;
  const replayMeter = trackAi(replayDb, 'vision-test', 'look', async () => {
    replayGenerated++;
    return { verdict: 'unclear' };
  });
  const replay = await replayMeter({ caller: { actor }, household, idempotency: { mutationId: mutation } });
  assert.equal(replayGenerated, 0);
  assert.equal(isReplayResult(replay), true);
  assert.deepEqual(replay.response, { verdict: 'ready', stored: true });

  const failingDb = {
    rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === 'begin_ai_request_idempotent') return { replay: false, requestId: 'reservation-fail' };
      if (name === 'ai_request_limits') return { maxOutputTokens: 100, maxAttempts: 2 };
      return null;
    },
  };
  const failing = trackAi(failingDb, 'vision-test', 'look', async () => {
    throw new RequestError(502, 'Provider down.');
  });
  await assert.rejects(
    () => failing({ caller: { actor }, household, idempotency: { mutationId: mutation } }),
    (error) => error instanceof RequestError && error.status === 502,
  );
  const failureComplete = calls.at(-1);
  assert.equal(failureComplete[0], 'complete_ai_request_idempotent');
  assert.equal(failureComplete[1].p_result, 'failed');
  assert.equal(failureComplete[1].p_response, null);

  const pendingMeter = trackAi({
    rpc: async () => ({ pending: true }),
  }, 'vision-test', 'look', async () => { throw new Error('should not run'); });
  await assert.rejects(
    () => pendingMeter({ caller: { actor }, household, idempotency: { mutationId: mutation } }),
    (error) => error instanceof RequestError && error.status === 429 && error.code === 'PT429' && error.retryAfter === 1,
  );
});

test('proposal idempotency replays by header and by body before reading the proposal context', async () => {
  const stored = { id: 'proposal-stored', confidence: 'high' };
  const calls = [];
  const db = {
    authenticate: async () => ({ actor, authorization: token }),
    consumeRateLimit: async () => ({ allowed: true, retryAfter: 0 }),
    rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === 'lookup_ai_idempotency') return { replay: true, response: stored };
      throw new Error('context should not be read on replay');
    },
  };
  const endpoint = proposeHandler(db);
  const headerResponse = await endpoint(post({}, {
    authorization: token, 'idempotency-key': mutation,
  }));
  assert.equal(headerResponse.status, 200);
  assert.deepEqual(await headerResponse.json(), stored);
  assert.equal(calls[0][0], 'lookup_ai_idempotency');

  calls.length = 0;
  const bodyResponse = await endpoint(post({ cookId, feedback: 'Use less salt.', mutationId: mutation }));
  assert.equal(bodyResponse.status, 200);
  assert.deepEqual(await bodyResponse.json(), stored);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'lookup_ai_idempotency');
});

test('proposal mutation ids complete metering and store the created proposal response', async () => {
  const calls = [];
  const context = {
    householdId: household,
    dishId: 'dish-1',
    cookVersionId: 'version-1',
    allergies: [],
    version: {
      id: 'version-1', dishId: 'dish-1', number: 1, servings: 2, minutes: 10,
      ingredients: [{ id: 'salt', name: 'Salt', quantity: 2, unit: 'tsp', estimated: false }],
      steps: [{ id: 's1', text: 'Serve.' }],
      createdAt: '2026-12-26T12:00:00Z',
    },
  };
  const proposal = { id: 'proposal-1', confidence: 'high' };
  const db = {
    authenticate: async () => ({ actor, authorization: token }),
    consumeRateLimit: async () => ({ allowed: true, retryAfter: 0 }),
    rpc: async (name, args, credentials) => {
      calls.push([name, args, credentials]);
      if (name === 'lookup_ai_idempotency') return null;
      if (name === 'get_proposal_context') return context;
      if (name === 'begin_ai_request_idempotent') return { replay: false, requestId: 'reservation-proposal' };
      if (name === 'create_recipe_proposal') return proposal;
      if (name === 'complete_ai_request_idempotent') return null;
      throw new Error(`unexpected rpc ${name}`);
    },
  };
  const endpoint = proposeHandler(db, trackAi(db, 'local-rules', 'living_recipe'));
  const response = await endpoint(post({
    cookId, feedback: 'Use 1 tsp of salt.', mutationId: mutation,
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), proposal);
  const names = calls.map(([name]) => name);
  assert.deepEqual(names, [
    'lookup_ai_idempotency',
    'get_proposal_context',
    'begin_ai_request_idempotent',
    'create_recipe_proposal',
    'complete_ai_request_idempotent',
  ]);
  const complete = calls.at(-1);
  assert.equal(complete[1].p_request_id, 'reservation-proposal');
  assert.equal(complete[1].p_result, 'answered');
  assert.equal(complete[1].p_tokens_in, 0);
  assert.equal(complete[1].p_tokens_out, 0);
  assert.deepEqual(complete[1].p_response, proposal);
});

test('lookupIdempotency maps pending conflicts to a retryable 429', async () => {
  const db = { rpc: async () => ({ pending: true }) };
  await assert.rejects(
    () => lookupIdempotency(db, { actor, feature: 'look', mutationId: mutation }),
    (error) => error instanceof RequestError && error.status === 429
      && error.code === 'PT429' && error.retryAfter === 1,
  );
});

test('proposal creation failures finish metering as failed with no stored response and allow a retry', async () => {
  const calls = [];
  const context = {
    householdId: household,
    dishId: 'dish-1',
    cookVersionId: 'version-1',
    allergies: [],
    version: {
      id: 'version-1', dishId: 'dish-1', number: 1, servings: 2, minutes: 10,
      ingredients: [{ id: 'salt', name: 'Salt', quantity: 2, unit: 'tsp', estimated: false }],
      steps: [{ id: 'serve', text: 'Serve.' }],
      createdAt: '2026-12-26T12:00:00Z',
    },
  };
  let failCreate = true;
  let requestSequence = 0;
  const db = {
    authenticate: async () => ({ actor, authorization: token }),
    consumeRateLimit: async () => ({ allowed: true, retryAfter: 0 }),
    rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === 'lookup_ai_idempotency') return null;
      if (name === 'get_proposal_context') return context;
      if (name === 'begin_ai_request_idempotent') {
        return { replay: false, requestId: `proposal-reservation-${++requestSequence}` };
      }
      if (name === 'create_recipe_proposal') {
        if (failCreate) throw new RequestError(409, 'The recipe has changed. Refresh it and try again.');
        return { id: 'proposal-after-retry', confidence: 'high' };
      }
      if (name === 'complete_ai_request_idempotent') return null;
      throw new Error(`unexpected rpc ${name}`);
    },
  };
  const endpoint = proposeHandler(db, trackAi(db, 'local-rules', 'living_recipe'));
  const body = { cookId, feedback: 'Use 1 tsp of salt.', mutationId: mutation };
  const failed = await endpoint(post(body));
  assert.equal(failed.status, 409);
  const failedComplete = calls.filter(([name]) => name === 'complete_ai_request_idempotent');
  assert.equal(failedComplete.length, 1);
  assert.equal(failedComplete[0][1].p_result, 'failed');
  assert.equal(failedComplete[0][1].p_response, null);
  assert.equal(failedComplete[0][1].p_tokens_in, null);
  assert.equal(failedComplete[0][1].p_tokens_out, null);

  failCreate = false;
  const retried = await endpoint(post(body));
  assert.equal(retried.status, 200);
  assert.deepEqual(await retried.json(), { id: 'proposal-after-retry', confidence: 'high' });
  const completes = calls.filter(([name]) => name === 'complete_ai_request_idempotent');
  assert.equal(completes.length, 2);
  assert.equal(completes[1][1].p_result, 'answered');
  assert.deepEqual(completes[1][1].p_response, { id: 'proposal-after-retry', confidence: 'high' });
});

test('idempotent metering limit and completion failures stay fail-closed', async () => {
  const calls = [];
  const noLimits = trackAi({
    rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === 'begin_ai_request_idempotent') return { replay: false, requestId: 'limits-failure' };
      if (name === 'ai_request_limits') return null;
      if (name === 'complete_ai_request_idempotent') return null;
      return null;
    },
  }, 'vision-test', 'look', async () => {
    throw new Error('provider should not run without limits');
  });
  await assert.rejects(
    () => noLimits({ caller: { actor }, household, idempotency: { mutationId: mutation } }),
    (error) => error instanceof RequestError && error.status === 503,
  );
  const failedComplete = calls.find(([name]) => name === 'complete_ai_request_idempotent');
  assert.ok(failedComplete);
  assert.equal(failedComplete[1].p_result, 'failed');
  assert.equal(failedComplete[1].p_response, null);

  let generated = 0;
  const completeDown = trackAi({
    rpc: async (name) => {
      if (name === 'begin_ai_request_idempotent') return { replay: false, requestId: 'complete-down' };
      if (name === 'ai_request_limits') return { maxOutputTokens: 100, maxAttempts: 2 };
      if (name === 'complete_ai_request_idempotent') throw new Error('complete down');
      return null;
    },
  }, 'vision-test', 'look', async () => {
    generated++;
    return { verdict: 'ready', usage: { prompt_tokens: 1, completion_tokens: 1 } };
  });
  await assert.rejects(
    () => completeDown({ caller: { actor }, household, idempotency: { mutationId: mutation } }),
    /complete down/,
  );
  assert.equal(generated, 1, 'provider result is not retried after a completion failure');
});
