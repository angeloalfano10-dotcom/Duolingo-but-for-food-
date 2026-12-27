import assert from 'node:assert/strict';
import test from 'node:test';
import { accountDeleteHandler, accountExportHandler, photoUploadHandler } from '../_shared/privacy.mjs';

const actor = '00000000-0000-0000-0000-000000000001';
const token = 'Bearer user-token';
const auth = async () => ({ actor, authorization: token });
const post = (body) => new Request('https://test.invalid', { method: 'POST', body: JSON.stringify(body) });

test('account deletion removes bytes before DB data and deletes Auth last', async () => {
  const calls = [];
  const endpoint = accountDeleteHandler({
    authenticate: auth,
    async rpc(name) {
      calls.push(name);
      if (name === 'account_deletion_photos') {
        return calls.filter((record) => record === name).length === 1 ? [{ object_key: 'home/user.jpg' }] : [];
      }
      return name === 'remove_account_data';
    },
    async request(path, options) {
      calls.push(path);
      assert.equal(options.method, 'DELETE');
    },
  });
  assert.equal((await endpoint(post({ confirm: false }))).status, 400);
  assert.deepEqual(calls, []);
  assert.deepEqual(await (await endpoint(post({ confirm: true }))).json(), { status: 'deleted' });
  assert.deepEqual(calls, ['prepare_account_deletion', 'account_deletion_photos', '/storage/v1/object/household-photos',
    'account_deletion_photos', 'remove_account_data', '/auth/v1/admin/users/' + actor]);
});

test('an incomplete deletion keeps Auth available for retries', async () => {
  let authDeletes = 0;
  const endpoint = accountDeleteHandler({
    authenticate: auth,
    rpc: async (name) => name === 'account_deletion_photos' ? [] : false,
    request: async () => { authDeletes++; },
  });
  assert.equal((await endpoint(post({ confirm: true }))).status, 202);
  assert.equal(authDeletes, 0);
});

test('export signs photo URLs with the caller session', async () => {
  const endpoint = accountExportHandler({
    authenticate: auth,
    rpc: async (_name, { actor: requested }) => {
      assert.equal(requested, actor);
      return { photoKeys: ['home/example.jpg'] };
    },
    async request(_path, options) {
      assert.equal(options.authorization, token);
      return [{ path: 'home/example.jpg', signedURL: '/object/sign/household-photos/home/example.jpg?token=test' }];
    },
  }, 'https://supabase.test');
  const response = await endpoint(post({}));
  assert.match(response.headers.get('content-disposition'), /attachment/);
  assert.equal((await response.json()).photos[0].downloadUrl,
    'https://supabase.test/storage/v1/object/sign/household-photos/home/example.jpg?token=test');
});

test('uploader binds the actor and sends only the cleaned JPEG through the trusted session', async () => {
  const frame = Uint8Array.of(255, 192, 0, 11, 8, 0, 1, 0, 1, 1, 1, 17, 0);
  const photo = Uint8Array.of(
    255, 216,
    ...frame,
    255, 225, 0, 5, 71, 80, 83,
    255, 218, 0, 2,
    12,
    255, 217,
  );
  const cleaned = Uint8Array.of(
    255, 216,
    ...frame,
    255, 218, 0, 2,
    12,
    255, 217,
  );
  const household = '00000000-0000-0000-0000-000000000002';
  const key = household + '/' + actor + '.jpg';
  const endpoint = photoUploadHandler({
    authenticate: auth,
    rpc: async (_name, arguments_, options) => {
      assert.equal(options.service, true);
      assert.equal(arguments_.actor, actor);
      return key;
    },
    async request(path, options) {
      assert.equal(path, '/storage/v1/object/household-photos/' + key);
      assert.equal(options.service, true);
      assert.deepEqual(options.body, cleaned);
    },
  });
  const response = await endpoint(post({
    householdId: household, uploadId: actor, jpeg: Buffer.from(photo).toString('base64'),
  }));
  assert.deepEqual(await response.json(), { objectKey: key });
});

test('a streamed export preserves photo order while limiting concurrent signing to four batches', async () => {
  const keys = Array.from({ length: 501 }, (_, i) => 'home/photo-' + i + '.jpg');
  let active = 0;
  let peak = 0;
  const requests = [];
  const endpoint = accountExportHandler({
    authenticate: auth,
    rpc: async () => ({ photoKeys: keys, cooks: [{ id: 'cook' }] }),
    async request(_path, options) {
      assert.equal(options.authorization, token);
      const { paths } = options.body;
      requests.push(paths.length);
      peak = Math.max(peak, ++active);
      await Promise.resolve();
      active--;
      return [...paths].reverse().map((path) => ({
        path, signedURL: '/object/sign/household-photos/' + path + '?token=test',
      }));
    },
  }, 'https://supabase.test');

  const exportData = await (await endpoint(post({}))).json();
  assert.deepEqual(requests, [100, 100, 100, 100, 100, 1]);
  assert.equal(peak, 4);
  assert.deepEqual(exportData.photos.map(({ objectKey }) => objectKey), keys);
  assert.deepEqual(exportData.cooks, [{ id: 'cook' }]);
});
