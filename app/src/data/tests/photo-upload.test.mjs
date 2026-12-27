import assert from 'node:assert/strict';
import test from 'node:test';
import { cookRemote } from '../cook-remote.ts';
import { SyncFailure } from '../offline.ts';
import { createPhotoCache, expoPhotoFiles } from '../photo-cache.ts';
import { createPhotoUploader } from '../photo-upload.ts';
import { memoryPhotoFiles } from './support.mjs';

const household = '11111111-1111-4111-8111-111111111111';
const otherHousehold = '33333333-3333-4333-8333-333333333333';
const uploadId = '22222222-2222-4222-8222-222222222222';
const objectKey = household + '/' + uploadId + '.jpg';
const endpoint = 'https://project.example/functions/v1/photo-upload';

async function expectFailure(promise, kind) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof SyncFailure, `expected SyncFailure, got ${error}`);
    assert.equal(error.kind, kind);
    return true;
  });
}

function binaryUploadBody(init) {
  assert.equal(init.headers['content-type'], 'application/octet-stream');
  assert.ok(init.body instanceof ArrayBuffer, 'expected compact binary upload body');
  const bytes = new Uint8Array(init.body);
  let first = -1;
  let second = -1;
  for (let index = 0; index < bytes.length; index += 1) {
    if (bytes[index] !== 10) continue;
    if (first < 0) first = index;
    else {
      second = index;
      break;
    }
  }
  assert.ok(first > 0 && second > first);
  const decoder = new TextDecoder();
  return {
    householdId: decoder.decode(bytes.subarray(0, first)),
    uploadId: decoder.decode(bytes.subarray(first + 1, second)),
    bytes: bytes.subarray(second + 1),
  };
}

function uploader(overrides = {}) {
  return createPhotoUploader({
    endpoint,
    householdId: household,
    accessToken: 'access-token',
    readBase64: async () => 'AQID',
    ...overrides,
  });
}

test('photo uploader posts the sanitized upload request and returns the object key', async () => {
  const requests = [];
  const client = uploader({
    anonKey: 'anon-key',
    accessToken: async () => 'fresh-token',
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return Response.json({ objectKey }, { status: 200 });
    },
  });
  const key = await client.photoKey('file:///cached/mutation.jpg', uploadId);
  assert.equal(key, objectKey);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, endpoint);
  assert.equal(requests[0].init.method, 'POST');
  assert.equal(requests[0].init.headers.authorization, 'Bearer fresh-token');
  assert.equal(requests[0].init.headers.apikey, 'anon-key');
  const body = binaryUploadBody(requests[0].init);
  assert.equal(body.householdId, household);
  assert.equal(body.uploadId, uploadId);
  assert.deepEqual([...body.bytes], [1, 2, 3]);
});

test('cookRemote keeps the same upload key across retries and saves the object key', async () => {
  const uploads = [];
  const rpcCalls = [];
  let attempts = 0;
  const client = uploader({
    fetchImpl: async (_url, init) => {
      attempts++;
      uploads.push(binaryUploadBody(init));
      if (attempts === 1) throw new Error('offline');
      return Response.json({ objectKey }, { status: 200 });
    },
  });
  const remote = cookRemote({
    household,
    photoKey: client.photoKey,
    rpc: async (name, args) => {
      rpcCalls.push({ name, args });
      return { data: 'cook-id' };
    },
  });
  const cook = {
    title: 'Curry',
    cookedAt: '2026-12-20T00:00:00Z',
    dishId: 'dish-1',
    versionId: 'version-1',
    photoUrl: 'file:///cached/mutation.jpg',
    feedback: 'Nice',
    eaterIds: ['person-1'],
  };
  await expectFailure(remote(cook, uploadId), 'retry');
  assert.equal(rpcCalls.length, 0);
  assert.equal(await remote(cook, uploadId), 'cook-id');
  assert.equal(uploads.length, 2);
  assert.equal(uploads[0].uploadId, uploadId);
  assert.equal(uploads[1].uploadId, uploadId);
  assert.deepEqual([...uploads[0].bytes], [...uploads[1].bytes]);
  assert.deepEqual(rpcCalls[0], {
    name: 'save_recipe_cook',
    args: {
      household,
      cook_title: 'Curry',
      cook_time: '2026-12-20T00:00:00Z',
      dish: 'dish-1',
      version: 'version-1',
      photo: objectKey,
      notes: 'Nice',
      eaters: ['person-1'],
      mutation_id: uploadId,
    },
  });
});

test('photo uploader classifies endpoint failures and malformed replies', async () => {
  const cases = [
    [400, 'rejected'], [403, 'rejected'], [413, 'rejected'], [409, 'conflict'],
    [401, 'retry'], [408, 'retry'], [429, 'retry'], [500, 'retry'], [503, 'retry'],
  ];
  for (const [status, kind] of cases) {
    const client = uploader({
      fetchImpl: async () => Response.json({ error: 'upload failed' }, { status }),
    });
    await expectFailure(client.upload('file:///photo.jpg', uploadId), kind);
  }
  const coded = uploader({
    fetchImpl: async () => Response.json({ error: 'photo_unreadable', message: 'That JPEG could not be read.' }, { status: 400 }),
  });
  await expectFailure(coded.upload('file:///photo.jpg', uploadId), 'rejected');

  const malformed = uploader({ fetchImpl: async () => Response.json({ objectKey: '' }) });
  await expectFailure(malformed.upload('file:///photo.jpg', uploadId), 'retry');
  const wrongHousehold = uploader({
    fetchImpl: async () => Response.json({ objectKey: otherHousehold + '/' + uploadId + '.jpg' }),
  });
  await expectFailure(wrongHousehold.upload('file:///photo.jpg', uploadId), 'retry');
  const notJson = uploader({ fetchImpl: async () => new Response('ok', { status: 200 }) });
  await expectFailure(notJson.upload('file:///photo.jpg', uploadId), 'retry');

  const unreadable = uploader({ readBase64: async () => { throw new Error('gone'); } });
  await expectFailure(unreadable.upload('file:///photo.jpg', uploadId), 'rejected');
  const emptyPhoto = uploader({ readBase64: async () => '' });
  await expectFailure(emptyPhoto.upload('file:///photo.jpg', uploadId), 'rejected');
  const noToken = uploader({ accessToken: '', fetchImpl: async () => Response.json({ objectKey }) });
  await expectFailure(noToken.upload('file:///photo.jpg', uploadId), 'retry');
});

test('photo uploader validates ids, passes object keys through and stops on account switch', async () => {
  let calls = 0;
  const fetchOk = async () => {
    calls++;
    return Response.json({ objectKey }, { status: 200 });
  };
  await expectFailure(uploader({ householdId: 'bad', fetchImpl: fetchOk }).upload('file:///photo.jpg', uploadId), 'rejected');
  await expectFailure(uploader({ fetchImpl: fetchOk }).upload('file:///photo.jpg', 'not-a-uuid'), 'rejected');
  assert.equal(calls, 0);

  assert.equal(await uploader({ fetchImpl: fetchOk }).upload(objectKey, uploadId), objectKey);
  await expectFailure(
    uploader({ fetchImpl: fetchOk }).upload(otherHousehold + '/' + uploadId + '.jpg', uploadId),
    'rejected',
  );
  assert.equal(calls, 0);

  let current = 'A';
  const switchedBefore = uploader({
    actor: 'A', currentActor: () => current, fetchImpl: fetchOk,
  });
  current = 'B';
  await expectFailure(switchedBefore.upload('file:///photo.jpg', uploadId), 'retry');
  assert.equal(calls, 0);

  current = 'A';
  const switchedDuring = uploader({
    actor: 'A',
    currentActor: () => current,
    fetchImpl: async () => {
      calls++;
      current = 'B';
      return Response.json({ objectKey }, { status: 200 });
    },
  });
  await expectFailure(switchedDuring.upload('file:///photo.jpg', uploadId), 'retry');
  assert.equal(calls, 1);
});

test('photo cache converts selected photos once, scopes paths by account and clears safely', async () => {
  const storage = new Map();
  const directories = [];
  const deleted = [];
  const expo = {
    documentDirectory: 'file:///documents/',
    async makeDirectoryAsync(uri) { directories.push(uri); },
    async copyAsync({ from, to }) { storage.set(to, storage.get(from)); },
    async writeAsStringAsync(uri, contents, options) {
      assert.equal(options.encoding, 'base64');
      storage.set(uri, Buffer.from(contents, 'base64'));
    },
    async readAsStringAsync(uri, options) {
      assert.equal(options.encoding, 'base64');
      const bytes = storage.get(uri);
      if (!bytes) throw new Error('missing');
      return bytes.toString('base64');
    },
    async deleteAsync(uri) { deleted.push(uri); },
  };
  storage.set('file:///picker/IMG_0001.HEIC', Buffer.from('heic-bytes'));
  let conversions = 0;
  const cache = createPhotoCache({
    actor: 'A', household: 'home', files: expoPhotoFiles(expo),
    async toJpeg(uri) {
      conversions++;
      assert.equal(uri, 'file:///picker/IMG_0001.HEIC');
      return Buffer.from('converted-jpeg').toString('base64');
    },
  });
  const expectedPath = 'file:///documents/butterthumb/A/home/mutation-1.jpg';
  const persisted = await cache.persist('file:///picker/IMG_0001.HEIC', 'mutation-1');
  assert.equal(persisted, expectedPath);
  assert.equal(conversions, 1);
  assert.equal(storage.get(expectedPath).toString(), 'converted-jpeg');
  assert.equal(await cache.persist(persisted, 'mutation-1'), persisted);
  assert.equal(conversions, 1);
  assert.equal(await cache.readBase64(persisted), Buffer.from('converted-jpeg').toString('base64'));
  assert.equal(await cache.persist('https://cdn.example/photo.jpg', 'remote'), 'https://cdn.example/photo.jpg');
  await cache.persist(persisted, 'mutation-1');
  assert.equal(conversions, 1);
  assert.ok(directories.some((uri) => uri.endsWith('/butterthumb/A/home/')));

  await cache.clear();
  assert.ok(deleted.includes(expectedPath.replace(/[^/]+$/, '')));
  await cache.clearActor('A');
  assert.ok(deleted.includes('file:///documents/butterthumb/A/'));

  const files = memoryPhotoFiles();
  files.put('file:///picker/b.jpg', [9, 9]);
  const otherCache = createPhotoCache({ actor: 'B', household: 'home', files: files.adapter });
  const path = await otherCache.persist('file:///picker/b.jpg', 'mutation-2');
  assert.ok(path.includes('/butterthumb/B/home/'));
  assert.equal(await otherCache.readBase64(path), Buffer.from([9, 9]).toString('base64'));
  await otherCache.clearActor('A');
  assert.equal(files.files.has(path), true);
  await otherCache.clearActor('B');
  assert.equal(files.files.has(path), false);

  const simple = memoryPhotoFiles();
  simple.put('file:///picker/second.jpg', [1]);
  const simpleCache = createPhotoCache({ actor: 'A', household: 'home', files: simple.adapter });
  const escaped = await simpleCache.persist('file:///picker/second.jpg', '../../escape/name');
  assert.ok(escaped.startsWith(simpleCache.scopeDirectory));
  assert.equal(escaped.includes('/../'), false);
});

test('photo uploader retains the local file for the whole upload and releases on failure', async () => {
  let active = 0;
  let retained = 0;
  let released = 0;
  const client = uploader({
    retain(uri) {
      retained += 1;
      assert.equal(uri, 'file:///cached/mutation.jpg');
      active += 1;
      let done = false;
      return () => {
        if (done) return;
        done = true;
        active -= 1;
        released += 1;
      };
    },
    fetchImpl: async () => {
      assert.equal(active, 1, 'upload runs while the file is retained');
      return Response.json({ objectKey }, { status: 200 });
    },
  });
  assert.equal(await client.upload('file:///cached/mutation.jpg', uploadId), objectKey);
  assert.equal(retained, 1);
  assert.equal(released, 1);
  assert.equal(active, 0);

  let releasedOnFailure = false;
  const failing = uploader({
    retain: () => () => { releasedOnFailure = true; },
    fetchImpl: async () => { throw new Error('offline'); },
  });
  await expectFailure(failing.upload('file:///cached/mutation.jpg', uploadId), 'retry');
  assert.equal(releasedOnFailure, true);
});
