import assert from 'node:assert/strict';
import test from 'node:test';
import { clearAccountLocalData, offlineData, SyncFailure } from '../offline.ts';
import { createPhotoCache } from '../photo-cache.ts';
import { auditApi, deferred, memoryPhotoFiles, openSqlite } from './support.mjs';

const scope = (actor, household) => JSON.stringify([actor, household]);

function optionsFor({ actor, household, store, photos, remote, online, nextId, sessionActor }) {
  return {
    actor,
    household,
    store,
    photos,
    api: auditApi(),
    online: () => online.value,
    now: () => 1000,
    newId: () => `${actor}-${household}-mutation-${++nextId.value}`,
    sessionActor,
    remote,
  };
}

test('clearLocalData wipes one scope cache, queued mutations, photo files and URLs only', async () => {
  const { store, db, sql } = await openSqlite();
  const files = memoryPhotoFiles();
  files.put('file:///picker/a.jpg', [1, 2, 3]);
  files.put('file:///picker/a-other.jpg', [4, 5]);
  files.put('file:///picker/b.jpg', [6, 7, 8]);
  const cacheAHome = createPhotoCache({ actor: 'A', household: 'home', files: files.adapter });
  const cacheAOther = createPhotoCache({ actor: 'A', household: 'other', files: files.adapter });
  const cacheBHome = createPhotoCache({ actor: 'B', household: 'home', files: files.adapter });
  const noRemote = {
    saveCook: async () => { throw new Error('offline'); },
    list: async () => [],
    tick: async () => { throw new Error('offline'); },
  };
  const online = { value: true };
  const nextAHome = { value: 0 };
  const nextAOther = { value: 0 };
  const nextB = { value: 0 };

  const dataAHome = offlineData(optionsFor({
    actor: 'A', household: 'home', store, photos: cacheAHome, remote: noRemote, online, nextId: nextAHome,
  }));
  const dish = await dataAHome.api.getDish('dish-1');
  assert.equal(dish.dish.photoUrl, 'https://cdn.example/dish.jpg');
  const cached = await store.read(scope('A', 'home'));
  assert.equal(cached.journal.dishes['dish-1'].dish.photoUrl, 'https://cdn.example/dish.jpg');
  online.value = false;
  await dataAHome.api.saveCook({
    title: 'A home curry', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [], photoUrl: 'file:///picker/a.jpg',
  });
  const [queued] = await dataAHome.pending();
  assert.equal(queued.cook.photoUrl, cacheAHome.scopeDirectory + 'A-home-mutation-1.jpg');
  assert.deepEqual(files.files.get(queued.cook.photoUrl), Buffer.from([1, 2, 3]));

  const dataAOther = offlineData(optionsFor({
    actor: 'A', household: 'other', store, photos: cacheAOther, remote: noRemote, online, nextId: nextAOther,
  }));
  await dataAOther.api.saveCook({
    title: 'A other curry', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [], photoUrl: 'file:///picker/a-other.jpg',
  });
  const dataB = offlineData(optionsFor({
    actor: 'B', household: 'home', store, photos: cacheBHome, remote: noRemote, online, nextId: nextB,
  }));
  await dataB.api.saveCook({
    title: 'B curry', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [], photoUrl: 'file:///picker/b.jpg',
  });
  assert.equal(files.files.has(cacheAOther.scopeDirectory + 'A-other-mutation-1.jpg'), true);
  assert.equal(files.files.has(cacheBHome.scopeDirectory + 'B-home-mutation-1.jpg'), true);

  await dataAHome.clearLocalData();

  assert.equal(await store.read(scope('A', 'home')), null);
  assert.deepEqual(await dataAHome.pending(), []);
  assert.equal(files.files.has(cacheAHome.scopeDirectory + 'A-home-mutation-1.jpg'), false);
  assert.equal(files.files.has(cacheAOther.scopeDirectory + 'A-other-mutation-1.jpg'), true);
  assert.equal(files.files.has(cacheBHome.scopeDirectory + 'B-home-mutation-1.jpg'), true);
  assert.notEqual(await store.read(scope('A', 'other')), undefined);
  assert.ok((await store.read(scope('A', 'other'))) !== null);
  assert.ok((await store.read(scope('B', 'home'))) !== null);

  // A fresh offline read after clearing no longer returns the cached dish URL.
  const after = offlineData(optionsFor({
    actor: 'A', household: 'home', store, photos: cacheAHome, remote: noRemote, online, nextId: { value: 100 },
  }));
  await assert.rejects(after.api.getDish('dish-1'), (error) =>
    error instanceof SyncFailure && error.kind === 'retry');
  assert.ok(sql.some((statement) => /PRAGMA secure_delete = ON/i.test(statement)));
  db.close();
});

test('clearAccountLocalData wipes every household scope and photo for one account only', async () => {
  const { store, db } = await openSqlite();
  const files = memoryPhotoFiles();
  for (const name of ['a1', 'a2', 'b1']) files.put(`file:///picker/${name}.jpg`, [name.charCodeAt(0)]);
  const cacheAHome = createPhotoCache({ actor: 'A', household: 'home', files: files.adapter });
  const cacheAOther = createPhotoCache({ actor: 'A', household: 'other', files: files.adapter });
  const cacheBHome = createPhotoCache({ actor: 'B', household: 'home', files: files.adapter });
  const calls = [];
  const remote = {
    saveCook: async (_cook, id) => { calls.push('A:' + id); return 'server-' + id; },
    list: async () => [],
    tick: async () => { throw new Error('unused'); },
  };
  const remoteB = {
    saveCook: async (_cook, id) => { calls.push('B:' + id); return 'server-' + id; },
    list: async () => [],
    tick: async () => { throw new Error('unused'); },
  };
  const online = { value: false };
  const dataAHome = offlineData(optionsFor({
    actor: 'A', household: 'home', store, photos: cacheAHome, remote, online, nextId: { value: 0 },
  }));
  const dataAOther = offlineData(optionsFor({
    actor: 'A', household: 'other', store, photos: cacheAOther, remote, online, nextId: { value: 0 },
  }));
  const dataB = offlineData(optionsFor({
    actor: 'B', household: 'home', store, photos: cacheBHome, remote: remoteB, online, nextId: { value: 0 },
  }));
  await dataAHome.api.saveCook({ title: 'A1', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [], photoUrl: 'file:///picker/a1.jpg' });
  await dataAOther.api.saveCook({ title: 'A2', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [], photoUrl: 'file:///picker/a2.jpg' });
  await dataB.api.saveCook({ title: 'B1', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [], photoUrl: 'file:///picker/b1.jpg' });

  await clearAccountLocalData({ actor: 'A', store, photos: cacheAHome });

  assert.equal(await store.read(scope('A', 'home')), null);
  assert.equal(await store.read(scope('A', 'other')), null);
  assert.equal(await store.read(scope('B', 'home')) !== null, true);
  assert.equal(files.files.has(cacheAHome.scopeDirectory + 'A-home-mutation-1.jpg'), false);
  assert.equal(files.files.has(cacheAOther.scopeDirectory + 'A-other-mutation-1.jpg'), false);
  assert.equal(files.files.has(cacheBHome.scopeDirectory + 'B-home-mutation-1.jpg'), true);
  assert.equal((await dataB.pending()).length, 1);

  // The disposed A instances must not replay their old queue when connectivity returns.
  online.value = true;
  await dataAHome.flush();
  await dataAOther.flush();
  assert.deepEqual(calls, []);
  await dataB.flush();
  assert.deepEqual(calls, ['B:B-home-mutation-1']);
  db.close();
});

test('a pending mutation cannot replay after the signed-in actor changes', async () => {
  const { store, db } = await openSqlite();
  const calls = [];
  const remoteA = {
    saveCook: async (_cook, id) => { calls.push('A:' + id); return 'server-' + id; },
    list: async () => [],
    tick: async () => { throw new Error('unused'); },
  };
  const remoteB = {
    saveCook: async (_cook, id) => { calls.push('B:' + id); return 'server-' + id; },
    list: async () => [],
    tick: async () => { throw new Error('unused'); },
  };
  let currentActor = 'A';
  const online = { value: false };
  const dataA = offlineData(optionsFor({
    actor: 'A', household: 'home', store, remote: remoteA, online, nextId: { value: 0 },
    sessionActor: () => currentActor,
  }));
  await dataA.api.saveCook({ title: 'A curry', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [] });
  const [entry] = await dataA.pending();
  assert.equal(entry.actor, 'A');
  assert.equal(entry.household, 'home');

  // Account switches without the app disposing the old instance first.
  currentActor = 'B';
  online.value = true;
  await dataA.flush();
  assert.deepEqual(calls, []);

  const dataB = offlineData(optionsFor({
    actor: 'B', household: 'home', store, remote: remoteB, online, nextId: { value: 0 },
    sessionActor: () => currentActor,
  }));
  assert.deepEqual(await dataB.pending(), []);
  await dataB.flush();
  assert.deepEqual(calls, []);
  await dataB.api.saveCook({ title: 'B curry', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [] });
  await dataB.flush();
  assert.deepEqual(calls, ['B:B-home-mutation-1']);
  db.close();
});

test('an in-flight mutation that finishes after account clearing does not recreate the journal', async () => {
  const { store, db } = await openSqlite();
  const started = deferred();
  const finish = deferred();
  const remote = {
    saveCook: async () => {
      started.resolve();
      return await finish.promise;
    },
    list: async () => [],
    tick: async () => { throw new Error('unused'); },
  };
  const online = { value: false };
  const data = offlineData(optionsFor({
    actor: 'C', household: 'home', store, remote, online, nextId: { value: 0 },
    sessionActor: () => 'C',
  }));
  await data.api.saveCook({ title: 'C curry', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [] });
  online.value = true;
  const flushing = data.flush();
  await started.promise;
  await clearAccountLocalData({ actor: 'C', store });
  finish.resolve('server-cook');
  await flushing;
  assert.equal(await store.read(scope('C', 'home')), null);
  db.close();
});
