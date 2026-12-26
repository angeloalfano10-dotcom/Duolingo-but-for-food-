import {
  type RpcAdmin,
  type RpcError,
  finishImportRequest,
  getImportRequestLimits,
  isMissingRpc,
  meterFailure,
  reserveImportRequest,
} from './metering.ts';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEquals(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message}: ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}`);
  }
}

function fakeAdmin(result: { data: unknown; error: RpcError | null }) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const admin: RpcAdmin = {
    rpc(name, args) {
      calls.push({ name, args });
      return Promise.resolve(result);
    },
  };
  return { admin, calls };
}

Deno.test('missing reserve RPC fails closed unless unmetered import is explicitly opted into', async () => {
  const missing = {
    data: null,
    error: {
      code: 'PGRST202',
      message: 'Could not find the function public.reserve_ai_request in the schema cache',
    },
  };
  const closed = fakeAdmin(missing);
  const result = await reserveImportRequest(closed.admin, 'actor', 'household', 'gpt-4o-mini');
  assert(result.requestId === null, 'no reservation id expected');
  assertEquals(result.error?.code, 'PT503', 'missing RPC should fail closed');
  assertEquals(closed.calls[0]?.name, 'reserve_ai_request', 'reserve RPC called');
  assertEquals(closed.calls[0]?.args.operation, 'import', 'import feature used');

  const optional = fakeAdmin(missing);
  const unmetered = await reserveImportRequest(optional.admin, 'actor', 'household', 'gpt-4o-mini', {
    allowUnmetered: true,
  });
  assert(unmetered.error === null && unmetered.requestId === null, 'opt-in skips missing RPC');
});

Deno.test('unrelated database errors are not mistaken for a missing metering RPC', async () => {
  const unrelated = {
    data: null,
    error: { code: '42P01', message: 'relation "plan_limits" does not exist' },
  };
  const { admin } = fakeAdmin(unrelated);
  const result = await reserveImportRequest(admin, 'actor', 'household', 'gpt-4o-mini', {
    allowUnmetered: true,
  });
  assertEquals(result.error?.code, '42P01', 'unrelated error must propagate even with opt-in');
  assert(
    !isMissingRpc(unrelated.error, 'reserve_ai_request'),
    'generic does not exist must not count as missing reserve function',
  );
});

Deno.test('a reserve call without a reservation id fails closed', async () => {
  const { admin } = fakeAdmin({ data: null, error: null });
  const result = await reserveImportRequest(admin, 'actor', 'household', 'gpt-4o-mini');
  assert(result.requestId === null, 'no id');
  assertEquals(result.error?.code, 'meter_failed', 'missing reservation id is a metering failure');
});

Deno.test('reserve and finish pass the expected C10 arguments and token usage', async () => {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const admin: RpcAdmin = {
    rpc(name, args) {
      calls.push({ name, args });
      if (name === 'reserve_ai_request') return Promise.resolve({ data: 'request-1', error: null });
      return Promise.resolve({ data: null, error: null });
    },
  };
  const reservation = await reserveImportRequest(admin, 'actor-1', 'household-1', 'vision-model');
  assertEquals(reservation, { requestId: 'request-1', error: null }, 'reservation');
  const finishError = await finishImportRequest(admin, reservation.requestId, 'answered', {
    promptTokens: 1200,
    completionTokens: 80,
  });
  assert(finishError === null, 'finish succeeds');
  assertEquals(calls[0]?.args, {
    actor: 'actor-1',
    household: 'household-1',
    operation: 'import',
    model_name: 'vision-model',
  }, 'reserve args');
  assertEquals(calls[1]?.args, {
    request_id: 'request-1',
    result: 'answered',
    tokens_in: 1200,
    tokens_out: 80,
  }, 'finish args');
});

Deno.test('failed transcription finish still records provider usage', async () => {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const admin: RpcAdmin = {
    rpc(name, args) {
      calls.push({ name, args });
      return Promise.resolve({ data: null, error: null });
    },
  };
  const finishError = await finishImportRequest(admin, 'request-2', 'failed', {
    promptTokens: 900,
    completionTokens: 0,
  });
  assert(finishError === null, 'failed finish succeeds');
  assertEquals(calls[0]?.args, {
    request_id: 'request-2',
    result: 'failed',
    tokens_in: 900,
    tokens_out: 0,
  }, 'failed finish args');
});

Deno.test('finish retries a transient metering failure with the same request id', async () => {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  let attempt = 0;
  const admin: RpcAdmin = {
    rpc(name, args) {
      calls.push({ name, args });
      attempt++;
      if (attempt === 1) {
        return Promise.resolve({
          data: null,
          error: { code: 'PGRST000', message: 'temporary network error' },
        });
      }
      return Promise.resolve({ data: null, error: null });
    },
  };
  const finishError = await finishImportRequest(admin, 'request-retry', 'answered', {
    promptTokens: 10,
    completionTokens: 3,
  }, { retryDelayMs: 0 });
  assert(finishError === null, 'finish succeeds after retry');
  assertEquals(calls.length, 2, 'finish is retried once');
  assertEquals(calls[0], calls[1], 'retry reuses the same idempotent arguments');

  const down: RpcAdmin = {
    rpc: () => Promise.resolve({ data: null, error: { code: 'PGRST000', message: 'down' } }),
  };
  const failed = await finishImportRequest(down, 'request-down', 'failed', undefined, {
    attempts: 2,
    retryDelayMs: 0,
  });
  assertEquals(failed?.code, 'PGRST000', 'persistent finish failure returns the last error');

  const thrown: RpcAdmin = {
    rpc: () => Promise.reject(new Error('socket closed')),
  };
  const caught = await finishImportRequest(thrown, 'request-thrown', 'answered', undefined, {
    attempts: 1,
    retryDelayMs: 0,
  });
  assertEquals(caught, { code: 'finish_failed', message: 'socket closed' }, 'thrown failure is returned');
});

Deno.test('provider request limits are read from the reservation and fail closed when missing', async () => {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const admin: RpcAdmin = {
    rpc(name, args) {
      calls.push({ name, args });
      return Promise.resolve({
        data: { maxInputTokens: 8192, maxOutputTokens: 16384, maxAttempts: 2 },
        error: null,
      });
    },
  };
  const result = await getImportRequestLimits(admin, 'request-3');
  assertEquals(result, {
    limits: { maxInputTokens: 8192, maxOutputTokens: 16384, maxAttempts: 2 },
    error: null,
  }, 'limits returned');
  assertEquals(calls[0], {
    name: 'ai_request_limits',
    args: { p_request_id: 'request-3' },
  }, 'limits args');

  const unmetered = await getImportRequestLimits(admin, null);
  assertEquals(unmetered, { limits: null, error: null }, 'unmetered import skips limits');

  const invalid: RpcAdmin = {
    rpc: () => Promise.resolve({ data: { maxOutputTokens: 0, maxAttempts: 1 }, error: null }),
  };
  assertEquals(
    (await getImportRequestLimits(invalid, 'request-4')).error?.code,
    'meter_failed',
    'invalid limits fail closed',
  );

  const missing: RpcAdmin = {
    rpc: () => Promise.resolve({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function public.ai_request_limits' },
    }),
  };
  assertEquals(
    (await getImportRequestLimits(missing, 'request-5')).error?.code,
    'PT503',
    'missing limits RPC fails closed',
  );
});

Deno.test('metering errors map to fail-closed HTTP responses', () => {
  assertEquals(meterFailure({ code: 'PT402', message: 'Import allowance reached.' }), {
    status: 429,
    body: { error: 'limit_reached', message: 'Import allowance reached.' },
  }, 'allowance limit');
  assertEquals(meterFailure({ code: 'PT503', message: 'AI requests are disabled.' }), {
    status: 503,
    body: { error: 'ai_unavailable', message: 'AI requests are disabled.' },
  }, 'off switch');
  assertEquals(meterFailure({ code: '42501', message: 'Household unavailable.' }).status, 403, 'membership');
  assertEquals(meterFailure({ code: 'XX000', message: 'boom' }).status, 500, 'unknown error fails closed');
});
