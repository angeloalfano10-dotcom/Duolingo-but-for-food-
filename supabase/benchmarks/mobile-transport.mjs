// Mobile and transport performance benchmarks for the data layer and local engine.
// Run from a checkout root (the optimized candidate or a baseline worktree):
//   node --expose-gc supabase/benchmarks/mobile-transport.mjs [root]
// Output is one JSON object per benchmark line; pair runs with
// mobile-transport-compare.mjs. These are Node/CI measurements, not device timings.

import { registerHooks } from 'node:module';
import { performance } from 'node:perf_hooks';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
        try {
          return nextResolve(specifier + '.ts', context);
        } catch {
          // Fall through to the original resolution error.
        }
      }
      throw error;
    }
  },
});

const root = resolve(process.argv[2] ?? '.');
const moduleAt = async (relative) => await import(pathToFileURL(join(root, relative)).href);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const round = (value, digits = 3) => Number(value.toFixed(digits));

const HH = '11111111-1111-4111-8111-111111111111';
const ACTOR = '55555555-5555-4555-8555-999999999999';
const UPLOAD = '22222222-2222-4222-8222-222222222222';
const DISH = '44444444-4444-4444-8444-444444444444';
const VERSION = '33333333-3333-4333-8333-111111111111';

function emit(name, metrics, extra = {}) {
  const rounded = {};
  for (const [key, value] of Object.entries(metrics)) {
    rounded[key] = typeof value === 'number' && !Number.isInteger(value) ? round(value) : value;
  }
  console.log(JSON.stringify({ name, metrics: rounded, ...extra }));
}

function bodyByteLength(body) {
  if (body === undefined || body === null) return 0;
  if (typeof body === 'string') return Buffer.byteLength(body);
  if (body instanceof ArrayBuffer) return body.byteLength;
  if (ArrayBuffer.isView(body)) return body.byteLength;
  return Buffer.byteLength(JSON.stringify(body));
}

function uploadBodyInfo(body) {
  if (body && typeof body === 'object' && !(body instanceof ArrayBuffer) && !ArrayBuffer.isView(body)) {
    return { uploadId: typeof body.uploadId === 'string' ? body.uploadId : UPLOAD, bytes: bodyByteLength(body) };
  }
  const bytes = body instanceof ArrayBuffer
    ? new Uint8Array(body)
    : ArrayBuffer.isView(body)
      ? new Uint8Array(body.buffer, body.byteOffset, body.byteLength)
      : new Uint8Array(0);
  let first = -1;
  let second = -1;
  for (let index = 0; index < Math.min(bytes.length, 256); index += 1) {
    if (bytes[index] !== 10) continue;
    if (first < 0) first = index;
    else {
      second = index;
      break;
    }
  }
  const decoder = new TextDecoder();
  return {
    uploadId: first > 0 && second > first ? decoder.decode(bytes.subarray(first + 1, second)) : UPLOAD,
    bytes: bytes.byteLength,
  };
}

function softSegment(width, height) {
  const payload = [0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x01, 0x01, 0x11, 0x00];
  const length = payload.length + 2;
  return [0xff, 0xc0, length >> 8, length & 0xff, ...payload];
}

function syntheticJpeg(width, height, scanBytes) {
  const sof = softSegment(width, height);
  const sos = [0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00];
  const bytes = new Uint8Array(2 + sof.length + sos.length + scanBytes + 2);
  let offset = 0;
  bytes.set([0xff, 0xd8], offset);
  offset += 2;
  bytes.set(sof, offset);
  offset += sof.length;
  bytes.set(sos, offset);
  offset += sos.length;
  bytes.fill(0, offset, offset + scanBytes);
  offset += scanBytes;
  bytes.set([0xff, 0xd9], offset);
  return bytes;
}

function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

async function benchmarkPhotoTransport() {
  const { createPhotoUploader } = await moduleAt('app/src/data/photo-upload.ts');
  const { photoUploadHandler } = await moduleAt('supabase/functions/_shared/privacy.mjs');
  const jpeg = syntheticJpeg(8000, 6000, 1024 * 1024 - 200);
  const base64 = Buffer.from(jpeg).toString('base64');
  let captured = null;
  const uploader = createPhotoUploader({
    endpoint: 'https://project.example/functions/v1/photo-upload',
    householdId: HH,
    accessToken: 'access-token',
    anonKey: 'anon-key',
    readBase64: async () => base64,
    fetchImpl: async (_url, init) => {
      captured = init;
      return Response.json({ objectKey: `${HH}/${UPLOAD}.jpg` }, { status: 200 });
    },
  });
  await uploader.upload('file:///photo.jpg', UPLOAD);
  if (!captured) throw new Error('photo upload request was not captured');

  const uploads = [];
  const endpoint = photoUploadHandler({
    authenticate: async () => ({ actor: ACTOR, authorization: 'Bearer access-token' }),
    rpc: async (name, args) => {
      if (name === 'begin_private_photo') return `${HH}/${args.upload_id}.jpg`;
      if (name === 'finish_private_photo') return true;
      throw new Error('unexpected RPC ' + name);
    },
    request: async (_path, options) => { uploads.push(options.body); },
  });
  let serverMs = 0;
  const iterations = 3;
  for (let index = 0; index < iterations; index += 1) {
    const body = captured.body instanceof ArrayBuffer
      ? new Uint8Array(captured.body)
      : ArrayBuffer.isView(captured.body)
        ? new Uint8Array(captured.body.buffer, captured.body.byteOffset, captured.body.byteLength)
        : captured.body;
    const request = new Request('https://test.invalid/photo-upload', {
      method: 'POST',
      headers: { ...captured.headers },
      body,
    });
    const started = performance.now();
    const response = await endpoint(request);
    await response.json();
    const elapsed = performance.now() - started;
    if (response.status !== 200) throw new Error('photo upload failed: ' + response.status);
    if (index > 0) serverMs += elapsed;
  }
  emit('photo_upload_transport', {
    request_bytes: bodyByteLength(captured.body),
    json_baseline_bytes: Buffer.byteLength(JSON.stringify({
      householdId: HH, uploadId: UPLOAD, jpeg: base64,
    })),
    server_ms: serverMs / (iterations - 1),
    cleaned_bytes: uploads[0]?.byteLength ?? 0,
    source_bytes: jpeg.byteLength,
  });
}

async function benchmarkImportPhotoPayload() {
  const { createSupabaseApi } = await moduleAt('app/src/data/supabase-api.ts');
  const jpeg = syntheticJpeg(4000, 3000, 1024 * 1024 - 200);
  const base64 = Buffer.from(jpeg).toString('base64');
  const calls = [];
  const client = {
    rpc: async () => ({ data: null }),
    from() {
      const builder = {
        select() { return builder; },
        eq() { return builder; },
        in() { return builder; },
        order() { return builder; },
        maybeSingle: async () => ({ data: null, error: null }),
        then(resolve) { return Promise.resolve(resolve({ data: [], error: null })); },
      };
      return builder;
    },
    functions: {
      async invoke(name, { body }) {
        calls.push({ name, bytes: bodyByteLength(body) });
        if (name === 'photo-upload') {
          const info = uploadBodyInfo(body);
          return { data: { objectKey: `${HH}/${info.uploadId}.jpg` }, error: null };
        }
        if (name === 'import-recipe') return { data: { dishId: DISH }, error: null };
        return { data: {}, error: null };
      },
    },
    auth: {},
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) },
  };
  const api = createSupabaseApi({
    client,
    householdId: HH,
    readPhoto: async () => ({ base64, mediaType: 'image/jpeg' }),
    newId: () => UPLOAD,
  });
  const started = performance.now();
  await api.importDish({ photoUri: 'file:///photo.jpg' });
  const elapsed = performance.now() - started;
  const upload = calls.find((call) => call.name === 'photo-upload')?.bytes ?? 0;
  const importRequest = calls.find((call) => call.name === 'import-recipe')?.bytes ?? 0;
  emit('photo_import_payload', {
    total_request_bytes: upload + importRequest,
    photo_upload_bytes: upload,
    import_recipe_bytes: importRequest,
    source_bytes: jpeg.byteLength,
    requests: calls.length,
    elapsed_ms: elapsed,
  });
}

async function benchmarkSignedUrlCache() {
  const { createPhotoService } = await moduleAt('app/src/data/photos.ts');
  let signingCalls = 0;
  let signedKeys = 0;
  const client = {
    storage: {
      from(bucket) {
        return {
          async createSignedUrls(paths) {
            signingCalls += 1;
            signedKeys += paths.length;
            await sleep(4);
            return {
              data: paths.map((path) => ({ path, signedUrl: `/object/sign/${bucket}/${path}?token=bench` })),
              error: null,
            };
          },
          async createSignedUrl(path) {
            signingCalls += 1;
            signedKeys += 1;
            await sleep(4);
            return { data: { signedUrl: `/object/sign/${bucket}/${path}?token=bench` }, error: null };
          },
        };
      },
    },
  };
  const keys = Array.from({ length: 40 }, (_, index) => `home/photo-${index}.jpg`);
  const service = createPhotoService(client, { signedUrlSeconds: 900 });
  const started = performance.now();
  for (let index = 0; index < 3; index += 1) await service.resolveMany(keys);
  emit('signed_url_cache', {
    signing_requests: signingCalls,
    signed_keys: signedKeys,
    elapsed_ms: performance.now() - started,
  });
}

async function benchmarkSupabaseReads() {
  const { createSupabaseApi } = await moduleAt('app/src/data/supabase-api.ts');
  const { createFakeSupabase } = await moduleAt('app/src/data/tests/fake-supabase.mjs');
  const dishJson = {
    id: DISH, householdId: HH, name: 'Roast chicken', currentVersionId: VERSION, timesMade: 0,
  };
  let searchCalls = 0;
  const fake = createFakeSupabase({
    session: { access_token: 'token', user: { id: ACTOR, email: 'owner@example.test' } },
    households: [{ id: HH, name: 'Home', created_at: '2026-12-01T00:00:00Z' }],
    householdMembers: [{ household_id: HH, user_id: ACTOR, role: 'owner' }],
    dishes: [{ id: DISH, household_id: HH, name: 'Roast chicken', photo_key: null, current_version_id: VERSION }],
    recipeVersions: [{ id: VERSION, minutes: 30 }],
    rpc: {
      async search_recipe_summaries() {
        searchCalls += 1;
        await sleep(8);
        return { data: [{ dish: dishJson, cursorName: 'roast chicken', minutes: 30, photoKey: null }] };
      },
      // Older base branches (for example destination main during the consolidated PR) call the
      // pre-pagination `search_recipes` RPC plus table lookups; support both baseline shapes.
      async search_recipes() {
        searchCalls += 1;
        await sleep(8);
        return { data: [dishJson] };
      },
    },
  });
  const api = createSupabaseApi({
    client: fake.client,
    householdId: HH,
    cacheTtlMs: 60_000,
    newId: () => UPLOAD,
  });
  const started = performance.now();
  for (let index = 0; index < 3; index += 1) await api.dishes();
  const concurrent = await Promise.all(Array.from({ length: 4 }, () => api.dishes('soup')));
  emit('supabase_read_cache', {
    rpc_calls: searchCalls,
    elapsed_ms: performance.now() - started,
    result_rows: concurrent.reduce((sum, rows) => sum + rows.length, 0),
  });
}

async function benchmarkHouseholdBootstrap() {
  const { createHouseholdService } = await moduleAt('app/src/data/households.ts');
  let active = 0;
  let peak = 0;
  const client = {
    from(table) {
      const builder = {
        select() { return builder; },
        eq() { return builder; },
        order() { return builder; },
        then(resolve, reject) {
          active += 1;
          peak = Math.max(peak, active);
          return sleep(15).then(() => {
            active -= 1;
            resolve({
              data: table === 'households'
                ? [{ id: HH, name: 'Home', created_at: '2026-12-01T00:00:00Z' }]
                : [{ household_id: HH, user_id: ACTOR, role: 'owner' }],
              error: null,
            });
          }, reject);
        },
      };
      return builder;
    },
  };
  const started = performance.now();
  const households = await createHouseholdService(client, ACTOR).list();
  emit('household_bootstrap', {
    elapsed_ms: performance.now() - started,
    peak_queries: peak,
    rows: households.length,
  });
}

async function benchmarkRealtime() {
  const { createSupabaseApi } = await moduleAt('app/src/data/supabase-api.ts');
  const channels = [];
  const client = {
    rpc: async () => ({ data: null }),
    from() {
      const builder = {
        select() { return builder; },
        eq() { return builder; },
        order() { return builder; },
        then(resolve) { return Promise.resolve(resolve({ data: [], error: null })); },
      };
      return builder;
    },
    functions: { invoke: async () => ({ data: {} }) },
    auth: {},
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) },
    channel(name) {
      const entry = { name, callbacks: [], subscribed: false };
      channels.push(entry);
      const builder = {
        on(_type, _filter, callback) { entry.callbacks.push(callback); return builder; },
        subscribe() { entry.subscribed = true; return { unsubscribe: async () => {} }; },
      };
      return builder;
    },
    async removeChannel() {},
  };
  const api = createSupabaseApi({ client, householdId: HH });
  let notifications = 0;
  const unsubscribes = Array.from({ length: 5 }, () => api.subscribeList(() => { notifications += 1; }));
  const trigger = () => {
    for (const channel of channels) for (const callback of channel.callbacks) callback();
  };
  trigger();
  for (let index = 0; index < 49; index += 1) trigger();
  await sleep(70);
  const measured = notifications;
  for (const unsubscribe of unsubscribes) unsubscribe();
  emit('realtime_subscriptions', {
    channels_created: channels.length,
    listener_notifications: measured,
    listeners: 5,
    events: 50,
  });
}

async function benchmarkOfflineList() {
  const { offlineData, sqliteJournalStore } = await moduleAt('app/src/data/offline.ts');
  const db = new DatabaseSync(':memory:');
  let reads = 0;
  let writes = 0;
  const database = {
    async execAsync(statement) { db.exec(statement); },
    async getFirstAsync(statement, ...args) {
      reads += 1;
      return db.prepare(statement).get(...args) ?? null;
    },
    async getAllAsync(statement, ...args) {
      reads += 1;
      return db.prepare(statement).all(...args);
    },
    async runAsync(statement, ...args) {
      writes += 1;
      return db.prepare(statement).run(...args);
    },
  };
  const store = await sqliteJournalStore(database);
  const items = Array.from({ length: 200 }, (_, index) => ({
    item: {
      id: `item-${index}`, name: `Item ${index}`, amount: '1', aisle: 'Other',
      forDishes: [], probablyHave: false, ticked: false,
    },
    revision: 'r1',
  }));
  let remoteCalls = 0;
  const data = offlineData({
    actor: ACTOR,
    household: 'home',
    store,
    online: () => true,
    newId: () => 'm1',
    api: { cooks: async () => [], propose: async (input) => input },
    remote: {
      list: async () => {
        remoteCalls += 1;
        await sleep(5);
        return items;
      },
      saveCook: async () => 'cook',
      tick: async () => { throw new Error('unused'); },
    },
  });
  await data.api.list();
  reads = 0;
  writes = 0;
  remoteCalls = 0;
  const started = performance.now();
  const results = await Promise.all(Array.from({ length: 5 }, () => data.api.list()));
  emit('offline_list_concurrency', {
    remote_calls: remoteCalls,
    sqlite_reads: reads,
    sqlite_writes: writes,
    elapsed_ms: performance.now() - started,
    returned_lists: results.length,
    returned_rows: results[0]?.length ?? 0,
  });
  data.dispose();
  db.close();
}

async function benchmarkJournalWrites() {
  const { sqliteJournalStore } = await moduleAt('app/src/data/offline.ts');
  const directory = mkdtempSync(join(tmpdir(), 'butterthumb-bench-'));
  const path = join(directory, 'journal.db');
  const db = new DatabaseSync(path);
  try {
    const store = await sqliteJournalStore({
      execAsync: async (statement) => db.exec(statement),
      getFirstAsync: async (statement, ...args) => db.prepare(statement).get(...args) ?? null,
      getAllAsync: async (statement, ...args) => db.prepare(statement).all(...args),
      runAsync: async (statement, ...args) => db.prepare(statement).run(...args),
    });
    const scope = JSON.stringify([ACTOR, 'bench']);
    const dishes = {};
    for (let index = 0; index < 300; index += 1) {
      dishes[`dish-${index}`] = {
        dish: { id: `dish-${index}`, name: 'Supper', householdId: 'bench', timesMade: 3 },
        version: {
          id: `v-${index}`, dishId: `dish-${index}`, number: 1,
          ingredients: Array.from({ length: 8 }, (_, i) => ({ id: `i${i}`, name: `Ingredient ${i}` })),
          steps: Array.from({ length: 4 }, (_, i) => ({ id: `s${i}`, text: 'Cook it.' })),
        },
      };
    }
    await store.write(scope, 0, { queue: [], dishes, history: {}, receipts: {} });
    const started = performance.now();
    for (let index = 0; index < 30; index += 1) {
      const current = await store.read(scope, ['queue']);
      const queue = current?.journal.queue ?? [];
      queue.push({ id: `m-${index}`, kind: 'cook', attempts: 0, retryAt: 0 });
      const ok = await store.write(scope, current?.version ?? 0, { queue }, ['queue']);
      if (!ok) throw new Error('journal CAS failed');
    }
    const elapsed = performance.now() - started;
    const mode = String(db.prepare('PRAGMA journal_mode').get()?.journal_mode ?? 'unknown');
    emit('journal_sparse_writes', {
      writes_ms: elapsed,
      writes: 30,
      journal_mode: mode,
    });
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

async function benchmarkColdStartService() {
  const { createDataService } = await moduleAt('app/src/data/data-service.ts');
  const { createFakeSupabase } = await moduleAt('app/src/data/tests/fake-supabase.mjs');
  const fake = createFakeSupabase({
    session: { access_token: 'token', user: { id: ACTOR, email: 'owner@example.test' } },
    households: [{ id: HH, name: 'Home', created_at: '2026-12-01T00:00:00Z' }],
    householdMembers: [{ household_id: HH, user_id: ACTOR, role: 'owner' }],
    rpc: { async create_household() { return { data: HH }; } },
  });
  const originalGetSession = fake.client.auth.getSession.bind(fake.client.auth);
  fake.client.auth.getSession = async () => {
    await sleep(15);
    return await originalGetSession();
  };
  const db = new DatabaseSync(':memory:');
  let delayed = false;
  let journalWrites = 0;
  const database = {
    async execAsync(statement) {
      if (!delayed) {
        delayed = true;
        await sleep(15);
      }
      db.exec(statement);
    },
    async getFirstAsync(statement, ...args) {
      return db.prepare(statement).get(...args) ?? null;
    },
    async getAllAsync(statement, ...args) {
      return db.prepare(statement).all(...args);
    },
    async runAsync(statement, ...args) {
      if (/^(?:insert into|update) butterthumb_journals/i.test(statement)) journalWrites += 1;
      return db.prepare(statement).run(...args);
    },
  };
  const started = performance.now();
  const service = await createDataService({
    client: fake.client,
    householdId: HH,
    offline: { db: database, online: () => true, newId: () => UPLOAD },
  });
  const elapsed = performance.now() - started;
  const householdId = service.household.id;
  service.dispose();
  db.close();
  emit('cold_start_service', {
    startup_ms: elapsed,
    journal_writes: journalWrites,
    household: householdId === HH ? 1 : 0,
  });
}

async function benchmarkPhotoCacheEviction() {
  const { createPhotoCache } = await moduleAt('app/src/data/photo-cache.ts');
  const files = new Map();
  let manifestWrites = 0;
  const adapter = {
    baseDirectory: 'file:///docs/',
    async makeDirectory() {},
    async copy(sourceUri, destinationUri) {
      if (!files.has(sourceUri)) throw new Error('missing source photo');
      files.set(destinationUri, files.get(sourceUri));
    },
    async writeBase64(uri, base64) {
      if (uri.endsWith('.photo-cache.json')) manifestWrites += 1;
      files.set(uri, Buffer.from(base64, 'base64'));
    },
    async readBase64(uri) {
      const bytes = files.get(uri);
      if (!bytes) throw new Error('missing cached photo');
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
  const payloadBytes = 8 * 1024;
  const base64 = Buffer.alloc(payloadBytes, 0x5a).toString('base64');
  const cache = createPhotoCache({
    actor: 'bench',
    household: 'home',
    files: adapter,
    maxFiles: 30,
    maxBytes: 8 * 1024 * 1024,
    toJpeg: async () => base64,
  });
  const protectedPaths = Array.from(
    { length: 3 },
    (_, index) => cache.scopeDirectory + `protected-${index}.jpg`,
  );
  cache.setProtectedUris?.(protectedPaths);
  const iterations = 120;
  const started = performance.now();
  for (let index = 0; index < iterations; index += 1) {
    const name = index < 3 ? `protected-${index}` : `photo-${index}`;
    await cache.persist('file:///picker/photo.heic', name);
  }
  const elapsed = performance.now() - started;
  const stored = [...files.entries()].filter(([uri]) => uri.endsWith('.jpg'));
  emit('photo_cache_eviction', {
    persist_ms: elapsed,
    stored_files: stored.length,
    stored_bytes: stored.reduce((sum, [, bytes]) => sum + bytes.length, 0),
    protected_files_kept: protectedPaths.filter((uri) => files.has(uri)).length,
    manifest_writes: manifestWrites,
    iterations,
  });
}

async function benchmarkCoreEngine() {
  const { getTonightPicksFromState } = await moduleAt('app/src/core/tonightEngine.ts');
  const { detectAllergensForDish } = await moduleAt('app/src/core/allergens.ts');
  const seed = await moduleAt('app/src/core/seedData.ts');
  const input = {
    dishes: seed.SEED_DISHES,
    versions: seed.SEED_VERSIONS,
    people: seed.SEED_PEOPLE,
    kitchenProfile: seed.SEED_KITCHEN_PROFILE,
    shoppingItems: seed.SEED_SHOPPING_ITEMS,
    options: { mode: 'normal', now: new Date('2026-12-26T16:30:00Z') },
  };
  const iterations = 20;
  const started = performance.now();
  let picks = [];
  for (let index = 0; index < iterations; index += 1) picks = getTonightPicksFromState(input);
  const tonightMs = performance.now() - started;
  const digest = fnv1a(JSON.stringify(picks.map((pick) => [
    pick.dish.id, pick.matchScore, pick.missing, pick.reason,
    pick.allergens.map((alert) => [alert.allergen, alert.ingredientName, alert.personNames]),
  ])));

  const version = {
    id: 'v', dishId: 'd', number: 1, servings: 2, minutes: 10,
    ingredients: Array.from({ length: 100 }, (_, index) => ({
      id: `i${index}`,
      name: index % 5 === 0 ? 'Coconut milk' : index % 7 === 0 ? 'Satay sauce' : `Ingredient ${index}`,
      quantity: 1, unit: 'piece', estimated: false,
    })),
    steps: [{ id: 's', text: 'Cook.' }],
    createdAt: '2026-12-20T00:00:00Z',
  };
  const people = [{
    id: 'p', name: 'Sam', allergies: ['peanuts', 'dairy', 'sesame', 'egg', 'mustard'],
    dislikes: [], loves: [], isActiveTonight: true,
  }];
  const allergenIterations = 20;
  const allergenStarted = performance.now();
  let alerts = [];
  for (let index = 0; index < allergenIterations; index += 1) {
    alerts = detectAllergensForDish(version, people);
  }
  emit('core_engine', {
    tonight_ms: tonightMs,
    tonight_iterations: iterations,
    picks: picks.length,
    tonight_hash: digest,
    allergen_ms: performance.now() - allergenStarted,
    allergen_iterations: allergenIterations,
    allergen_alerts: alerts.length,
  }, { parity: { tonight_hash: digest, picks: picks.length, allergen_alerts: alerts.length } });
}

await benchmarkCoreEngine();
await benchmarkPhotoTransport();
await benchmarkPhotoCacheEviction();
await benchmarkImportPhotoPayload();
await benchmarkSignedUrlCache();
await benchmarkSupabaseReads();
await benchmarkHouseholdBootstrap();
await benchmarkRealtime();
await benchmarkOfflineList();
await benchmarkJournalWrites();
await benchmarkColdStartService();
