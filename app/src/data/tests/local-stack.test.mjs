// Real local-Supabase integration test for app/src/data. Skipped unless SUPABASE_STATUS_ENV
// points at `supabase status -o env`. Intended for the shared QA database workflow once the
// backend PRs are merged; it exercises the actual adapter against real Auth, PostgREST, Storage,
// Edge Functions and migrations, not a fake client.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { openSqlite } from './support.mjs';
import test from 'node:test';

import { createDataService } from '../data-service.ts';
import { DataError } from '../errors.ts';

const statusFile = process.env.SUPABASE_STATUS_ENV;
const skip = !statusFile;

function readStatus(file) {
  const values = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed);
    if (!match) continue;
    let value = match[2].trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  const apiUrl = values.API_URL ?? values.SUPABASE_URL ?? values.API_EXTERNAL_URL;
  const anonKey = values.ANON_KEY ?? values.SUPABASE_ANON_KEY ?? values.PUBLISHABLE_KEY;
  const serviceKey = values.SERVICE_ROLE_KEY ?? values.SUPABASE_SERVICE_ROLE_KEY ?? values.SECRET_KEY;
  if (!apiUrl || !anonKey || !serviceKey) throw new Error('Supabase status file is missing URL or keys.');
  return { apiUrl: apiUrl.replace(/\/+$/, ''), anonKey, serviceKey };
}

function queryString(columns, filters, orders, method) {
  const params = new URLSearchParams();
  if (method !== 'DELETE' && columns) params.set('select', columns.replace(/\s+/g, ''));
  for (const { column, value } of filters.filter((filter) => filter.kind === 'eq')) {
    params.append(column, `eq.${value}`);
  }
  for (const { column, values } of filters.filter((filter) => filter.kind === 'in')) {
    params.append(column, `in.(${values.join(',')})`);
  }
  for (const [column, options] of orders) {
    params.append('order', `${column}.${options?.ascending === false ? 'desc' : 'asc'}`);
  }
  return params;
}

function createHttpClient(status, session = null) {
  const { apiUrl, anonKey } = status;
  let currentSession = session;

  async function request(path, { method = 'GET', token = currentSession?.access_token, key = anonKey, body, headers = {} } = {}) {
    const binary = body instanceof ArrayBuffer || ArrayBuffer.isView(body);
    const response = await fetch(apiUrl + path, {
      method,
      headers: {
        apikey: key,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { 'content-type': binary ? 'application/octet-stream' : 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : binary ? body : JSON.stringify(body),
    });
    const text = await response.text();
    let json = null;
    try {
      json = text === '' ? null : JSON.parse(text);
    } catch {
      json = null;
    }
    return { response, text, json };
  }

  async function rpc(name, args = {}) {
    const { response, text, json } = await request(`/rest/v1/rpc/${name}`, { method: 'POST', body: args });
    if (!response.ok) {
      return {
        data: null,
        error: {
          code: json?.code,
          message: json?.message ?? text ?? `RPC ${name} failed`,
          details: json?.details,
          status: response.status,
        },
      };
    }
    return { data: json, error: null };
  }

  function from(table) {
    const filters = [];
    let columns = '*';
    const orders = [];
    let operation = 'select';
    let single = false;

    const thenable = {
      select(value) {
        columns = value ?? '*';
        return thenable;
      },
      eq(column, value) {
        filters.push({ kind: 'eq', column, value });
        return thenable;
      },
      in(column, values) {
        filters.push({ kind: 'in', column, values: [...values] });
        return thenable;
      },
      order(column, options) {
        orders.push([column, options]);
        return thenable;
      },
      maybeSingle() {
        single = true;
        return thenable;
      },
      single() {
        single = true;
        return thenable;
      },
      delete() {
        operation = 'delete';
        return thenable;
      },
      async then(resolve, reject) {
        try {
          const params = queryString(columns, filters, orders, operation);
          const path = `/rest/v1/${table}${params.toString() ? `?${params}` : ''}`;
          const { response, text, json } = await request(path, {
            method: operation === 'delete' ? 'DELETE' : 'GET',
            headers: operation === 'delete' ? { prefer: 'return=representation' } : undefined,
          });
          if (!response.ok) {
            resolve({ data: null, error: { code: json?.code, message: json?.message ?? text, status: response.status } });
            return;
          }
          const data = Array.isArray(json) && single ? (json[0] ?? null) : json;
          resolve({ data: data ?? null, error: null });
        } catch (error) {
          reject(error);
        }
      },
    };
    return thenable;
  }

  return {
    rpc,
    from,
    storage: {
      from(bucket) {
        return {
          async createSignedUrl(path, expiresIn) {
            const { response, json } = await request(`/storage/v1/object/sign/${bucket}/${path}`, {
              method: 'POST',
              body: { expiresIn },
            });
            if (!response.ok || typeof json?.signedURL !== 'string') {
              return { data: null, error: { message: json?.message ?? 'Could not sign photo', status: response.status } };
            }
            const signedURL = json.signedURL;
            const full = signedURL.startsWith('/storage/v1/')
              ? apiUrl + signedURL
              : signedURL.startsWith('/object/')
                ? `${apiUrl}/storage/v1${signedURL}`
                : signedURL;
            return { data: { signedUrl: full }, error: null };
          },
        };
      },
    },
    functions: {
      async invoke(name, { body } = {}) {
        const { response, text, json } = await request(`/functions/v1/${name}`, { method: 'POST', body: body ?? {} });
        if (!response.ok) {
          return {
            data: null,
            error: {
              name: 'FunctionsHttpError',
              message: 'Edge Function returned a non-2xx status code',
              status: response.status,
              context: {
                status: response.status,
                json: async () => json ?? { error: 'request_failed', message: text },
              },
            },
          };
        }
        return { data: json ?? text ?? null, error: null };
      },
    },
    auth: {
      async getSession() {
        return { data: { session: currentSession }, error: null };
      },
      async signOut() {
        currentSession = null;
        return { error: null };
      },
      onAuthStateChange() {
        return { data: { subscription: { unsubscribe() {} } } };
      },
      async exchangeCodeForSession() {
        return { data: { session: currentSession }, error: null };
      },
      async signInWithOtp() {
        return { data: {}, error: null };
      },
      async signInWithIdToken() {
        return { data: { session: currentSession }, error: null };
      },
      async signInAnonymously() {
        return { data: { session: currentSession, user: currentSession?.user }, error: null };
      },
    },
    channel() {
      const channel = {
        on() {
          return channel;
        },
        subscribe() {
          return channel;
        },
        async unsubscribe() {},
      };
      return channel;
    },
  };
}

async function adminCreateUser(status, email, password, metadata) {
  const response = await fetch(`${status.apiUrl}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      apikey: status.serviceKey,
      authorization: `Bearer ${status.serviceKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      ...(metadata ? { user_metadata: metadata } : {}),
    }),
  });
  const json = await response.json();
  assert.ok(response.ok, `create user failed: ${JSON.stringify(json)}`);
  return json.user ?? json;
}

async function signIn(status, email, password) {
  const response = await fetch(`${status.apiUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: status.anonKey, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const json = await response.json();
  assert.ok(response.ok && typeof json.access_token === 'string', `sign-in failed: ${JSON.stringify(json)}`);
  return json;
}

// Minimal 1x1 JPEG with a frame header, accepted by Storage, C11's metadata stripper and its
// dimension guard.
const tinyJpeg = Buffer.from([
  0xff, 0xd8,
  0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00,
  0xff, 0xda, 0x00, 0x02, 0x0c, 0xff, 0xd9,
]);

test('real local Supabase: app/src/data exposes the complete import, cook, revise, list and privacy flows', { skip }, async () => {
  const status = readStatus(statusFile);
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const ownerEmail = `data-owner-${suffix}@example.test`;
  const ownerPassword = `qa-${suffix}-password`;
  const owner = await adminCreateUser(status, ownerEmail, ownerPassword, { full_name: 'QA Owner' });
  const session = await signIn(status, ownerEmail, ownerPassword);
  const ownerClient = createHttpClient(status, {
    access_token: session.access_token,
    user: { id: owner.id, email: ownerEmail },
  });

  const service = await createDataService({
    client: ownerClient,
    householdName: 'Home',
    readPhoto: async (uri) => ({
      base64: uri === 'file://bad.jpg' ? 'bm90IGEganBlZw==' : tinyJpeg.toString('base64'),
      mediaType: 'image/jpeg',
    }),
    photoConsent: true,
  });
  assert.equal(service.household.name, 'Home');
  assert.equal(service.household.role, 'owner');
  assert.equal(service.user.actorId, owner.id);

  const person = await service.api.savePerson({
    name: 'Nan',
    allergies: ['peanuts'],
    dislikes: [],
    loves: ['roast chicken'],
  });
  assert.ok(person.id.length > 10);
  assert.deepEqual((await service.api.people()).map((entry) => entry.name), ['Nan']);

  const recipeText = [
    'QA data soup',
    '',
    'Serves 2. 20 minutes.',
    '',
    '- 2 tsp salt',
    '- 1 onion',
    '',
    'Simmer the onion with the salt for 10 minutes.',
  ].join('\n');
  const importMutationId = randomUUID();
  const dishId = await service.api.importDish({ text: recipeText, mutationId: importMutationId });
  assert.equal(await service.api.importDish({ text: recipeText, mutationId: importMutationId }), dishId);
  const imported = await service.api.getDish(dishId);
  assert.match(imported.dish.name, /QA data soup/i);
  assert.equal(imported.version.number, 1);
  const salt = imported.version.ingredients.find((item) => /salt/i.test(item.name));
  assert.equal(salt.quantity, 2);
  assert.equal(salt.unit, 'tsp');

  const summaries = await service.dishes();
  assert.equal(summaries.some((entry) => entry.dish.id === dishId), true);
  assert.equal((await service.api.searchDishes('QA data')).some((dish) => dish.id === dishId), true);
  assert.equal((await service.versions(dishId)).length, 1);

  const pick = await service.api.tonight({ eaterIds: [person.id], mode: 'normal', exclude: [] });
  assert.equal(pick.dishId, dishId);
  assert.deepEqual(pick.missing, []);
  await assert.rejects(
    () => service.api.tonight({ eaterIds: [person.id], mode: 'normal', exclude: [dishId] }),
    (error) => error instanceof DataError && error.code === 'no_pick',
  );

  // C5 source links are validated on text/photo import paths too, not only when fetching a URL.
  const unsafeSource = await ownerClient.functions.invoke('import-recipe', {
    body: {
      householdId: service.household.id,
      text: recipeText,
      url: 'javascript:alert(1)',
    },
  });
  assert.equal(unsafeSource.error?.status, 422);
  const unsafeBody = await unsafeSource.error.context.json();
  assert.equal(unsafeBody.error, 'unsafe_url');
  const sourceUrl = 'https://recipes.example/qa-soup?utm_source=share';
  const sourced = await ownerClient.functions.invoke('import-recipe', {
    body: {
      householdId: service.household.id,
      text: recipeText,
      url: sourceUrl,
    },
  });
  assert.equal(sourced.error, null);
  const sourcedDish = await service.api.getDish(sourced.data.dishId);
  assert.equal(sourcedDish.dish.sourceUrl, sourceUrl);

  const unclear = await service.api.look({
    photoUri: 'file://bad.jpg',
    versionId: imported.version.id,
    stepId: imported.version.steps[0].id,
  });
  assert.equal(unclear.verdict, 'unclear');

  const cookId = await service.api.saveCook({
    title: 'QA data soup',
    cookedAt: '2026-12-26T19:00:00Z',
    dishId,
    versionId: imported.version.id,
    photoUrl: 'file://qa-cook.jpg',
    feedback: 'Bit salty.',
    eaterIds: [person.id],
  });
  const cooks = await service.api.cooks('2026-12');
  const savedCook = cooks.find((cook) => cook.id === cookId);
  assert.ok(savedCook);
  assert.match(String(savedCook.photoUrl), /^https?:\/\//);

  // C10 ships with AI switched off; enable it with the service key when the migration exists.
  const enableAi = await fetch(`${status.apiUrl}/rest/v1/rpc/set_ai_enabled`, {
    method: 'POST',
    headers: {
      apikey: status.serviceKey,
      authorization: `Bearer ${status.serviceKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ p_enabled: true }),
  });
  assert.ok(enableAi.ok || enableAi.status === 404, `set_ai_enabled failed: ${enableAi.status}`);

  const proposal = await service.api.propose({ cookId, feedback: 'Use 1 tsp of salt.' });
  assert.equal(proposal.changes.length, 1);
  assert.equal(proposal.changes[0].to, 1);
  const secondVersion = await service.api.acceptProposal(proposal.id, proposal.changes);
  assert.equal(secondVersion.number, 2);
  const after = await service.api.getDish(dishId);
  assert.equal(after.version.number, 2);
  assert.equal(after.previous.number, 1);
  const restored = await service.restoreVersion(dishId, imported.version.id);
  assert.equal(restored.number, 3);

  await service.api.addDishToList(dishId);
  const beforeAdd = await service.api.list();
  assert.ok(beforeAdd.some((item) => /onion/i.test(item.name)));
  const shoppingPick = await service.api.tonight({
    eaterIds: [person.id],
    mode: 'normal',
    exclude: [sourced.data.dishId],
  });
  assert.equal(shoppingPick.dishId, dishId);
  assert.ok(shoppingPick.missing.includes('onion'), `expected onion missing: ${JSON.stringify(shoppingPick.missing)}`);
  assert.ok(shoppingPick.missing.includes('salt'), `expected salt missing: ${JSON.stringify(shoppingPick.missing)}`);
  await service.api.addListItem({ name: 'Milk', amount: '2 l' });
  const withMilk = await service.api.list();
  const milk = withMilk.find((item) => item.name === 'Milk');
  assert.ok(milk);
  assert.match(milk.amount, /2 L/i);
  await service.api.tickItem(milk.id, true);
  const tickedMilk = (await service.api.list()).find((item) => item.id === milk.id);
  assert.equal(tickedMilk.ticked, true);
  assert.equal(tickedMilk.tickedByName, 'QA Owner');

  // Real PostgREST C8 manual addition, stored locally first while disconnected, then
  // reconstructed/replayed with a real persistent UUID; retry returns the same item.
  const { store, db } = await openSqlite();
  let connected = true;
  const options = {
    client: ownerClient, householdId: service.household.id,
    offline: { store, online: () => connected },
  };
  const pendingId = randomUUID();
  const addInput = { name: 'Offline QA oranges', amount: '2', mutationId: pendingId };
  let offlineService = await createDataService(options);
  connected = false;
  try {
    assert.equal(await offlineService.addListItem(addInput), pendingId);
    assert.equal((await offlineService.pending()).at(0).kind, 'add');
    offlineService.dispose();
    offlineService = await createDataService(options);
    assert.equal((await offlineService.api.list()).some((row) => row.id === pendingId), true);
    connected = true;
    await offlineService.flush();
    assert.deepEqual(await offlineService.pending(), []);
    const syncedId = await offlineService.addListItem(addInput);
    assert.notEqual(syncedId, pendingId);
    const added = (await service.api.list()).filter(({ name }) => name === addInput.name);
    assert.equal(added.length, 1);
    assert.equal(added[0].id, syncedId);
    assert.equal(added[0].amount, '2');
  } finally {
    offlineService.dispose();
    db.close();
  }

  const plan = await service.plan();
  assert.ok(plan.plan === 'free' || plan.plan === 'plus');
  assert.equal(typeof plan.aiEnabled, 'boolean');

  // C2 person removal through the member-checked RPC.
  const temporary = await service.api.savePerson({
    name: 'Temporary eater',
    allergies: [],
    dislikes: [],
    loves: [],
  });
  assert.ok(temporary.id.length > 10);
  await service.removePerson(temporary.id);
  assert.equal((await service.api.people()).some((entry) => entry.id === temporary.id), false);

  const exported = await service.exportAccount();
  assert.equal(exported.account.id, owner.id);

  let deletion = await service.deleteAccount();
  for (let attempt = 0; deletion.status === 'processing' && attempt < 5; attempt += 1) {
    deletion = await service.deleteAccount();
  }
  assert.equal(deletion.status, 'deleted');

  const signInAfterDelete = await fetch(`${status.apiUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: status.anonKey, 'content-type': 'application/json' },
    body: JSON.stringify({ email: ownerEmail, password: ownerPassword }),
  });
  assert.ok(signInAfterDelete.status >= 400 && signInAfterDelete.status < 500, 'deleted account cannot sign in');
});

test('real local Supabase: anonymous guest links an email without losing its household', { skip }, async () => {
  const status = readStatus(statusFile);
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const guestEmail = `data-guest-${suffix}@example.test`;

  const signup = await fetch(`${status.apiUrl}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: status.anonKey, 'content-type': 'application/json' },
    body: JSON.stringify({ data: {} }),
  });
  const guest = await signup.json();
  assert.ok(signup.ok, `anonymous signup failed: ${JSON.stringify(guest)}`);
  assert.equal(guest.user?.is_anonymous, true);
  assert.equal(typeof guest.access_token, 'string');

  const guestClient = createHttpClient(status, {
    access_token: guest.access_token,
    refresh_token: guest.refresh_token,
    user: { id: guest.user.id, is_anonymous: true },
  });
  const service = await createDataService({
    client: guestClient,
    householdName: 'Home',
    readPhoto: async () => ({ base64: tinyJpeg.toString('base64'), mediaType: 'image/jpeg' }),
    photoConsent: true,
  });
  const savedPerson = await service.api.savePerson({
    name: 'Guest eater',
    allergies: [],
    dislikes: [],
    loves: [],
  });

  // GoTrue's updateUser email path is what AuthService.linkEmail calls for a guest.
  const update = await fetch(`${status.apiUrl}/auth/v1/user`, {
    method: 'PUT',
    headers: {
      apikey: status.anonKey,
      authorization: `Bearer ${guest.access_token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ email: guestEmail }),
  });
  const updated = await update.json();
  assert.ok(update.ok, `guest email update failed: ${JSON.stringify(updated)}`);
  assert.equal(updated.id, guest.user.id);

  // The linked user keeps the same id, so its household and people remain readable.
  const refreshedClient = createHttpClient(status, {
    access_token: guest.access_token,
    refresh_token: guest.refresh_token,
    user: { id: guest.user.id, email: updated.email ?? guestEmail },
  });
  const linkedService = await createDataService({
    client: refreshedClient,
    householdId: service.household.id,
    readPhoto: async () => ({ base64: tinyJpeg.toString('base64'), mediaType: 'image/jpeg' }),
    photoConsent: true,
  });
  assert.equal(linkedService.user.actorId, guest.user.id);
  assert.equal((await linkedService.api.people()).some((person) => person.id === savedPerson.id), true);
  service.dispose();
  linkedService.dispose();
});
