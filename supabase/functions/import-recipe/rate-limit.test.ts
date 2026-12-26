import { type RpcAdmin } from './metering.ts';
import { limitImportRequest } from './rate-limit.ts';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEquals(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message}: ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}`);
  }
}

function fakeAdmin(result: { data: unknown; error: { code?: string; message?: string } | null }) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const admin: RpcAdmin = {
    rpc(name, args) {
      calls.push({ name, args });
      return Promise.resolve(result);
    },
  };
  return { admin, calls };
}

Deno.test('rate limiter allows requests under the limit and reports the window used', async () => {
  const { admin, calls } = fakeAdmin({ data: { allowed: true, retryAfter: 0 }, error: null });
  const result = await limitImportRequest(admin, 'edge:import:user-1', 20, 60);
  assertEquals(result, { allowed: true, retryAfter: 0 }, 'allowed result');
  assertEquals(calls[0], {
    name: 'consume_rate_limit',
    args: { rate_bucket: 'edge:import:user-1', max_requests: 20, window_seconds: 60 },
  }, 'rate limit RPC arguments');
});

Deno.test('rate limiter returns the retry delay when exhausted', async () => {
  const { admin } = fakeAdmin({ data: { allowed: false, retryAfter: 42.2 }, error: null });
  const result = await limitImportRequest(admin, 'edge:import-url:user-1', 10, 60);
  assertEquals(result, { allowed: false, retryAfter: 43 }, 'exhausted result');
});

Deno.test('rate limiter fails open when the limiter RPC is missing or fails', async () => {
  const missing = fakeAdmin({
    data: null,
    error: { code: 'PGRST202', message: 'Could not find the function public.consume_rate_limit' },
  });
  assert(
    (await limitImportRequest(missing.admin, 'edge:import:user-1', 20, 60)).allowed,
    'missing RPC should not block imports',
  );
  const malformed = fakeAdmin({ data: { allowed: false, retryAfter: 'soon' }, error: null });
  const result = await limitImportRequest(malformed.admin, 'edge:import:user-1', 20, 60);
  assertEquals(result, { allowed: false, retryAfter: 60 }, 'invalid retry falls back to window');
});
