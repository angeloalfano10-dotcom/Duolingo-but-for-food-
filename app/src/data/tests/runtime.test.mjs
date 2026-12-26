import assert from 'node:assert/strict';
import test from 'node:test';
import { clearAccountLocalData } from '../offline.ts';
import { createPhotoCache } from '../photo-cache.ts';
import { createOfflineRuntime, lifecycleWaker } from '../runtime.ts';
import { auditApi, memoryPhotoFiles, openSqlite } from './support.mjs';

function fakeAppState() {
  const listeners = new Set();
  return {
    addEventListener(type, listener) {
      assert.equal(type, 'change');
      listeners.add(listener);
      return { remove() { listeners.delete(listener); } };
    },
    emit(state) { for (const listener of [...listeners]) listener(state); },
    listeners,
  };
}

function fakeReconnect() {
  const listeners = new Set();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit() { for (const listener of [...listeners]) listener(); },
    listeners,
  };
}

test('lifecycle wake subscription retries on reconnect and foreground and unsubscribes cleanly', async () => {
  const appState = fakeAppState();
  const reconnect = fakeReconnect();
  const wakes = [];
  const unsubscribe = lifecycleWaker({ appState, subscribeReconnect: reconnect.subscribe })(() => wakes.push('wake'));
  appState.emit('background');
  appState.emit('active');
  reconnect.emit();
  assert.deepEqual(wakes, ['wake', 'wake']);
  assert.equal(appState.listeners.size, 1);
  assert.equal(reconnect.listeners.size, 1);
  unsubscribe();
  assert.equal(appState.listeners.size, 0);
  assert.equal(reconnect.listeners.size, 0);
  appState.emit('active');
  reconnect.emit();
  assert.deepEqual(wakes, ['wake', 'wake']);
});

test('offline runtime uses the SQLite database and syncs on reconnect and foreground', async () => {
  const { database, db, sql } = await openSqlite();
  const appState = fakeAppState();
  const reconnect = fakeReconnect();
  let online = false;
  const calls = [];
  const runtime = await createOfflineRuntime({
    actor: 'A',
    household: 'home',
    db: database,
    api: auditApi(),
    online: () => online,
    newId: () => 'mutation-' + (calls.length + 1),
    appState,
    subscribeReconnect: reconnect.subscribe,
    remote: {
      saveCook: async (_cook, id) => { calls.push(id); return 'server-' + id; },
      list: async () => [],
      tick: async () => { throw new Error('unused'); },
    },
  });
  assert.ok(sql.some((statement) => /PRAGMA secure_delete = ON/i.test(statement)));

  await runtime.api.saveCook({ title: 'Offline curry', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [] });
  assert.deepEqual(calls, []);
  online = true;
  reconnect.emit();
  await runtime.flush();
  assert.deepEqual(calls, ['mutation-1']);
  assert.deepEqual(await runtime.pending(), []);

  online = false;
  await runtime.api.saveCook({ title: 'Foreground curry', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [] });
  online = true;
  appState.emit('background');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ['mutation-1']);
  appState.emit('active');
  await runtime.flush();
  assert.deepEqual(calls, ['mutation-1', 'mutation-2']);
  assert.deepEqual(await runtime.pending(), []);

  runtime.dispose();
  assert.equal(appState.listeners.size, 0);
  assert.equal(reconnect.listeners.size, 0);
  db.close();
});

test('runtime signOut and accountDeleted clear journals, queued mutations, cached photos and listeners', async () => {
  const { database, db, store } = await openSqlite();
  const appState = fakeAppState();
  const reconnect = fakeReconnect();
  const files = memoryPhotoFiles();
  files.put('file:///picker/cook.jpg', [1, 2, 3]);
  const photos = createPhotoCache({ actor: 'A', household: 'home', files: files.adapter });
  let online = true;
  const calls = [];
  const runtime = await createOfflineRuntime({
    actor: 'A',
    household: 'home',
    db: database,
    photos,
    api: auditApi(),
    online: () => online,
    newId: () => 'A-home-mutation-1',
    appState,
    subscribeReconnect: reconnect.subscribe,
    remote: {
      saveCook: async (_cook, id) => { calls.push(id); return 'server-' + id; },
      list: async () => [],
      tick: async () => { throw new Error('unused'); },
    },
  });
  await runtime.api.getDish('dish-1');
  online = false;
  await runtime.api.saveCook({
    title: 'Curry', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [], photoUrl: 'file:///picker/cook.jpg',
  });
  assert.equal(files.files.has(photos.scopeDirectory + 'A-home-mutation-1.jpg'), true);
  assert.notEqual(await store.read(JSON.stringify(['A', 'home'])), null);

  await runtime.signOut();
  assert.equal(await store.read(JSON.stringify(['A', 'home'])), null);
  assert.deepEqual(await runtime.pending(), []);
  assert.equal(files.files.has(photos.scopeDirectory + 'A-home-mutation-1.jpg'), false);
  assert.equal(appState.listeners.size, 0);
  assert.equal(reconnect.listeners.size, 0);
  online = true;
  reconnect.emit();
  appState.emit('active');
  await runtime.flush();
  assert.deepEqual(calls, []);

  // A second account on the same database is untouched and can keep its own queue.
  const other = await createOfflineRuntime({
    actor: 'B',
    household: 'home',
    db: database,
    api: auditApi(),
    online: () => false,
    newId: () => 'B-home-mutation-1',
    remote: {
      saveCook: async (_cook, id) => { calls.push('B:' + id); return 'server-' + id; },
      list: async () => [],
      tick: async () => { throw new Error('unused'); },
    },
  });
  await other.api.saveCook({ title: 'B curry', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [] });
  await other.accountDeleted();
  assert.equal(await store.read(JSON.stringify(['B', 'home'])), null);
  assert.deepEqual(await other.pending(), []);
  db.close();
});

test('runtime dispose keeps cached data for a household change while clearAccountLocalData wipes it', async () => {
  const { database, db, store } = await openSqlite();
  const calls = [];
  let online = false;
  const runtime = await createOfflineRuntime({
    actor: 'A',
    household: 'home',
    db: database,
    api: auditApi(),
    online: () => online,
    newId: () => 'mutation-1',
    remote: {
      saveCook: async (_cook, id) => { calls.push(id); return 'server-' + id; },
      list: async () => [],
      tick: async () => { throw new Error('unused'); },
    },
  });
  await runtime.api.saveCook({ title: 'Curry', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [] });
  runtime.dispose();
  assert.notEqual(await store.read(JSON.stringify(['A', 'home'])), null);
  online = true;
  await runtime.flush();
  assert.deepEqual(calls, []);
  await clearAccountLocalData({ actor: 'A', store });
  assert.equal(await store.read(JSON.stringify(['A', 'home'])), null);
  await assert.rejects(
    createOfflineRuntime({ actor: 'A', household: 'home', api: auditApi(), online: () => true, newId: () => 'x', remote: {} }),
    /Pass the Expo SQLite database/,
  );
  db.close();
});
