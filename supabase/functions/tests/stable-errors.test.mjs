import assert from 'node:assert/strict';
import test from 'node:test';
import { handler, RequestError, stableErrorCode } from '../_shared/backend.mjs';
import { lookHandler } from '../_shared/look-handler.mjs';
import { photoUploadHandler } from '../_shared/privacy.mjs';

const household = '11111111-1111-4111-8111-111111111111';
const uploadId = '22222222-2222-4222-8222-222222222222';

function post(body) {
  return new Request('https://test.invalid/functions/v1/demo', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer token' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

test('Edge handlers return stable machine codes alongside the public message', async () => {
  const cases = [
    [new RequestError(429, 'Photo check allowance reached.', 'PT402'), 429, 'limit_reached'],
    [new RequestError(503, 'AI requests are disabled.', 'PT503'), 503, 'ai_unavailable'],
    [new RequestError(429, 'Too many requests.', 'PT429', 7), 429, 'rate_limited'],
    [new RequestError(403, 'Household unavailable.', '42501'), 403, 'forbidden'],
    [new RequestError(409, 'The recipe changed.', '40001'), 409, 'conflict'],
    [new RequestError(400, 'Send a JSON object.'), 400, 'bad_request'],
    [new RequestError(404, 'This recipe step is unavailable.'), 404, 'not_found'],
    [new RequestError(503, 'Metering is unavailable.'), 503, 'unavailable'],
    [new RequestError(502, 'Photo checks are temporarily unavailable.', 'provider_failed'), 502, 'provider_failed'],
  ];
  for (const [error, status, code] of cases) {
    const endpoint = handler(async () => { throw error; }, { logging: false });
    const response = await endpoint(post({}));
    assert.equal(response.status, status);
    const body = await response.json();
    assert.equal(body.error, code);
    assert.equal(body.message, error.message);
    if (error.retryAfter) assert.equal(response.headers.get('retry-after'), String(error.retryAfter));
  }

  const internal = handler(async () => { throw new Error('secret stack detail'); }, { logging: false });
  const failed = await internal(post({}));
  assert.equal(failed.status, 500);
  assert.deepEqual(await failed.json(), { error: 'server_error', message: 'Something went wrong.' });
  assert.equal(stableErrorCode(new RequestError(503, 'Unavailable.'), 503), 'unavailable');
});

test('Look reports consent and provider availability with stable codes', async () => {
  const db = {
    authenticate: async () => ({ actor: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }),
    consumeRateLimit: async () => ({ allowed: true, retryAfter: 0 }),
    request: async () => { throw new Error('must not query versions before consent'); },
    rpc: async () => { throw new Error('must not meter before consent'); },
  };
  const endpoint = lookHandler(db, async () => ({ verdict: 'unclear' }));
  const response = await endpoint(post({
    versionId: '33333333-3333-4333-8333-333333333333',
    stepId: 'step-1',
    jpeg: 'aGVsbG8=',
    consent: false,
  }));
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(body.error, 'consent_required');
  assert.equal(body.message, 'Allow photo processing first.');
});

test('Photo upload rejects unreadable images with a stable code before storage work', async () => {
  const calls = [];
  const db = {
    authenticate: async () => ({ actor: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }),
    consumeRateLimit: async () => ({ allowed: true, retryAfter: 0 }),
    request: async (...args) => { calls.push(args); return {}; },
    rpc: async (...args) => { calls.push(args); return 'unused'; },
  };
  const upload = photoUploadHandler(db);
  const response = await upload(post({ householdId: household, uploadId, jpeg: 'bm90IGEganBlZw==' }));
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(body.error, 'photo_unreadable');
  assert.equal(body.message, 'This JPEG could not be read.');
  assert.equal(calls.length, 0);
});
