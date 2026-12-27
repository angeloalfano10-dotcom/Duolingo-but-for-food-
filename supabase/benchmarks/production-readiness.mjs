// Production-readiness microbenchmarks (no external services).
// Run from the repository root: node supabase/benchmarks/production-readiness.mjs
// Each section measures the legacy path (still available) against the optimized path on the same
// process so regressions and overhead are visible in CI logs.

import { performance } from 'node:perf_hooks';
import { handler, supabaseRequest } from '../functions/_shared/backend.mjs';
import { lookHandler } from '../functions/_shared/look-handler.mjs';
import { proposeHandler } from '../functions/_shared/propose-handler.mjs';
import { trackAi } from '../functions/_shared/meter.mjs';

const actor = '00000000-0000-0000-0000-000000000011';
const household = '00000000-0000-0000-0000-000000000101';
const versionId = '00000000-0000-0000-0000-000000000201';
const cookId = '00000000-0000-0000-0000-000000000301';
const mutation = '10000000-0000-4000-8000-000000000001';
const token = 'Bearer bench-token';
const tinyJpeg = Buffer.from(Uint8Array.of(
  255, 216, 255, 225, 0, 5, 71, 80, 83, 255, 218, 0, 2, 12, 255, 0, 255, 217, 99,
)).toString('base64');

function emit(section, before, after, notes) {
  console.log(JSON.stringify({ benchmark: section, before, after, notes }));
}

async function benchmarkAuthCache(iterations = 500) {
  async function run(counter, ttl) {
    const fetcher = async (url) => {
      if (String(url).endsWith('/auth/v1/user')) {
        counter.calls++;
        return Response.json({ id: actor });
      }
      return Response.json({});
    };
    const db = supabaseRequest({
      url: 'https://supabase.test',
      publicKey: 'anon',
      serviceKey: 'service',
      fetcher,
      authCacheTtlMs: ttl,
    });
    const request = new Request('https://test.invalid/auth', {
      headers: { authorization: token },
    });
    const started = performance.now();
    for (let i = 0; i < iterations; i++) {
      const result = await db.authenticate(request);
      if (result.actor !== actor) throw new Error('unexpected cached actor');
    }
    return performance.now() - started;
  }
  const beforeCounter = { calls: 0 };
  const afterCounter = { calls: 0 };
  const beforeMs = await run(beforeCounter, 0);
  const afterMs = await run(afterCounter, 30_000);
  emit('auth_cache', {
    requests: iterations,
    auth_round_trips: beforeCounter.calls,
    elapsed_ms: Number(beforeMs.toFixed(3)),
  }, {
    requests: iterations,
    auth_round_trips: afterCounter.calls,
    elapsed_ms: Number(afterMs.toFixed(3)),
  }, {
    improvement: `Auth round trips ${beforeCounter.calls} -> ${afterCounter.calls}; ` +
      `elapsed ${beforeMs.toFixed(2)}ms -> ${afterMs.toFixed(2)}ms (in-process fake fetch)`,
  });
}

function makeLookDb() {
  const idempotency = new Map();
  const counts = { reservations: 0, replays: 0, recipeLoads: 0 };
  let sequence = 0;
  return {
    counts,
    authenticate: async () => ({ actor, authorization: token }),
    consumeRateLimit: async () => ({ allowed: true, retryAfter: 0 }),
    request: async () => {
      counts.recipeLoads++;
      return [{ household_id: household, steps: [{ id: 'cook', text: 'Cook the soup.' }] }];
    },
    rpc: async (name, args) => {
      if (name === 'lookup_ai_idempotency') {
        const row = idempotency.get(args.p_mutation_id);
        if (row?.completed) {
          counts.replays++;
          return { replay: true, response: row.response };
        }
        return null;
      }
      if (name === 'begin_ai_request_idempotent') {
        const row = idempotency.get(args.p_mutation_id);
        if (row?.completed) return { replay: true, response: row.response };
        if (row) return { pending: true };
        const requestId = `request-${++sequence}`;
        counts.reservations++;
        idempotency.set(args.p_mutation_id, { requestId, completed: false, response: null });
        return { replay: false, requestId };
      }
      if (name === 'complete_ai_request_idempotent') {
        const row = idempotency.get(args.p_mutation_id);
        if (row) {
          row.completed = true;
          row.response = args.p_response;
        }
        return null;
      }
      if (name === 'reserve_ai_request') {
        counts.reservations++;
        return `request-${++sequence}`;
      }
      if (name === 'finish_ai_request') return null;
      if (name === 'ai_request_limits') return { maxOutputTokens: 100, maxAttempts: 2 };
      throw new Error(`unexpected look rpc: ${name}`);
    },
  };
}

async function benchmarkLookIdempotency(iterations = 25) {
  async function run(idempotent) {
    const db = makeLookDb();
    const counts = db.counts;
    counts.providerCalls = 0;
    const endpoint = lookHandler(db, trackAi(db, 'vision-test', 'look', async () => {
      counts.providerCalls++;
      return { verdict: 'ready', usage: { prompt_tokens: 10, completion_tokens: 2 } };
    }, { idempotentResponse: (result) => ({ verdict: result.verdict, stored: true }) }));
    const body = {
      versionId,
      stepId: 'cook',
      jpeg: tinyJpeg,
      consent: true,
      ...(idempotent ? { mutationId: mutation } : {}),
    };
    const started = performance.now();
    for (let i = 0; i < iterations; i++) {
      const response = await endpoint(new Request('https://test.invalid/functions/v1/look', {
        method: 'POST',
        headers: { authorization: token, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }));
      if (response.status !== 200) throw new Error(`look returned ${response.status}`);
      await response.json();
    }
    const elapsedMs = performance.now() - started;
    return { elapsedMs, ...counts };
  }
  const before = await run(false);
  const after = await run(true);
  emit('look_idempotency', {
    retries: iterations,
    reservations: before.reservations,
    provider_calls: before.providerCalls,
    recipe_loads: before.recipeLoads,
    elapsed_ms: Number(before.elapsedMs.toFixed(3)),
  }, {
    retries: iterations,
    reservations: after.reservations,
    provider_calls: after.providerCalls,
    recipe_loads: after.recipeLoads,
    replays: after.replays,
    elapsed_ms: Number(after.elapsedMs.toFixed(3)),
  }, {
    improvement: `Provider calls ${before.providerCalls} -> ${after.providerCalls}; ` +
      `reservations ${before.reservations} -> ${after.reservations}; ` +
      `recipe loads ${before.recipeLoads} -> ${after.recipeLoads}`,
  });
}

function makeProposeDb() {
  const idempotency = new Map();
  const counts = { reservations: 0, proposals: 0, contexts: 0, replays: 0 };
  let sequence = 0;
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
  return {
    counts,
    authenticate: async () => ({ actor, authorization: token }),
    consumeRateLimit: async () => ({ allowed: true, retryAfter: 0 }),
    rpc: async (name, args) => {
      if (name === 'lookup_ai_idempotency') {
        const row = idempotency.get(args.p_mutation_id);
        if (row?.completed) {
          counts.replays++;
          return { replay: true, response: row.response };
        }
        return null;
      }
      if (name === 'get_proposal_context') {
        counts.contexts++;
        return context;
      }
      if (name === 'begin_ai_request_idempotent') {
        const row = idempotency.get(args.p_mutation_id);
        if (row?.completed) return { replay: true, response: row.response };
        if (row) return { pending: true };
        const requestId = `request-${++sequence}`;
        counts.reservations++;
        idempotency.set(args.p_mutation_id, { requestId, completed: false, response: null });
        return { replay: false, requestId };
      }
      if (name === 'create_recipe_proposal') {
        counts.proposals++;
        return { id: `proposal-${counts.proposals}`, confidence: 'high' };
      }
      if (name === 'complete_ai_request_idempotent') {
        const row = idempotency.get(args.p_mutation_id);
        if (row) {
          row.completed = true;
          row.response = args.p_response;
        }
        return null;
      }
      if (name === 'reserve_ai_request') {
        counts.reservations++;
        return `request-${++sequence}`;
      }
      if (name === 'finish_ai_request') return null;
      throw new Error(`unexpected propose rpc: ${name}`);
    },
  };
}

async function benchmarkProposalIdempotency(iterations = 20) {
  async function run(idempotent) {
    const db = makeProposeDb();
    const endpoint = proposeHandler(db, trackAi(db, 'local-rules', 'living_recipe'));
    const body = {
      cookId,
      feedback: 'Use 1 tsp of salt.',
      ...(idempotent ? { mutationId: mutation } : {}),
    };
    const started = performance.now();
    for (let i = 0; i < iterations; i++) {
      const response = await endpoint(new Request('https://test.invalid/functions/v1/propose', {
        method: 'POST',
        headers: { authorization: token, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }));
      if (response.status !== 200) throw new Error(`propose returned ${response.status}`);
      await response.json();
    }
    const elapsedMs = performance.now() - started;
    return { elapsedMs, ...db.counts };
  }
  const before = await run(false);
  const after = await run(true);
  emit('proposal_idempotency', {
    retries: iterations,
    reservations: before.reservations,
    proposals_created: before.proposals,
    context_reads: before.contexts,
    elapsed_ms: Number(before.elapsedMs.toFixed(3)),
  }, {
    retries: iterations,
    reservations: after.reservations,
    proposals_created: after.proposals,
    context_reads: after.contexts,
    replays: after.replays,
    elapsed_ms: Number(after.elapsedMs.toFixed(3)),
  }, {
    improvement: `Pending proposals ${before.proposals} -> ${after.proposals}; ` +
      `reservations ${before.reservations} -> ${after.reservations}; ` +
      `context reads ${before.contexts} -> ${after.contexts}`,
  });
}

async function benchmarkObservability(iterations = 2000) {
  const originalLog = console.log;
  let logs = 0;
  const result = {};
  console.log = () => { logs++; };
  try {
    async function run(logging) {
      const endpoint = handler(async () => ({ ok: true }), { route: '/functions/v1/bench', logging });
      const started = performance.now();
      for (let i = 0; i < iterations; i++) {
        const response = await endpoint(new Request('https://test.invalid/functions/v1/bench', {
          method: 'POST',
          headers: { authorization: token, 'x-request-id': 'bench-request' },
        }));
        if (response.status !== 200) throw new Error(`bench handler returned ${response.status}`);
      }
      return performance.now() - started;
    }
    result.without = await run(false);
    const beforeLogs = logs;
    result.withLogs = await run(true);
    result.emitted = logs - beforeLogs;
  } finally {
    console.log = originalLog;
  }
  emit('observability_overhead', {
    requests: iterations,
    logging: false,
    elapsed_ms: Number(result.without.toFixed(3)),
    us_per_request: Number(((result.without / iterations) * 1000).toFixed(2)),
  }, {
    requests: iterations,
    logging: true,
    elapsed_ms: Number(result.withLogs.toFixed(3)),
    us_per_request: Number(((result.withLogs / iterations) * 1000).toFixed(2)),
    log_lines: result.emitted,
  }, {
    overhead_us_per_request: Number((((result.withLogs - result.without) / iterations) * 1000).toFixed(2)),
    note: 'console.log is stubbed during the measurement; JSON formatting, header copy and timing are included.',
  });
}

await benchmarkAuthCache();
await benchmarkLookIdempotency();
await benchmarkProposalIdempotency();
await benchmarkObservability();
