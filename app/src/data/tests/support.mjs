import { DatabaseSync } from 'node:sqlite';
import { sqliteJournalStore } from '../offline.ts';

export async function openSqlite() {
  const db = new DatabaseSync(':memory:');
  const sql = [];
  const database = {
    async execAsync(statement) { sql.push(statement); db.exec(statement); },
    async getFirstAsync(statement, ...args) { return db.prepare(statement).get(...args) ?? null; },
    async getAllAsync(statement, ...args) { return db.prepare(statement).all(...args); },
    async runAsync(statement, ...args) { sql.push(statement); return db.prepare(statement).run(...args); },
  };
  const store = await sqliteJournalStore(database);
  return { db, database, store, sql };
}

export function memoryPhotoFiles() {
  const baseDirectory = 'file:///docs/';
  const files = new Map();
  const adapter = {
    baseDirectory,
    async makeDirectory() {},
    async copy(sourceUri, destinationUri) {
      if (!files.has(sourceUri)) throw new Error('Missing local photo ' + sourceUri);
      files.set(destinationUri, files.get(sourceUri));
    },
    async writeBase64(uri, base64) {
      files.set(uri, Buffer.from(base64, 'base64'));
    },
    async readBase64(uri) {
      const bytes = files.get(uri);
      if (!bytes) throw new Error('Missing cached photo ' + uri);
      return bytes.toString('base64');
    },
    async delete(uri) {
      const prefix = uri.endsWith('/') ? uri : uri + '/';
      for (const key of [...files.keys()]) {
        if (key === uri || key.startsWith(prefix)) files.delete(key);
      }
    },
    async list(directoryUri) {
      const prefix = directoryUri.endsWith('/') ? directoryUri : directoryUri + '/';
      return [...files.entries()]
        .filter(([key]) => key.startsWith(prefix) && !key.slice(prefix.length).includes('/'))
        .map(([uri, bytes]) => ({ uri, bytes: bytes.length }));
    },
    async stat(uri) {
      const bytes = files.get(uri);
      return bytes ? { uri, bytes: bytes.length } : null;
    },
  };
  return {
    adapter,
    files,
    put(uri, bytes) { files.set(uri, Buffer.from(bytes)); },
    list() { return [...files.keys()].sort(); },
  };
}

export function auditApi(dish = null) {
  const dishValue = dish ?? {
    dish: {
      id: 'dish-1', householdId: 'home', name: 'Curry', photoUrl: 'https://cdn.example/dish.jpg',
      currentVersionId: 'version-1', timesMade: 0,
    },
    version: {
      id: 'version-1', dishId: 'dish-1', number: 1, servings: 2, minutes: 20,
      ingredients: [], steps: [{ id: 'step-1', text: 'Cook it.' }], createdAt: '2026-12-20T00:00:00Z',
    },
  };
  return {
    getDish: async (id) => ({ ...dishValue, dish: { ...dishValue.dish, id } }),
    cooks: async () => [],
    propose: async (input) => input,
  };
}

export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
