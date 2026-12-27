import assert from 'node:assert/strict';
import test from 'node:test';
import { RequestError, supabaseRequest } from '../_shared/backend.mjs';
import { decodeBase64, encodeBase64 } from '../_shared/base64.mjs';
import { accountDeleteHandler, accountExportHandler, photoUploadHandler } from '../_shared/privacy.mjs';
import { jpegDimensions, stripJpegMetadata } from '../_shared/jpeg.mjs';

const actor = '00000000-0000-0000-0000-000000000061';
const household = '00000000-0000-0000-0000-000000000062';
const token = 'Bearer user-token';
const auth = async () => ({ actor, authorization: token });
const post = (body, headers = { authorization: token }) => new Request('https://test.invalid', {
  method: 'POST', headers, body: JSON.stringify(body),
});

function segment(marker, payload) {
  const length = payload.length + 2;
  return [0xff, marker, length >> 8, length & 0xff, ...payload];
}

function sof(width, height) {
  return segment(0xc0, [
    0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x01, 0x01, 0x11, 0x00,
  ]);
}

function jpegWithMetadata() {
  const bytes = [
    0xff, 0xd8,
    ...segment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01]),
    ...segment(0xe1, [...Buffer.from('Exif\0\0'), ...Buffer.from('GPSLatitude 51.5074N')]),
    ...segment(0xe1, [...Buffer.from('http://ns.adobe.com/xap/1.0/\0'), ...Buffer.from('<x:xmpmeta>GPS</x:xmpmeta>')]),
    ...segment(0xfe, [...Buffer.from('Taken near home')]),
    ...segment(0xdb, [0x00, 0x01, 0x02, 0x03]),
    ...sof(100, 100),
    ...segment(0xda, [0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]),
    0x12, 0x34, 0xff, 0x00, 0x56,
    0xff, 0xd9,
    ...Buffer.from('Exif trailing GPS 51.5074N'),
  ];
  return Uint8Array.from(bytes);
}

test('JPEG cleaning removes EXIF/GPS, XMP, comments and trailing bytes while keeping scan data', () => {
  const original = jpegWithMetadata();
  const cleaned = stripJpegMetadata(original);
  const text = Buffer.from(cleaned).toString('latin1');
  assert.equal(text.includes('GPS'), false);
  assert.equal(text.includes('Exif'), false);
  assert.equal(text.includes('xmpmeta'), false);
  assert.equal(text.includes('Taken near home'), false);
  assert.equal(text.endsWith('Exif trailing GPS 51.5074N'), false);
  const expected = Uint8Array.from([
    0xff, 0xd8,
    ...segment(0xdb, [0x00, 0x01, 0x02, 0x03]),
    ...sof(100, 100),
    ...segment(0xda, [0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]),
    0x12, 0x34, 0xff, 0x00, 0x56,
    0xff, 0xd9,
  ]);
  assert.deepEqual(cleaned, expected);
  assert.deepEqual(jpegDimensions(cleaned), { width: 100, height: 100 });
});

test('JPEG cleaning rejects non-JPEG and truncated files', () => {
  assert.throws(() => stripJpegMetadata(Uint8Array.of()));
  assert.throws(() => stripJpegMetadata(Uint8Array.of(0x89, 0x50, 0x4e, 0x47)));
  assert.throws(() => stripJpegMetadata(Uint8Array.of(0xff, 0xd8, 0xff, 0xe1, 0x00, 0x20)));
});

test('supabaseRequest handles empty success bodies, PT status codes, duplicates and auth failures', async () => {
  const fetcher = async (url) => {
    if (url.endsWith('/empty')) return new Response(null, { status: 200 });
    if (url.endsWith('/no-content')) return new Response(null, { status: 204 });
    if (url.endsWith('/pt')) return Response.json({ code: 'PT409', message: 'Wait' }, { status: 400 });
    if (url.endsWith('/rate')) {
      return Response.json({ code: 'PT429', message: 'Too many requests.', hint: '17' }, { status: 429 });
    }
    if (url.endsWith('/conflict')) return Response.json({ code: '40001', message: 'stale' }, { status: 400 });
    if (url.endsWith('/duplicate')) {
      return Response.json({ statusCode: '409', error: 'Duplicate', message: 'The resource already exists' }, { status: 400 });
    }
    if (url.endsWith('/auth/v1/user')) return Response.json({ message: 'Unauthorized' }, { status: 401 });
    return Response.json({ ok: true });
  };
  const db = supabaseRequest({
    url: 'https://supabase.test', publicKey: 'anon', serviceKey: 'service', fetcher,
  });
  assert.equal(await db.request('/empty'), null);
  assert.equal(await db.request('/no-content'), null);
  await assert.rejects(db.request('/pt'), (error) =>
    error instanceof RequestError && error.status === 409 && error.code === 'PT409');
  await assert.rejects(db.request('/rate'), (error) =>
    error instanceof RequestError && error.status === 429 && error.retryAfter === 17);
  await assert.rejects(db.request('/conflict'), (error) =>
    error instanceof RequestError && error.status === 409 && error.code === '40001'
      && /recipe has changed/.test(error.message));
  await assert.rejects(db.request('/duplicate'), (error) =>
    error instanceof RequestError && error.status === 409);
  await assert.rejects(db.authenticate(post({})), (error) =>
    error instanceof RequestError && error.status === 401 && error.message === 'Sign in first.');
  await assert.rejects(db.authenticate(new Request('https://test.invalid', {
    headers: { authorization: 'Bearer expired' },
  })), (error) => error instanceof RequestError && error.status === 401 && error.message === 'Sign in first.');
});

test('photo upload validates input and rejects malformed or oversized JPEGs', async () => {
  let calls = 0;
  const endpoint = photoUploadHandler({
    authenticate: auth,
    rpc: async () => { calls++; return 'key'; },
    request: async () => { calls++; },
  });
  const send = (body) => endpoint(post(body));

  assert.equal((await send({ householdId: household, uploadId: actor })).status, 400);
  assert.equal((await send({ householdId: 'bad', uploadId: actor, jpeg: 'AA==' })).status, 400);
  assert.equal((await send({
    householdId: household, uploadId: actor, jpeg: Buffer.from('not a jpeg').toString('base64'),
  })).status, 400);
  assert.equal((await send({
    householdId: household, uploadId: actor, jpeg: Buffer.from([0xff, 0xd8, 0xff]).toString('base64'),
  })).status, 400);
  assert.equal((await send({
    householdId: household, uploadId: actor,
    jpeg: Buffer.from(Uint8Array.from([
      0xff, 0xd8,
      ...segment(0xda, [0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]),
      0x12, 0x34,
      0xff, 0xd9,
    ])).toString('base64'),
  })).status, 400);

  const oversizedHeader = [
    0xff, 0xd8, ...sof(100, 100), ...segment(0xda, [0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]),
  ];
  const oversized = new Uint8Array(10_500_000);
  oversized.set(oversizedHeader, 0);
  const end = oversized.length - 2;
  const sosEnd = oversizedHeader.length;
  oversized.fill(0x00, sosEnd, end);
  oversized.set([0xff, 0xd9], end);
  assert.equal((await send({
    householdId: household, uploadId: actor, jpeg: Buffer.from(oversized).toString('base64'),
  })).status, 413);

  const huge = Uint8Array.from([
    0xff, 0xd8, ...sof(60000, 60000), ...segment(0xda, [0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]),
    0x12, 0x34, 0xff, 0xd9,
  ]);
  assert.equal((await send({
    householdId: household, uploadId: actor, jpeg: Buffer.from(huge).toString('base64'),
  })).status, 413);
  assert.equal(jpegDimensions(huge).width * jpegDimensions(huge).height > 80_000_000, true);
  assert.equal(calls, 0);
});

test('photo upload strips metadata, treats a duplicate storage save as an idempotent retry, and maps RPC failures', async () => {
  let uploads = 0;
  let finishes = 0;
  let rejected = false;
  const endpoint = photoUploadHandler({
    authenticate: auth,
    rpc: async (name, arguments_, options) => {
      assert.equal(options.service, true);
      if (name === 'begin_private_photo') {
        assert.equal(arguments_.actor, actor);
        assert.equal(arguments_.household, household);
        if (rejected) {
          rejected = false;
          const error = new RequestError(400, 'duplicate', '23505');
          throw error;
        }
        return household + '/' + actor + '.jpg';
      }
      assert.equal(name, 'finish_private_photo');
      finishes++;
      return true;
    },
    async request(path, options) {
      uploads++;
      assert.equal(path, '/storage/v1/object/household-photos/' + household + '/' + actor + '.jpg');
      assert.equal(options.contentType, 'image/jpeg');
      assert.deepEqual(options.body, stripJpegMetadata(jpegWithMetadata()));
      assert.equal(Buffer.from(options.body).toString('latin1').includes('GPS'), false);
      if (uploads === 2) throw new RequestError(409, 'The resource already exists');
    },
  });
  const body = {
    householdId: household, uploadId: actor, jpeg: Buffer.from(jpegWithMetadata()).toString('base64'),
  };
  let response = await endpoint(post(body));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { objectKey: household + '/' + actor + '.jpg' });
  response = await endpoint(post(body));
  assert.equal(response.status, 200);
  assert.equal(finishes, 2);

  rejected = true;
  response = await endpoint(post(body));
  assert.equal(response.status, 409);
  const conflictBody = await response.json();
  assert.equal(conflictBody.error, 'conflict');
  assert.match(conflictBody.message, /already in use/);

  const forbidden = photoUploadHandler({
    authenticate: auth,
    rpc: async () => { throw new RequestError(400, 'no member', '42501'); },
    request: async () => { throw new Error('should not upload'); },
  });
  response = await forbidden(post(body));
  assert.equal(response.status, 403);
});

test('photo upload discards the object when account deletion starts while uploading', async () => {
  const uploads = [];
  let deleted = null;
  const key = household + '/' + actor + '.jpg';
  const endpoint = photoUploadHandler({
    authenticate: auth,
    async rpc(name) {
      if (name === 'begin_private_photo') return key;
      if (name === 'finish_private_photo') return false;
      throw new Error('unexpected RPC ' + name);
    },
    async request(path, options) {
      assert.equal(options.service, true);
      if (options.method === 'POST') {
        uploads.push(path);
        return;
      }
      assert.equal(options.method, 'DELETE');
      deleted = path;
    },
  });
  const response = await endpoint(post({
    householdId: household, uploadId: actor, jpeg: Buffer.from(jpegWithMetadata()).toString('base64'),
  }));
  assert.equal(response.status, 409);
  const changing = await response.json();
  assert.equal(changing.error, 'conflict');
  assert.match(changing.message, /account is being changed/);
  assert.deepEqual(uploads, ['/storage/v1/object/household-photos/' + key]);
  assert.equal(deleted, '/storage/v1/object/household-photos/' + key);
});

test('account deletion continues through several photo batches and tolerates missing storage objects', async () => {
  const calls = [];
  let photosLeft = [['a.jpg'], ['b.jpg', 'c.jpg'], ['d.jpg'], []];
  const endpoint = accountDeleteHandler({
    authenticate: auth,
    async rpc(name) {
      calls.push(name);
      if (name === 'account_deletion_photos') return photosLeft.shift().map((object_key) => ({ object_key }));
      if (name === 'remove_account_data') return true;
      return null;
    },
    async request(path, options) {
      calls.push(path);
      assert.equal(options.method, 'DELETE');
      if (path.startsWith('/storage/')) {
        assert.ok(options.body.prefixes.length > 0);
        if (calls.filter((entry) => entry.startsWith('/storage/')).length === 2) {
          throw new RequestError(404, 'not found');
        }
      }
    },
  });
  const response = await endpoint(post({ confirm: true }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'deleted' });
  assert.equal(calls.filter((entry) => entry.startsWith('/storage/')).length, 3);
  assert.equal(calls.at(-1), '/auth/v1/admin/users/' + actor);
});

test('account deletion stops after the batch cap and returns processing when objects remain', async () => {
  let deletes = 0;
  let authDeletes = 0;
  const endpoint = accountDeleteHandler({
    authenticate: auth,
    async rpc(name) {
      if (name === 'account_deletion_photos') return [{ object_key: 'remaining.jpg' }];
      if (name === 'remove_account_data') return false;
      return null;
    },
    async request(path) {
      if (path.startsWith('/storage/')) deletes++;
      if (path.startsWith('/auth/')) authDeletes++;
    },
  });
  const response = await endpoint(post({ confirm: true }));
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { status: 'processing' });
  assert.equal(deletes, 10);
  assert.equal(authDeletes, 0);
});

test('account deletion reports upload contention, keeps Auth on partial failures, and ignores a missing Auth user', async () => {
  let authDeletes = 0;
  const busy = accountDeleteHandler({
    authenticate: auth,
    async rpc(name) {
      if (name === 'prepare_account_deletion') {
        throw Object.assign(new RequestError(409, 'busy'), { code: 'PT409' });
      }
      throw new Error('should not continue after prepare');
    },
    request: async () => {},
  });
  let response = await busy(post({ confirm: true }));
  assert.equal(response.status, 409);
  const busyBody = await response.json();
  assert.equal(busyBody.error, 'conflict');
  assert.match(busyBody.message, /photo upload/);

  const storageFailure = accountDeleteHandler({
    authenticate: auth,
    async rpc(name) {
      if (name === 'account_deletion_photos') return [{ object_key: 'x.jpg' }];
      return true;
    },
    request: async (path) => {
      if (path.startsWith('/storage/')) throw new RequestError(503, 'storage down');
      authDeletes++;
    },
  });
  response = await storageFailure(post({ confirm: true }));
  assert.equal(response.status, 503);
  assert.equal(authDeletes, 0);

  const missingAuth = accountDeleteHandler({
    authenticate: auth,
    async rpc(name) {
      if (name === 'account_deletion_photos') return [];
      return true;
    },
    request: async () => { authDeletes++; throw new RequestError(404, 'gone'); },
  });
  response = await missingAuth(post({ confirm: true }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'deleted' });
  assert.equal(authDeletes, 1);

  const authFailure = accountDeleteHandler({
    authenticate: auth,
    async rpc(name) {
      if (name === 'account_deletion_photos') return [];
      return true;
    },
    request: async () => { throw new RequestError(503, 'auth down'); },
  });
  response = await authFailure(post({ confirm: true }));
  assert.equal(response.status, 503);

  const unsigned = accountDeleteHandler({
    authenticate: async () => { throw new RequestError(401, 'Sign in first.'); },
    rpc: async () => { throw new Error('should not run'); },
    request: async () => {},
  });
  response = await unsigned(post({ confirm: true }, {}));
  assert.equal(response.status, 401);
});

test('account export signs all photo batches, normalizes URLs, and rejects unexpected schemes', async () => {
  const keys = Array.from({ length: 150 }, (_, index) => `home/photo-${index}.jpg`);
  const signCalls = [];
  const endpoint = accountExportHandler({
    authenticate: auth,
    rpc: async (_name, { actor: requested }) => {
      assert.equal(requested, actor);
      return { account: { id: actor }, photoKeys: keys };
    },
    async request(path, options) {
      assert.equal(path, '/storage/v1/object/sign/household-photos');
      assert.equal(options.authorization, token);
      assert.equal(options.body.expiresIn, 900);
      signCalls.push(options.body.paths);
      return options.body.paths.map((key, index) => ({
        path: key,
        signedURL: index === 0
          ? '/storage/v1/object/sign/household-photos/' + key + '?token=a'
          : index === 1
            ? 'https://elsewhere.test/secret'
            : '/object/sign/household-photos/' + key + '?token=b',
      }));
    },
  }, 'https://supabase.test/');
  const response = await endpoint(post({}));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-disposition'), /attachment/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(signCalls.length, 2);
  assert.equal(signCalls[0].length, 100);
  assert.equal(signCalls[1].length, 50);
  const body = await response.json();
  assert.equal(body.photoDownloadExpiresInSeconds, 900);
  assert.equal(body.photos.length, 150);
  assert.equal(body.photos[0].downloadUrl,
    'https://supabase.test/storage/v1/object/sign/household-photos/home/photo-0.jpg?token=a');
  assert.equal(body.photos[1].downloadUrl, null);
  assert.equal(body.photos[2].downloadUrl,
    'https://supabase.test/storage/v1/object/sign/household-photos/home/photo-2.jpg?token=b');
  assert.match(body.exportedAt, /^\d{4}-\d{2}-\d{2}T/);

  let signed = 0;
  const empty = accountExportHandler({
    authenticate: auth,
    rpc: async () => ({ photoKeys: [] }),
    request: async () => { signed++; return []; },
  }, 'https://supabase.test');
  const emptyBody = await (await empty(post({}))).json();
  assert.deepEqual(emptyBody.photos, []);
  assert.equal(signed, 0);
});

test('account export keeps every photo listed when a signing batch fails, and surfaces storage outages', async () => {
  const keys = ['home/a.jpg', 'home/b.jpg', 'home/c.jpg'];
  const missing = accountExportHandler({
    authenticate: auth,
    rpc: async () => ({ photoKeys: keys }),
    async request() { throw new RequestError(400, 'Object not found'); },
  }, 'https://supabase.test');
  let response = await missing(post({}));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).photos, [
    { objectKey: 'home/a.jpg', downloadUrl: null },
    { objectKey: 'home/b.jpg', downloadUrl: null },
    { objectKey: 'home/c.jpg', downloadUrl: null },
  ]);

  const partial = accountExportHandler({
    authenticate: auth,
    rpc: async () => ({ photoKeys: keys }),
    async request() {
      return [{ path: 'home/b.jpg', signedURL: '/storage/v1/object/sign/household-photos/home/b.jpg?token=b' }];
    },
  }, 'https://supabase.test');
  response = await partial(post({}));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).photos, [
    { objectKey: 'home/a.jpg', downloadUrl: null },
    { objectKey: 'home/b.jpg',
      downloadUrl: 'https://supabase.test/storage/v1/object/sign/household-photos/home/b.jpg?token=b' },
    { objectKey: 'home/c.jpg', downloadUrl: null },
  ]);

  const down = accountExportHandler({
    authenticate: auth,
    rpc: async () => ({ photoKeys: keys }),
    async request() { throw new RequestError(503, 'storage down'); },
  }, 'https://supabase.test');
  assert.equal((await down(post({}))).status, 503);
});

test('account deletion surfaces upstream failures as retryable statuses without deleting Auth', async () => {
  let authDeletes = 0;
  const listingFailure = accountDeleteHandler({
    authenticate: auth,
    async rpc(name) {
      if (name === 'account_deletion_photos') throw new RequestError(503, 'db down');
      return null;
    },
    async request() { authDeletes++; },
  });
  let response = await listingFailure(post({ confirm: true }));
  assert.equal(response.status, 503);
  assert.equal(authDeletes, 0);

  const prepareFailure = accountDeleteHandler({
    authenticate: auth,
    async rpc() { throw new RequestError(503, 'db down'); },
    async request() { authDeletes++; },
  });
  response = await prepareFailure(post({ confirm: true }));
  assert.equal(response.status, 503);
  assert.equal(authDeletes, 0);

  const cleanupFailure = accountDeleteHandler({
    authenticate: auth,
    async rpc(name) {
      if (name === 'account_deletion_photos') return [];
      if (name === 'remove_account_data') throw new RequestError(503, 'db down');
      return null;
    },
    async request() { authDeletes++; },
  });
  response = await cleanupFailure(post({ confirm: true }));
  assert.equal(response.status, 503);
  assert.equal(authDeletes, 0);

  const unknownFailure = accountDeleteHandler({
    authenticate: auth,
    async rpc(name) {
      if (name === 'account_deletion_photos') return [];
      if (name === 'remove_account_data') throw new Error('unexpected');
      return null;
    },
    async request() { authDeletes++; },
  });
  response = await unknownFailure(post({ confirm: true }));
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: 'server_error', message: 'Something went wrong.' });
  assert.equal(authDeletes, 0);
});

test('photo upload requires a signed-in session and rejects non-POST requests', async () => {
  const endpoint = photoUploadHandler({
    authenticate: async () => { throw new RequestError(401, 'Sign in first.'); },
    rpc: async () => { throw new Error('should not run'); },
    request: async () => { throw new Error('should not run'); },
  });
  assert.equal((await endpoint(post({ householdId: household, uploadId: actor, jpeg: 'AA==' }, {}))).status, 401);
  assert.equal((await endpoint(new Request('https://test.invalid', { method: 'GET' }))).status, 405);
});

test('photo upload consumes the pre-decode rate limit before reading or decoding photo bytes', async () => {
  let work = 0;
  const endpoint = photoUploadHandler({
    authenticate: auth,
    async consumeRateLimit(bucket, maxRequests, windowSeconds) {
      assert.equal(bucket, 'photo-upload:' + actor);
      assert.equal(maxRequests, 30);
      assert.equal(windowSeconds, 60);
      return { allowed: false, retryAfter: 12 };
    },
    rpc: async () => { work++; return 'key'; },
    request: async () => { work++; },
  });
  const response = await endpoint(post({
    householdId: household, uploadId: actor, jpeg: 'not base64!',
  }));
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '12');
  assert.equal(work, 0);
});

test('rate-limited RPC errors map to 429 with Retry-After for retryable clients', async () => {
  const endpoint = photoUploadHandler({
    authenticate: auth,
    async rpc() {
      throw new RequestError(429, 'Too many requests.', 'PT429', 17);
    },
    request: async () => {},
  });
  const response = await endpoint(post({
    householdId: household, uploadId: actor, jpeg: Buffer.from(jpegWithMetadata()).toString('base64'),
  }));
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '17');
});

test('base64 helpers round-trip JPEG bytes and reject invalid input', () => {
  const bytes = jpegWithMetadata();
  assert.deepEqual(decodeBase64(encodeBase64(bytes)), bytes);
  assert.throws(() => decodeBase64('not base64!'));
  assert.throws(() => decodeBase64(42));
});

test('JPEG cleaning keeps clean and progressive scan data intact and rejects a missing EOI', () => {
  const clean = Uint8Array.from([
    0xff, 0xd8,
    ...segment(0xdb, [0x00, 0x01, 0x02, 0x03]),
    ...segment(0xc2, [0x08, 0x00, 0x10, 0x00, 0x10, 0x01, 0x01, 0x11, 0x00]),
    ...segment(0xc4, [0x00, 0x01, 0x02, 0x03]),
    ...segment(0xda, [0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]),
    0x12, 0x34, 0xff, 0x00, 0x56,
    ...segment(0xc4, [0x00, 0x01, 0x02, 0x03]),
    ...segment(0xda, [0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]),
    0x78, 0x9a, 0xff, 0xd0, 0xbc,
    0xff, 0xd9,
  ]);
  assert.deepEqual(stripJpegMetadata(clean), clean);
  assert.throws(() => stripJpegMetadata(Uint8Array.of(
    0xff, 0xd8,
    ...segment(0xda, [0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]),
    0x12, 0x34,
  )));
});
