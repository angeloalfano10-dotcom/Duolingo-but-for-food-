
// Real local-Supabase integration test for app/src/data. Skipped unless SUPABASE_STATUS_ENV
// points at `supabase status -o env`. Intended for the shared QA database workflow once the
// backend PRs are merged; it exercises the actual adapter against real Auth, PostgREST, Storage,
// Edge Functions and migrations, not a fake client.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { memoryPhotoFiles, openSqlite } from './support.mjs';
import test from 'node:test';

import { createDataService } from '../data-service.ts';
import { DataError } from '../errors.ts';
import { createHouseholdService } from '../households.ts';
import { createPhotoCache } from '../photo-cache.ts';
import { supabaseRequest } from '../../../../supabase/functions/_shared/backend.mjs';
import { revenueCatHandler } from '../../../../supabase/functions/_shared/revenuecat.mjs';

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
      async invoke(name, { body, headers = {} } = {}) {
        const { response, text, json } = await request(`/functions/v1/${name}`, { method: 'POST', body: body ?? {}, headers });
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

async function serviceRpc(status, name, body = {}) {
  const response = await fetch(`${status.apiUrl}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: status.serviceKey,
      authorization: `Bearer ${status.serviceKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let json = null;
  try { json = text === '' ? null : JSON.parse(text); } catch { /* error text */ }
  assert.ok(response.ok, `service RPC ${name} failed: ${response.status} ${text.slice(0, 400)}`);
  return json;
}

async function serviceRpcRaw(status, name, body = {}) {
  const response = await fetch(`${status.apiUrl}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: status.serviceKey,
      authorization: `Bearer ${status.serviceKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let json = null;
  try { json = text === '' ? null : JSON.parse(text); } catch { /* error text */ }
  return { ok: response.ok, status: response.status, text, json };
}

async function createUserAndClient(status, label, metadata) {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}-${randomUUID().slice(0, 8)}`;
  const email = `data-${label}-${suffix}@example.test`;
  const password = `qa-${suffix}-password`;
  const user = await adminCreateUser(status, email, password, metadata);
  const session = await signIn(status, email, password);
  const client = createHttpClient(status, {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    user: { id: user.id, email },
  });
  return { id: user.id, email, password, session, client };
}

const tinyPhotoReader = async () => ({
  base64: tinyJpeg.toString('base64'),
  mediaType: 'image/jpeg',
});

async function createSharingPair(status, label) {
  const owner = await createUserAndClient(status, `${label}-owner`, { full_name: `QA ${label} owner` });
  const member = await createUserAndClient(status, `${label}-member`, { full_name: `QA ${label} member` });
  const ownerService = await createDataService({
    client: owner.client,
    householdName: `QA ${label}`,
    readPhoto: tinyPhotoReader,
    photoConsent: true,
  });
  const inviteId = await ownerService.households.createInvite(ownerService.household.id, member.email);
  const memberHouseholds = createHouseholdService(member.client, member.id);
  assert.equal(await memberHouseholds.acceptInvite(inviteId), ownerService.household.id);
  const memberService = await createDataService({
    client: member.client,
    householdId: ownerService.household.id,
    readPhoto: tinyPhotoReader,
    photoConsent: true,
  });
  return { owner, member, ownerService, memberService };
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
  assert.equal(savedCook.feedback, 'Bit salty.');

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

  const proposalMutationId = randomUUID();
  const proposal = await service.api.propose({
    cookId,
    feedback: 'Use 1 tsp of salt.',
    mutationId: proposalMutationId,
  });
  assert.equal(proposal.changes.length, 1);
  assert.equal(proposal.changes[0].to, 1);
  const replayedProposal = await service.api.propose({
    cookId,
    feedback: 'Use 1 tsp of salt.',
    mutationId: proposalMutationId,
  });
  assert.equal(replayedProposal.id, proposal.id);
  assert.deepEqual(replayedProposal, proposal);
  const secondVersion = await service.api.acceptProposal(proposal.id, proposal.changes);
  assert.equal(secondVersion.number, 2);
  const after = await service.api.getDish(dishId);
  assert.equal(after.version.number, 2);
  assert.equal(after.previous.number, 1);
  const restored = await service.restoreVersion(dishId, imported.version.id);
  assert.equal(restored.number, 3);
  const versionHistory = await service.versions(dishId);
  assert.deepEqual(versionHistory.map((version) => version.number), [1, 2, 3]);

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
    loves: ['pasta'],
  });
  const guestRecipeText = [
    'Guest QA pasta',
    '',
    'Serves 2. 15 minutes.',
    '',
    '- 1 tsp salt',
    '- 1 lemon',
    '',
    'Simmer the lemon with the salt for 5 minutes.',
  ].join('\n');
  const guestDishId = await service.api.importDish({ text: guestRecipeText });
  const guestDishes = await service.dishes();
  assert.equal(guestDishes.some((entry) => entry.dish.id === guestDishId), true);
  const guestPick = await service.api.tonight({
    eaterIds: [savedPerson.id],
    mode: 'normal',
    exclude: [],
  });
  assert.equal(guestPick.dishId, guestDishId);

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
  assert.equal(linkedService.household.id, service.household.id);
  assert.equal((await linkedService.api.people()).some((person) => person.id === savedPerson.id), true);
  assert.equal((await linkedService.api.getDish(guestDishId)).dish.name, 'Guest QA pasta');
  service.dispose();
  linkedService.dispose();
});


test('real local Supabase: shared household sync, concurrent conflict resolution and outsider isolation', { skip }, async () => {
  const status = readStatus(statusFile);
  const { owner, member, ownerService, memberService } = await createSharingPair(status, 'shared');
  const outsider = await createUserAndClient(status, 'outsider', { full_name: 'QA outsider' });
  const outsiderService = await createDataService({
    client: outsider.client,
    householdName: 'QA outsider',
  });
  let ownerSqlite;
  let memberSqlite;
  try {
    const mutationId = randomUUID();
    const itemId = await ownerService.addListItem({
      name: 'Shared QA milk', amount: '2 l', mutationId,
    });
    assert.equal(typeof itemId, 'string');
    assert.equal(await ownerService.addListItem({
      name: 'Shared QA milk', amount: '2 l', mutationId,
    }), itemId);
    const memberSees = (await memberService.api.list()).find((item) => item.id === itemId);
    assert.ok(memberSees);
    assert.equal(memberSees.name, 'Shared QA milk');

    await memberService.api.tickItem(itemId, true);
    const ownerSees = (await ownerService.api.list()).find((item) => item.id === itemId);
    assert.equal(ownerSees.ticked, true);
    assert.equal(ownerSees.tickedByName, 'QA shared member');

    ownerSqlite = await openSqlite();
    memberSqlite = await openSqlite();
    let ownerOnline = true;
    let memberOnline = true;
    const ownerOffline = await createDataService({
      client: owner.client,
      householdId: ownerService.household.id,
      offline: { store: ownerSqlite.store, online: () => ownerOnline },
    });
    const memberOffline = await createDataService({
      client: member.client,
      householdId: ownerService.household.id,
      offline: { store: memberSqlite.store, online: () => memberOnline },
    });
    try {
      assert.equal((await ownerOffline.api.list()).find((item) => item.id === itemId).ticked, true);
      assert.equal((await memberOffline.api.list()).find((item) => item.id === itemId).ticked, true);
      ownerOnline = false;
      memberOnline = false;
      await ownerOffline.api.tickItem(itemId, false);
      await memberOffline.api.tickItem(itemId, false);
      ownerOnline = true;
      memberOnline = true;
      await Promise.all([ownerOffline.flush(), memberOffline.flush()]);
      const conflicts = [
        ...(await ownerOffline.pending()),
        ...(await memberOffline.pending()),
      ].filter((entry) => entry.kind === 'tick');
      assert.equal(conflicts.length, 1);
      assert.equal(conflicts[0].blocked, 'conflict');
      const resolver = (await ownerOffline.pending()).some((entry) => entry.kind === 'tick')
        ? ownerOffline
        : memberOffline;
      await resolver.resolveTick(conflicts[0].id, 'use-server');
      assert.deepEqual(await resolver.pending(), []);
      assert.equal((await ownerService.api.list()).find((item) => item.id === itemId).ticked, false);
    } finally {
      ownerOffline.dispose();
      memberOffline.dispose();
    }

    const dishId = await ownerService.api.importDish({
      text: 'Shared QA soup\n\nServes 2. 10 minutes.\n\n- 1 onion\n\nSimmer the onion for 5 minutes.',
    });
    assert.equal((await outsiderService.api.list()).some((item) => item.id === itemId), false);
    await assert.rejects(
      () => outsiderService.api.getDish(dishId),
      (error) => error instanceof DataError && error.code === 'forbidden',
    );
    await assert.rejects(
      () => outsiderService.online.tickItem(itemId, true),
      (error) => error instanceof DataError && error.code === 'forbidden',
    );
    assert.ok((await ownerService.api.list()).some((item) => item.id === itemId));
  } finally {
    ownerService.dispose();
    memberService.dispose();
    outsiderService.dispose();
    ownerSqlite?.db.close();
    memberSqlite?.db.close();
  }
});

test('real local Supabase: offline cold start queues cook, manual add and tick, then recovers idempotently', { skip }, async () => {
  const status = readStatus(statusFile);
  const user = await createUserAndClient(status, 'offline', { full_name: 'QA offline' });
  const { store, db } = await openSqlite();
  const files = memoryPhotoFiles();
  files.put('file://offline-cook.jpg', tinyJpeg);
  let connected = true;
  const baseOptions = {
    client: user.client,
    readPhoto: tinyPhotoReader,
    photoConsent: true,
    offline: {
      store,
      photos: (context) => createPhotoCache({
        actor: context.actor,
        household: context.household.id,
        files: files.adapter,
      }),
      online: () => connected,
    },
  };
  let service = await createDataService({ ...baseOptions, householdName: 'Offline QA' });
  let restarted;
  try {
    const householdId = service.household.id;
    const person = await service.api.savePerson({
      name: 'Offline eater', allergies: ['peanuts'], dislikes: [], loves: [],
    });
    const dishId = await service.api.importDish({
      text: 'Offline QA soup\n\nServes 2. 20 minutes.\n\n- 2 tsp salt\n- 1 onion\n\nSimmer the onion with the salt for 10 minutes.',
    });
    const imported = await service.api.getDish(dishId);
    await service.dishes();
    const oatsId = await service.addListItem({ name: 'Offline QA oats', amount: '1', mutationId: randomUUID() });
    await service.api.list();
    await service.api.people();
    await service.api.tonight({ eaterIds: [person.id], mode: 'normal', exclude: [] });

    connected = false;
    const queuedCookId = await service.api.saveCook({
      title: 'Offline QA soup',
      cookedAt: '2026-12-27T19:00:00Z',
      dishId,
      versionId: imported.version.id,
      photoUrl: 'file://offline-cook.jpg',
      feedback: 'Offline note.',
      eaterIds: [person.id],
    });
    const addMutationId = randomUUID();
    const addInput = { name: 'Offline QA berries', amount: '1 punnet', mutationId: addMutationId };
    assert.equal(await service.addListItem(addInput), addMutationId);
    await service.api.tickItem(oatsId, true);
    const pending = await service.pending();
    assert.deepEqual(pending.map((entry) => entry.kind).sort(), ['add', 'cook', 'tick']);
    assert.ok(pending.some((entry) => entry.id === queuedCookId));

    service.dispose();
    service = undefined;
    restarted = await createDataService({ ...baseOptions, householdId });
    assert.equal(restarted.household.id, householdId);
    assert.equal((await restarted.api.getDish(dishId)).dish.id, dishId);
    assert.equal((await restarted.api.people()).some((entry) => entry.id === person.id), true);
    assert.equal((await restarted.dishes()).some((entry) => entry.dish.id === dishId), true);
    const offlineList = await restarted.api.list();
    assert.equal(offlineList.some((item) => item.id === addMutationId), true);
    assert.equal(offlineList.find((item) => item.id === oatsId).ticked, true);
    const pendingCooks = (await restarted.api.cooks('2026-12')).filter((cook) => cook.title === 'Offline QA soup');
    assert.equal(pendingCooks.length, 1);

    connected = true;
    await restarted.flush();
    assert.deepEqual(await restarted.pending(), []);
    const syncedCooks = (await restarted.api.cooks('2026-12')).filter((cook) => cook.title === 'Offline QA soup');
    assert.equal(syncedCooks.length, 1);
    assert.match(String(syncedCooks[0].photoUrl), /^https?:\/\//);
    const syncedList = await restarted.api.list();
    const berries = syncedList.filter((item) => item.name === 'Offline QA berries');
    assert.equal(berries.length, 1);
    assert.notEqual(berries[0].id, addMutationId);
    const syncedOats = syncedList.find((item) => item.id === oatsId);
    assert.equal(syncedOats.ticked, true);
    assert.equal(syncedOats.tickedByName, 'QA offline');
    const finalAddId = await restarted.addListItem(addInput);
    assert.equal(finalAddId, berries[0].id);
    await restarted.flush();
    assert.deepEqual(await restarted.pending(), []);
    assert.equal((await restarted.api.list()).filter((item) => item.name === 'Offline QA berries').length, 1);
    assert.equal((await restarted.api.cooks('2026-12')).filter((cook) => cook.title === 'Offline QA soup').length, 1);
  } finally {
    service?.dispose();
    restarted?.dispose();
    db.close();
  }
});

test('real local Supabase: AI requests replay, enforce allowances and caps, and expose stable failures', { skip }, async () => {
  const status = readStatus(statusFile);
  await serviceRpc(status, 'set_ai_enabled', { p_enabled: true });
  await serviceRpc(status, 'set_plan_limit', {
    p_plan: 'free', p_feature: 'living_recipe', p_period: 'lifetime', p_allowance: 3,
  });
  await serviceRpc(status, 'set_plan_limit', {
    p_plan: 'free', p_feature: 'look', p_period: 'lifetime', p_allowance: 5,
  });
  const user = await createUserAndClient(status, 'ai', { full_name: 'QA ai' });
  const service = await createDataService({
    client: user.client,
    householdName: 'QA AI',
    readPhoto: tinyPhotoReader,
    photoConsent: true,
  });
  try {
    const dishIds = [];
    for (let index = 0; index < 4; index += 1) {
      dishIds.push(await service.api.importDish({
        text: `AI QA dish ${index + 1}\n\nServes 2. 10 minutes.\n\n- 2 tsp salt\n\nSimmer the salt for 5 minutes.`,
      }));
    }
    const cooks = [];
    for (const dishId of dishIds) {
      const bundle = await service.api.getDish(dishId);
      cooks.push({
        dishId,
        versionId: bundle.version.id,
        stepId: bundle.version.steps[0].id,
        cookId: await service.api.saveCook({
          title: bundle.dish.name,
          cookedAt: '2026-12-27T18:00:00Z',
          dishId,
          versionId: bundle.version.id,
          eaterIds: [],
        }),
      });
    }
    const mutationId = randomUUID();
    const first = await service.api.propose({
      cookId: cooks[0].cookId, feedback: 'Use 1 tsp of salt.', mutationId,
    });
    const replay = await service.api.propose({
      cookId: cooks[0].cookId, feedback: 'Use 1 tsp of salt.', mutationId,
    });
    assert.equal(replay.id, first.id);
    assert.deepEqual(replay, first);
    for (const index of [1, 2]) {
      await service.api.propose({
        cookId: cooks[index].cookId,
        feedback: 'Use 1 tsp of salt.',
        mutationId: randomUUID(),
      });
    }
    await assert.rejects(
      () => service.api.propose({
        cookId: cooks[3].cookId,
        feedback: 'Use 1 tsp of salt.',
        mutationId: randomUUID(),
      }),
      (error) => {
        assert.ok(error instanceof DataError);
        assert.equal(error.code, 'limit_reached');
        assert.equal(error.remoteCode, 'limit_reached');
        assert.equal(error.status, 429);
        return true;
      },
    );
    const plan = await service.plan();
    assert.equal(plan.plan, 'free');
    assert.equal(plan.limits.living_recipe.used, 3);
    assert.equal(plan.limits.living_recipe.allowance, 3);

    await serviceRpc(status, 'set_ai_enabled', { p_enabled: false });
    try {
      await assert.rejects(
        () => service.api.look({
          photoUri: 'file://tiny.jpg',
          versionId: cooks[0].versionId,
          stepId: cooks[0].stepId,
          mutationId: randomUUID(),
        }),
        (error) => {
          assert.ok(error instanceof DataError);
          assert.equal(error.code, 'ai_disabled');
          assert.equal(error.remoteCode, 'ai_unavailable');
          assert.equal(error.status, 503);
          return true;
        },
      );
    } finally {
      await serviceRpc(status, 'set_ai_enabled', { p_enabled: true });
    }
    const afterLook = await service.plan();
    assert.equal(afterLook.limits.look.used, 0);

    const model = `cap-${randomUUID().slice(0, 8)}`;
    await serviceRpc(status, 'set_ai_model_rate', {
      p_model: model, p_input_usd_per_million: 1, p_output_usd_per_million: 2,
    });
    await serviceRpc(status, 'set_ai_request_bounds', {
      p_look_max_input_tokens: 4096, p_look_max_output_tokens: 256,
      p_import_max_input_tokens: 8192, p_import_max_output_tokens: 16384,
      p_max_provider_attempts: 2,
    });
    const usageBefore = await serviceRpc(status, 'ai_spend_cap_usage');
    const dailyCap = Math.ceil((Number(usageBefore?.dailySpentUsd ?? 0) + 0.050001) * 1_000_000) / 1_000_000;
    const monthlyCap = Math.ceil((Number(usageBefore?.monthlySpentUsd ?? 0) + 0.5) * 1_000_000) / 1_000_000;
    await serviceRpc(status, 'set_ai_spend_caps', {
      p_daily_usd: dailyCap, p_monthly_usd: monthlyCap, p_request_hold_usd: 0.01,
    });
    await serviceRpc(status, 'set_plan_limit', {
      p_plan: 'free', p_feature: 'look', p_period: 'lifetime', p_allowance: null,
    });
    const race = await Promise.all(Array.from({ length: 10 }, () => serviceRpcRaw(status, 'reserve_ai_request', {
      actor: user.id,
      household: service.household.id,
      operation: 'look',
      model_name: model,
    })));
    const winners = race.filter((entry) => entry.ok);
    const denied = race.filter((entry) => !entry.ok && entry.json?.code === 'PT402'
      && /spending cap/i.test(entry.json?.message ?? ''));
    assert.equal(winners.length, 5);
    assert.equal(denied.length, 5);
    for (const winner of winners) {
      await serviceRpc(status, 'finish_ai_request', {
        request_id: winner.json, result: 'answered', tokens_in: 0, tokens_out: 0,
      });
    }
    await serviceRpc(status, 'set_ai_spend_caps', {
      p_daily_usd: 5, p_monthly_usd: 50, p_request_hold_usd: 0.01,
    });
    await serviceRpc(status, 'set_plan_limit', {
      p_plan: 'free', p_feature: 'look', p_period: 'lifetime', p_allowance: 5,
    });
  } finally {
    service.dispose();
  }
});

test('real local Supabase: account deletion clears local data while shared household data survives', { skip }, async () => {
  const status = readStatus(statusFile);
  const { owner, member, ownerService, memberService: initialMemberService } = await createSharingPair(status, 'privacy');
  const householdId = ownerService.household.id;
  const memberSqlite = await openSqlite();
  const files = memoryPhotoFiles();
  files.put('file://member-cache.jpg', tinyJpeg);
  files.put('file://member-cook.jpg', tinyJpeg);
  const photos = createPhotoCache({ actor: member.id, household: householdId, files: files.adapter });
  const cachedUri = await photos.persist('file://member-cache.jpg', 'member-photo');
  initialMemberService.dispose();
  const memberService = await createDataService({
    client: member.client,
    householdId,
    readPhoto: tinyPhotoReader,
    photoConsent: true,
    offline: { store: memberSqlite.store, photos },
  });
  try {
    const sharedPerson = await ownerService.api.savePerson({
      name: 'Shared QA person', allergies: [], dislikes: [], loves: [],
    });
    const sharedItemId = await ownerService.addListItem({ name: 'Shared QA bread', amount: '1 loaf' });
    const dishId = await ownerService.api.importDish({
      text: 'Shared QA bake\n\nServes 2. 15 minutes.\n\n- 1 tsp salt\n\nBake the salt for 5 minutes.',
    });
    const bundle = await ownerService.api.getDish(dishId);
    const ownerCookId = await ownerService.api.saveCook({
      title: 'Owner QA bake', cookedAt: '2026-12-27T18:00:00Z',
      dishId, versionId: bundle.version.id, eaterIds: [],
    });
    const memberPhotoKey = await memberService.uploadPhoto('file://member-cook.jpg');
    assert.ok(memberPhotoKey.startsWith(householdId + '/'));
    await memberService.api.savePerson({
      name: 'Member QA person', allergies: [], dislikes: [], loves: [],
    });
    await memberService.api.saveCook({
      title: 'Member QA bake', cookedAt: '2026-12-27T18:30:00Z',
      dishId, versionId: bundle.version.id, photoUrl: 'file://member-cook.jpg', eaterIds: [],
    });
    await memberService.flush();
    const memberCooks = await memberService.api.cooks('2026-12');
    const memberCook = memberCooks.find((cook) => cook.title === 'Member QA bake');
    assert.ok(memberCook);
    assert.ok(files.files.has(cachedUri));
    const exported = await memberService.exportAccount();
    assert.equal(exported.account.id, member.id);
    assert.ok(exported.households.some((entry) => entry.id === householdId));

    let deletion = await memberService.deleteAccount();
    for (let attempt = 0; deletion.status === 'processing' && attempt < 5; attempt += 1) {
      deletion = await memberService.deleteAccount();
    }
    assert.equal(deletion.status, 'deleted');
    assert.equal(memberService.runtime, null);
    assert.equal(await memberSqlite.store.read(JSON.stringify([member.id, householdId])), null);
    assert.equal(await memberSqlite.store.read(JSON.stringify([member.id, '__households__'])), null);
    assert.equal(files.files.has(cachedUri), false);

    const ownerPeople = await ownerService.api.people();
    assert.ok(ownerPeople.some((entry) => entry.id === sharedPerson.id));
    assert.ok((await ownerService.api.list()).some((item) => item.id === sharedItemId));
    assert.equal((await ownerService.households.list()).some((entry) => entry.id === householdId), true);
    assert.ok((await ownerService.api.list()).some((item) => item.id === sharedItemId));
    const ownerCooks = await ownerService.api.cooks('2026-12');
    assert.ok(ownerCooks.some((cook) => cook.id === ownerCookId));
    assert.equal(ownerCooks.some((cook) => cook.id === memberCook.id), false);
    assert.equal((await ownerService.api.getDish(dishId)).dish.id, dishId);
    const signed = await owner.client.storage.from('household-photos').createSignedUrl(memberPhotoKey, 60);
    assert.equal(signed.error !== null, true);
    const ownerExported = await ownerService.exportAccount();
    assert.equal(ownerExported.account.id, owner.id);
  } finally {
    memberService.dispose();
    ownerService.dispose();
    memberSqlite.db.close();
  }
});

test('real local Supabase: RevenueCat webhooks, entitlement expiry, household linking and sponsor deletion', { skip }, async () => {
  const status = readStatus(statusFile);
  const { owner, member, ownerService, memberService } = await createSharingPair(status, 'subs');
  const plusUser = await createUserAndClient(status, 'plus', { full_name: 'QA plus' });
  const plusService = await createDataService({
    client: plusUser.client,
    householdName: 'QA plus',
  });
  const secondHomeId = await ownerService.households.create('QA second');
  const secondHomeService = await createDataService({
    client: owner.client,
    householdId: secondHomeId,
  });
  const householdId = ownerService.household.id;
  const observed = Date.now();
  const future = new Date(observed + 86_400_000).toISOString();
  const past = new Date(observed - 60_000).toISOString();
  let ownerSnapshot = { observed: new Date(observed).toISOString(), expires: future };
  let plusSnapshot = { observed: new Date(observed).toISOString(), expires: future };
  const db = supabaseRequest({
    url: status.apiUrl,
    publicKey: status.anonKey,
    serviceKey: status.serviceKey,
  });
  const webhook = revenueCatHandler({
    db,
    bearer: 'rc-test-secret',
    apiKey: 'rc-test-api-key',
    plusId: 'plus',
    householdId: 'household',
    sandbox: false,
    fetcher: async (url) => {
      const actorId = url.split('/').pop();
      const state = actorId === plusUser.id ? plusSnapshot : ownerSnapshot;
      const isPlus = actorId === plusUser.id;
      return Response.json({
        request_date: state.observed,
        subscriber: {
          entitlements: isPlus
            ? { plus: { expires_date: state.expires, product_identifier: 'plus_month' } }
            : { household: { expires_date: state.expires, product_identifier: 'household_month' } },
          subscriptions: isPlus
            ? { plus_month: { is_sandbox: false } }
            : { household_month: { is_sandbox: false } },
        },
      });
    },
  });
  async function deliver(event) {
    const response = await webhook(new Request('https://local.test/functions/v1/revenuecat-webhook', {
      method: 'POST',
      headers: { authorization: 'rc-test-secret', 'content-type': 'application/json' },
      body: JSON.stringify({ event }),
    }));
    const body = await response.json();
    return { status: response.status, body };
  }
  try {
    const purchase = await deliver({
      type: 'INITIAL_PURCHASE', app_user_id: owner.id, original_app_user_id: owner.id,
    });
    assert.equal(purchase.status, 200);
    assert.equal(purchase.body.updated, 1);
    const ownerPlan = await ownerService.plan();
    assert.equal(ownerPlan.plan, 'plus');
    assert.ok(Date.parse(ownerPlan.householdUntil) > Date.now());
    assert.equal((await memberService.plan()).plan, 'free');

    await ownerService.linkHouseholdSubscription();
    const linkedMemberPlan = await memberService.plan();
    assert.equal(linkedMemberPlan.plan, 'plus');
    await assert.rejects(
      () => secondHomeService.linkHouseholdSubscription(),
      (error) => error instanceof DataError && error.code === 'conflict',
    );

    ownerSnapshot = { observed: new Date(observed + 1000).toISOString(), expires: future };
    const cancelled = await deliver({
      type: 'CANCELLATION', app_user_id: owner.id, original_app_user_id: owner.id,
    });
    assert.equal(cancelled.status, 200);
    assert.equal((await memberService.plan()).plan, 'plus');

    ownerSnapshot = { observed: new Date(observed + 2000).toISOString(), expires: past };
    const expired = await deliver({
      type: 'EXPIRATION', app_user_id: owner.id, original_app_user_id: owner.id,
    });
    assert.equal(expired.status, 200);
    assert.equal((await ownerService.plan()).plan, 'free');
    assert.equal((await memberService.plan()).plan, 'free');

    const plusPurchase = await deliver({
      type: 'INITIAL_PURCHASE', app_user_id: plusUser.id, original_app_user_id: plusUser.id,
    });
    assert.equal(plusPurchase.status, 200);
    assert.equal((await plusService.plan()).plan, 'plus');
    plusSnapshot = { observed: new Date(observed + 3000).toISOString(), expires: past };
    const plusExpired = await deliver({
      type: 'EXPIRATION', app_user_id: plusUser.id, original_app_user_id: plusUser.id,
    });
    assert.equal(plusExpired.status, 200);
    assert.equal((await plusService.plan()).plan, 'free');

    ownerSnapshot = { observed: new Date(observed + 4000).toISOString(), expires: future };
    const rePurchase = await deliver({
      type: 'RENEWAL', app_user_id: owner.id, original_app_user_id: owner.id,
    });
    assert.equal(rePurchase.status, 200);
    assert.equal((await memberService.plan()).plan, 'plus');
    let ownerDeletion = await ownerService.deleteAccount();
    for (let attempt = 0; ownerDeletion.status === 'processing' && attempt < 5; attempt += 1) {
      ownerDeletion = await ownerService.deleteAccount();
    }
    assert.equal(ownerDeletion.status, 'deleted');
    assert.equal((await memberService.plan()).plan, 'free');
    assert.equal((await memberService.households.list()).some((entry) => entry.id === householdId), true);
  } finally {
    ownerService.dispose();
    memberService.dispose();
    plusService.dispose();
    secondHomeService.dispose();
  }
});


test('real local Supabase: release recipe lifecycle, scaled lists, pagination, starters and shared Dishlists', { skip }, async () => {
  const status = readStatus(statusFile);
  const { ownerService, memberService } = await createSharingPair(status, 'release');
  const outsider = await createUserAndClient(status, 'release-outsider', { full_name: 'QA release outsider' });
  const outsiderService = await createDataService({
    client: outsider.client,
    householdName: 'QA release outsider',
  });

  assert.equal(await ownerService.provisionStarterRecipes(), 20);
  assert.equal(await ownerService.provisionStarterRecipes(), 0);
  const starters = await ownerService.dishes();
  assert.equal(starters.length, 20);
  assert.equal((await memberService.dishes()).length, 20);
  const chipDish = starters.find((entry) => /Crispy chickpea traybake/i.test(entry.dish.name));
  const lemonDish = starters.find((entry) => /Lemon garlic chicken thighs/i.test(entry.dish.name));
  assert.ok(chipDish);
  assert.ok(lemonDish);

  const ingredientMatches = await ownerService.api.searchDishes('aubergine');
  assert.equal(ingredientMatches.some((dish) => dish.id === chipDish.dish.id), true);

  const lemonDetail = await ownerService.api.getDish(lemonDish.dish.id);
  const edited = await ownerService.saveRecipeVersion({
    dishId: lemonDish.dish.id,
    baseVersionId: lemonDetail.version.id,
    name: lemonDetail.dish.name,
    servings: lemonDetail.version.servings,
    minutes: lemonDetail.version.minutes + 5,
    ingredients: lemonDetail.version.ingredients,
    steps: lemonDetail.version.steps,
    reason: 'QA edit',
  });
  assert.equal(edited.number, 2);
  await assert.rejects(
    () => ownerService.saveRecipeVersion({
      dishId: lemonDish.dish.id,
      baseVersionId: lemonDetail.version.id,
      name: lemonDetail.dish.name,
      servings: lemonDetail.version.servings,
      minutes: lemonDetail.version.minutes + 1,
      ingredients: lemonDetail.version.ingredients,
      steps: lemonDetail.version.steps,
    }),
    (error) => error instanceof DataError && error.code === 'conflict',
  );

  const memberDetail = await memberService.api.getDish(lemonDish.dish.id);
  const memberEdit = await memberService.saveRecipeVersion({
    dishId: lemonDish.dish.id,
    baseVersionId: memberDetail.version.id,
    name: memberDetail.dish.name,
    servings: memberDetail.version.servings,
    minutes: memberDetail.version.minutes + 2,
    ingredients: memberDetail.version.ingredients,
    steps: memberDetail.version.steps,
    reason: 'QA member edit',
  });
  assert.equal(memberEdit.number, 3);
  await assert.rejects(
    () => outsiderService.saveRecipeVersion({
      dishId: lemonDish.dish.id,
      baseVersionId: memberEdit.id,
      name: memberDetail.dish.name,
      servings: memberDetail.version.servings,
      minutes: memberDetail.version.minutes,
      ingredients: memberDetail.version.ingredients,
      steps: memberDetail.version.steps,
    }),
    (error) => error instanceof DataError && error.code === 'forbidden',
  );
  await assert.rejects(
    () => memberService.deleteRecipe(lemonDish.dish.id),
    (error) => error instanceof DataError && error.code === 'forbidden',
  );
  await ownerService.deleteRecipe(lemonDish.dish.id);
  const deletedDetail = await ownerService.api.getDish(lemonDish.dish.id);
  assert.ok(deletedDetail.dish.deletedAt);
  assert.equal((await ownerService.versions(lemonDish.dish.id)).length, 3);
  const afterDelete = await ownerService.api.searchDishes('Lemon garlic chicken thighs');
  assert.equal(afterDelete.some((dish) => dish.id === lemonDish.dish.id), false);

  await ownerService.addDishToList(chipDish.dish.id, 2);
  let list = await ownerService.api.list();
  const chickpeas = list.find((item) => /Chickpeas/i.test(item.name));
  assert.ok(chickpeas);
  assert.equal(chickpeas.amount, '960 g');
  await ownerService.addDishToList(chipDish.dish.id, 0.5);
  list = await ownerService.api.list();
  const scaled = list.find((item) => /Chickpeas/i.test(item.name));
  assert.ok(scaled);
  assert.equal(scaled.amount, '240 g');
  await ownerService.api.tickItem(scaled.id, true);
  assert.ok((await ownerService.clearCheckedShopping()) >= 1);
  list = await ownerService.api.list();
  assert.equal(list.some((item) => item.id === scaled.id), false);
  assert.ok(list.length > 0);

  const dishlist = await ownerService.createDishlist('QA Favourites');
  assert.equal(dishlist.name, 'QA Favourites');
  assert.equal((await memberService.listDishlists()).some((entry) => entry.id === dishlist.id), true);
  await memberService.setDishlistDish(dishlist.id, chipDish.dish.id, true);
  const synced = await ownerService.listDishlists();
  assert.deepEqual(synced.find((entry) => entry.id === dishlist.id)?.dishIds, [chipDish.dish.id]);
  await assert.rejects(
    () => outsiderService.setDishlistDish(dishlist.id, chipDish.dish.id, true),
    (error) => error instanceof DataError && error.code === 'forbidden',
  );
  await memberService.deleteDishlist(dishlist.id);
  assert.equal((await ownerService.listDishlists()).some((entry) => entry.id === dishlist.id), false);

  for (const cookedAt of ['2024-01-01T08:00:00Z', '2024-02-01T08:00:00Z', '2024-03-01T08:00:00Z']) {
    await ownerService.api.saveCook({
      title: 'Crispy chickpea traybake',
      cookedAt,
      dishId: chipDish.dish.id,
      versionId: chipDish.dish.currentVersionId,
      eaterIds: [],
    });
  }
  const page1 = await ownerService.cookHistoryPage({ pageSize: 2 });
  assert.equal(page1.length, 2);
  const oldest = page1[page1.length - 1];
  const page2 = await ownerService.cookHistoryPage({ beforeAt: oldest.cookedAt, beforeId: oldest.id, pageSize: 2 });
  assert.ok(page2.length >= 1);
  assert.equal(page2.some((cook) => page1.some((entry) => entry.id === cook.id)), false);
  await assert.rejects(
    () => outsiderService.cookHistoryPage(),
    (error) => error instanceof DataError && error.code === 'forbidden',
  );
});
