import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { enforceRateLimit, RequestError } from '../_shared/backend.mjs';
import { lookHandler } from '../_shared/look-handler.mjs';
import { proposeHandler } from '../_shared/propose-handler.mjs';

const actor = '00000000-0000-0000-0000-000000000011';
const token = 'Bearer user-token';
const post = (body, headers = { authorization: token }) => new Request('https://test.invalid', {
  method: 'POST', headers, body: JSON.stringify(body),
});

test('enforceRateLimit rejects exhausted buckets with PT429 and retry delay', async () => {
  const db = {
    consumeRateLimit: async (bucket, maxRequests, windowSeconds) => {
      assert.equal(bucket, 'test:bucket');
      assert.equal(maxRequests, 4);
      assert.equal(windowSeconds, 10);
      return { allowed: false, retryAfter: 7 };
    },
  };
  await assert.rejects(
    () => enforceRateLimit(db, 'test:bucket', 4, 10, 'Slow down.'),
    (error) => error instanceof RequestError && error.status === 429
      && error.code === 'PT429' && error.retryAfter === 7 && error.message === 'Slow down.',
  );
  await enforceRateLimit({}, 'test:bucket', 4, 10);
  await enforceRateLimit({ consumeRateLimit: async () => ({ allowed: true, retryAfter: 0 }) },
    'test:bucket', 4, 10);
});

test('look handler consumes its AI burst bucket before reading or decoding the photo', async () => {
  let work = 0;
  const endpoint = lookHandler({
    authenticate: async () => ({ actor, authorization: token }),
    async consumeRateLimit(bucket, maxRequests, windowSeconds) {
      assert.equal(bucket, 'ai-burst:look:' + actor);
      assert.equal(maxRequests, 4);
      assert.equal(windowSeconds, 10);
      return { allowed: false, retryAfter: 6 };
    },
    async request() { work++; return []; },
  }, async () => { work++; return { verdict: 'ready' }; });
  const response = await endpoint(post({
    versionId: actor, stepId: 'sear', jpeg: 'not base64!', consent: true,
  }));
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '6');
  assert.equal(work, 0);
});

test('propose handler consumes its AI burst bucket before reading input', async () => {
  let work = 0;
  const endpoint = proposeHandler({
    authenticate: async () => ({ actor, authorization: token }),
    async consumeRateLimit(bucket, maxRequests, windowSeconds) {
      assert.equal(bucket, 'ai-burst:living_recipe:' + actor);
      assert.equal(maxRequests, 20);
      assert.equal(windowSeconds, 10);
      return { allowed: false, retryAfter: 5 };
    },
    async request() { work++; return []; },
    async rpc() { work++; return null; },
  });
  const response = await endpoint(post({ cookId: actor, feedback: 'Use less salt.' }));
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '5');
  assert.equal(work, 0);
});

test('every exposed Edge function and client-facing RPC has a rate-limit path', () => {
  const functionsRoot = new URL('../', import.meta.url);
  const edgeDirs = [
    'account-delete', 'account-export', 'import-recipe', 'look',
    'photo-upload', 'propose', 'revenuecat-webhook',
  ];
  const discovered = readdirSync(functionsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !['_shared', 'tests'].includes(entry.name))
    .map((entry) => entry.name)
    .sort();
  assert.deepEqual(discovered, [...edgeDirs].sort(), 'every Edge Function directory is covered');
  const edge = Object.fromEntries(edgeDirs.map((name) => [
    name, readFileSync(new URL(name + '/index.ts', functionsRoot), 'utf8'),
  ]));
  const shared = (name) => readFileSync(new URL('_shared/' + name, functionsRoot), 'utf8');

  assert.match(edge['import-recipe'], /limitImportRequest/);
  assert.match(edge['import-recipe'], /edge:import:/);
  assert.match(edge['import-recipe'], /edge:import-url:/);
  assert.match(edge['import-recipe'], /edge:import-photo:/);
  assert.match(edge['import-recipe'], /ai-burst:import:/);
  assert.match(edge['look'], /lookHandler/);
  assert.match(shared('look-handler.mjs'), /ai-burst:look:/);
  assert.match(edge['propose'], /proposeHandler/);
  assert.match(shared('propose-handler.mjs'), /ai-burst:living_recipe:/);
  assert.match(edge['photo-upload'], /photoUploadHandler/);
  assert.match(shared('privacy.mjs'), /photo-upload:/);
  assert.match(shared('privacy.mjs'), /enforceRateLimit/);
  assert.match(edge['revenuecat-webhook'], /revenueCatHandler/);
  assert.match(shared('revenuecat.mjs'), /webhook:revenuecat/);

  const migrations = readdirSync(new URL('../migrations/', functionsRoot))
    .filter((file) => file.endsWith('.sql'))
    .map((file) => readFileSync(new URL('../migrations/' + file, functionsRoot), 'utf8'))
    .join('\n');
  for (const marker of [
    'account-delete:', 'account-export:', 'search-recipes:', 'tonight:', 'photo-upload:',
  ]) {
    assert.ok(migrations.includes(marker), `DB-backed rate limit marker present: ${marker}`);
  }
});
