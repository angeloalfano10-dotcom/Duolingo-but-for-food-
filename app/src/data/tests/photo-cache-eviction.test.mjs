import assert from 'node:assert/strict';
import test from 'node:test';
import { offlineData } from '../offline.ts';
import { createPhotoCache } from '../photo-cache.ts';
import { createPhotoService } from '../photos.ts';
import { auditApi, deferred, memoryPhotoFiles, openSqlite } from './support.mjs';

const JPEG_BYTES = 100;

function base64OfSize(size) {
  return Buffer.alloc(size, 0x55).toString('base64');
}

function pickerFiles(count) {
  const files = memoryPhotoFiles();
  for (let index = 0; index < count; index += 1) {
    files.put(`file:///picker/photo-${index}.jpg`, new Array(index + 1).fill(index + 1));
  }
  return files;
}

function storedPhotoPaths(files, directory) {
  return [...files.files.keys()].filter((uri) => uri.startsWith(directory) && uri.endsWith('.jpg')).sort();
}

test('photo cache evicts least recently used photos by file count and byte limit', async () => {
  const files = pickerFiles(5);
  const cache = createPhotoCache({
    actor: 'A', household: 'home', files: files.adapter, maxFiles: 3,
  });
  const paths = [];
  for (let index = 0; index < 4; index += 1) {
    paths.push(await cache.persist(`file:///picker/photo-${index}.jpg`, `mutation-${index}`));
  }
  assert.deepEqual(paths.map((uri) => files.files.has(uri)), [false, true, true, true]);
  assert.equal(storedPhotoPaths(files, cache.scopeDirectory).length, 3);

  // Reading a photo refreshes its LRU position and is persisted in the manifest.
  await cache.readBase64(paths[1]);
  const next = await cache.persist('file:///picker/photo-4.jpg', 'mutation-4');
  assert.equal(files.files.has(paths[1]), true);
  assert.equal(files.files.has(paths[2]), false);
  assert.equal(files.files.has(paths[3]), true);
  assert.equal(files.files.has(next), true);

  // A new cache instance restores LRU order from the durable manifest.
  const restarted = createPhotoCache({
    actor: 'A', household: 'home', files: files.adapter, maxFiles: 2,
  });
  await restarted.prune();
  assert.equal(files.files.has(paths[3]), false);
  assert.equal(files.files.has(paths[1]), true);
  assert.equal(files.files.has(next), true);

  const sized = memoryPhotoFiles();
  const jpeg = base64OfSize(JPEG_BYTES);
  const bytesCache = createPhotoCache({
    actor: 'A', household: 'bytes', files: sized.adapter, maxBytes: JPEG_BYTES * 2,
    toJpeg: async () => jpeg,
  });
  const bytePaths = [];
  for (let index = 0; index < 3; index += 1) {
    bytePaths.push(await bytesCache.persist(`file:///picker/${index}.heic`, `b${index}`));
  }
  assert.equal(sized.files.has(bytePaths[0]), false);
  assert.equal(sized.files.has(bytePaths[1]), true);
  assert.equal(sized.files.has(bytePaths[2]), true);
});

test('photo cache never evicts protected photos and stays conservative when protection is unavailable', async () => {
  const files = memoryPhotoFiles();
  const cache = createPhotoCache({
    actor: 'A', household: 'protected', files: files.adapter,
    maxFiles: 10, maxBytes: JPEG_BYTES * 2.5,
    toJpeg: async () => base64OfSize(JPEG_BYTES),
  });
  const first = cache.scopeDirectory + 'p0.jpg';
  cache.setProtectedUris([first]);
  await cache.persist('file:///picker/0.heic', 'p0');
  const second = await cache.persist('file:///picker/1.heic', 'p1');
  await cache.persist('file:///picker/2.heic', 'p2');
  assert.equal(files.files.has(first), true, 'protected pending photo survives byte eviction');
  assert.equal(files.files.has(second), false);
  cache.setProtectedUris([]);
  const third = await cache.persist('file:///picker/3.heic', 'p3');
  assert.equal(files.files.has(first), false, 'released photo can be evicted');
  assert.equal(files.files.has(third), true);

  cache.setProtectedProvider(async () => {
    throw new Error('journal temporarily unavailable');
  });
  const extra = await cache.persist('file:///picker/4.heic', 'p4');
  const extraBytes = JPEG_BYTES * 3;
  assert.equal(storedPhotoPaths(files, cache.scopeDirectory).length, 3);
  cache.setProtectedProvider(null);
  await cache.prune();
  assert.equal(files.files.has(extra), true, 'newest photo survives');
  assert.ok(extraBytes > JPEG_BYTES * 2.5);
  assert.equal(storedPhotoPaths(files, cache.scopeDirectory).length, 2);

  // Adapters without list/stat still enforce count limits using manifest sizes.
  const minimalFiles = memoryPhotoFiles();
  const minimalAdapter = { ...minimalFiles.adapter };
  delete minimalAdapter.list;
  delete minimalAdapter.stat;
  const minimal = createPhotoCache({
    actor: 'A', household: 'minimal', files: minimalAdapter, maxFiles: 2,
    toJpeg: async () => base64OfSize(JPEG_BYTES),
  });
  const minimalPaths = [];
  for (let index = 0; index < 3; index += 1) {
    minimalPaths.push(await minimal.persist(`file:///picker/${index}.heic`, `min-${index}`));
  }
  assert.equal(minimalFiles.files.has(minimalPaths[0]), false);
  assert.equal(minimalFiles.files.has(minimalPaths[1]), true);
  assert.equal(minimalFiles.files.has(minimalPaths[2]), true);
});

test('photo cache keeps pending offline cook photos, receipts and active uploads protected', async () => {
  const { store, db } = await openSqlite();
  const files = pickerFiles(4);
  const cache = createPhotoCache({
    actor: 'A', household: 'home', files: files.adapter, maxFiles: 1,
  });
  const uploaded = [];
  const online = { value: false };
  let nextId = 0;
  const data = offlineData({
    actor: 'A',
    household: 'home',
    store,
    photos: cache,
    online: () => online.value,
    now: () => 1000,
    newId: () => `A-home-mutation-${++nextId}`,
    api: auditApi(),
    remote: {
      async saveCook(cook, id) {
        const bytes = await cache.readBase64(cook.photoUrl);
        assert.ok(bytes.length > 0);
        uploaded.push(id);
        return `server-${id}`;
      },
      list: async () => [],
      tick: async () => { throw new Error('unused'); },
    },
  });
  await data.api.saveCook({
    title: 'One', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [], photoUrl: 'file:///picker/photo-0.jpg',
  });
  await data.api.saveCook({
    title: 'Two', cookedAt: '2026-12-20T01:00:00Z', eaterIds: [], photoUrl: 'file:///picker/photo-1.jpg',
  });
  const pending = await data.pending();
  const pendingPhotos = pending.map((entry) => entry.cook.photoUrl);
  assert.equal(pendingPhotos.length, 2);
  await cache.prune();
  assert.deepEqual(pendingPhotos.map((uri) => files.files.has(uri)), [true, true]);
  assert.equal(storedPhotoPaths(files, cache.scopeDirectory).length, 2);

  online.value = true;
  await data.flush();
  assert.equal(uploaded.length, 2);
  assert.deepEqual(await data.pending(), []);
  await cache.prune();
  assert.deepEqual(pendingPhotos.map((uri) => files.files.has(uri)), [true, true],
    'receipt photos stay protected after upload');

  // An in-flight upload lease holds a photo even when it is the oldest entry.
  const uploadFiles = memoryPhotoFiles();
  const uploadCache = createPhotoCache({
    actor: 'A', household: 'uploads', files: uploadFiles.adapter, maxFiles: 1,
    toJpeg: async () => base64OfSize(JPEG_BYTES),
  });
  const held = await uploadCache.persist('file:///picker/upload.heic', 'upload');
  const started = deferred();
  const finish = deferred();
  const service = createPhotoService({}, {
    uploader: {
      async upload(uri) {
        assert.equal(uri, held);
        started.resolve();
        await finish.promise;
        return `${'22222222-2222-4222-8222-222222222222'}/${'33333333-3333-4333-8333-333333333333'}.jpg`;
      },
    },
    retainPhoto: (uri) => uploadCache.retain(uri),
  });
  const uploading = service.uploadUri(
    '22222222-2222-4222-8222-222222222222',
    held,
    '33333333-3333-4333-8333-333333333333',
  );
  await started.promise;
  await uploadCache.persist('file:///picker/next.heic', 'next');
  assert.equal(uploadFiles.files.has(held), true, 'active upload photo survives eviction');
  finish.resolve();
  await uploading;
  const newest = await uploadCache.persist('file:///picker/newest.heic', 'newest');
  assert.equal(uploadFiles.files.has(held), false, 'photo can be evicted after upload finishes');
  assert.equal(uploadFiles.files.has(newest), true);

  await data.clearLocalData();
  assert.equal(files.files.has(pendingPhotos[0]), false);
  assert.equal(storedPhotoPaths(files, cache.scopeDirectory).length, 0);
  data.dispose();
  db.close();
});

test('photo cache eviction and clearing stay isolated per household and per account', async () => {
  const files = memoryPhotoFiles();
  for (let index = 0; index < 4; index += 1) files.put(`file:///picker/${index}.jpg`, [index, index]);
  const aHome = createPhotoCache({ actor: 'A', household: 'home', files: files.adapter, maxFiles: 1 });
  const aOther = createPhotoCache({ actor: 'A', household: 'other', files: files.adapter, maxFiles: 1 });
  const bHome = createPhotoCache({ actor: 'B', household: 'home', files: files.adapter, maxFiles: 1 });
  const first = await aHome.persist('file:///picker/0.jpg', 'home');
  const second = await aHome.persist('file:///picker/1.jpg', 'home-2');
  const aOtherPhoto = await aOther.persist('file:///picker/2.jpg', 'other');
  const bPhoto = await bHome.persist('file:///picker/3.jpg', 'b-home');
  assert.equal(files.files.has(first), false);
  assert.equal(files.files.has(second), true);
  assert.equal(files.files.has(aOtherPhoto), true);
  assert.equal(files.files.has(bPhoto), true);
  assert.equal(aHome.scopeDirectory.includes('/A/home/'), true);

  await aHome.clearActor('A');
  assert.equal(files.files.has(second), false);
  assert.equal(files.files.has(aOtherPhoto), false);
  assert.equal(files.files.has(bPhoto), true);
  await bHome.clearActor('B');
  assert.equal(files.files.has(bPhoto), false);
});
