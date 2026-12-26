// End-to-end C11 checks through a disposable local Supabase stack: real Auth, PostgREST and
// private Storage, driving the same handlers the Edge Functions use.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { supabaseRequest } from '../../functions/_shared/backend.mjs';
import { stripJpegMetadata } from '../../functions/_shared/jpeg.mjs';
import { accountDeleteHandler, accountExportHandler, photoUploadHandler } from '../../functions/_shared/privacy.mjs';

function loadStatus(file = process.env.SUPABASE_STATUS_ENV ?? process.argv[2]) {
  if (!file) throw new Error('Set SUPABASE_STATUS_ENV to the file written by `supabase status -o env`.');
  const values = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed);
    if (!match) continue;
    let value = match[2].trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"'))
        || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  const apiUrl = values.API_URL ?? values.SUPABASE_URL ?? values.API_EXTERNAL_URL;
  const anonKey = values.ANON_KEY ?? values.SUPABASE_ANON_KEY ?? values.PUBLISHABLE_KEY
    ?? values.SUPABASE_PUBLISHABLE_KEY;
  const serviceKey = values.SERVICE_ROLE_KEY ?? values.SUPABASE_SERVICE_ROLE_KEY
    ?? values.SECRET_KEY ?? values.SUPABASE_SECRET_KEY;
  if (!apiUrl || !anonKey || !serviceKey) {
    throw new Error(`Could not read local Supabase settings from ${file}. Keys found: ${Object.keys(values).join(', ')}`);
  }
  return { apiUrl: apiUrl.replace(/\/+$/, ''), anonKey, serviceKey };
}

const status = loadStatus();
const { apiUrl, anonKey, serviceKey } = status;

async function request(path, { method = 'GET', token, key = anonKey, body, rawBody, headers = {} } = {}) {
  const finalHeaders = { ...headers };
  if (key) finalHeaders.apikey = key;
  if (token) finalHeaders.authorization = `Bearer ${token}`;
  let payload;
  if (rawBody !== undefined) payload = rawBody;
  else if (body !== undefined) {
    if (!finalHeaders['content-type'] && !finalHeaders['Content-Type']) {
      finalHeaders['content-type'] = 'application/json';
    }
    payload = JSON.stringify(body);
  }
  const response = await fetch(`${apiUrl}${path}`, { method, headers: finalHeaders, body: payload });
  const text = await response.text();
  let json = null;
  try { json = text === '' ? null : JSON.parse(text); } catch { json = null; }
  return { status: response.status, ok: response.ok, text, json };
}

function rpc(name, { token, key = anonKey, body } = {}) {
  return request(`/rest/v1/rpc/${name}`, { method: 'POST', token, key, body });
}

function check(condition, message) {
  assert.ok(condition, message);
}

function expectStatus(response, allowed, label) {
  const statuses = Array.isArray(allowed) ? allowed : [allowed];
  if (!statuses.includes(response.status)) {
    throw new Error(`${label}: expected HTTP ${statuses.join(' or ')}, got ${response.status}: ${response.text.slice(0, 500)}`);
  }
}

async function createUser(email) {
  const password = `c11-${randomUUID()}`;
  const response = await request('/auth/v1/admin/users', {
    method: 'POST', key: serviceKey, token: serviceKey,
    body: { email, password, email_confirm: true },
  });
  expectStatus(response, [200, 201], `create Auth user ${email}`);
  const user = response.json?.user ?? response.json;
  check(typeof user?.id === 'string', `create user returned no id: ${response.text}`);
  return { id: user.id, email, password };
}

async function signIn(user) {
  const response = await request('/auth/v1/token?grant_type=password', {
    method: 'POST', body: { email: user.email, password: user.password },
  });
  expectStatus(response, 200, `sign in ${user.email}`);
  check(typeof response.json?.access_token === 'string', `sign in returned no token: ${response.text}`);
  return response.json.access_token;
}

function segment(marker, payload) {
  const length = payload.length + 2;
  return [0xff, marker, length >> 8, length & 0xff, ...payload];
}

function sof(width, height) {
  return segment(0xc0, [
    0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x01, 0x01, 0x11, 0x00,
  ]);
}

function gpsJpeg() {
  return Uint8Array.from([
    0xff, 0xd8,
    ...segment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01]),
    ...segment(0xe1, [...Buffer.from('Exif\0\0'), ...Buffer.from('GPSLatitude 51.5074N')]),
    ...segment(0xfe, [...Buffer.from('Taken near home')]),
    ...sof(100, 100),
    ...segment(0xda, [0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]),
    0x12, 0x34, 0xff, 0x00, 0x56,
    0xff, 0xd9,
    ...Buffer.from('Exif trailing GPS'),
  ]);
}

const db = supabaseRequest({ url: apiUrl, publicKey: anonKey, serviceKey });
const upload = photoUploadHandler(db);
const exportAccount = accountExportHandler(db, apiUrl);
const deleteAccount = accountDeleteHandler(db);

async function postJson(handler, token, body) {
  const response = await handler(new Request('https://local.test/function', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }));
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON error */ }
  return { status: response.status, headers: response.headers, text, json };
}

const alice = await createUser(`c11-alice-${randomUUID()}@example.test`);
const bob = await createUser(`c11-bob-${randomUUID()}@example.test`);
const carol = await createUser(`c11-carol-${randomUUID()}@example.test`);
const aliceToken = await signIn(alice);
const bobToken = await signIn(bob);
const carolToken = await signIn(carol);

const sharedRes = await rpc('create_household', { token: aliceToken, body: { household_name: 'C11 shared' } });
expectStatus(sharedRes, [200, 201], 'create shared household');
const sharedId = sharedRes.json;
const personalRes = await rpc('create_household', { token: aliceToken, body: { household_name: 'C11 personal' } });
expectStatus(personalRes, [200, 201], 'create personal household');
const personalId = personalRes.json;
const otherRes = await rpc('create_household', { token: carolToken, body: { household_name: 'C11 other' } });
expectStatus(otherRes, [200, 201], 'create other household');
const otherId = otherRes.json;

const inviteBob = await rpc('create_household_invite', {
  token: aliceToken, body: { household: sharedId, invite_email: bob.email },
});
expectStatus(inviteBob, [200, 201], 'invite Bob');
const acceptedBob = await rpc('accept_household_invite', {
  token: bobToken, body: { invite: inviteBob.json },
});
expectStatus(acceptedBob, 200, 'Bob joins shared household');

const personalPerson = await rpc('save_household_person', {
  token: aliceToken,
  body: {
    household: sharedId, person_name: 'Jo',
    person_allergies: ['peanuts'], person_dislikes: [], person_loves: [],
  },
});
expectStatus(personalPerson, [200, 201], 'save shared person');
const otherPerson = await rpc('save_household_person', {
  token: carolToken,
  body: {
    household: otherId, person_name: 'Outsider',
    person_allergies: [], person_dislikes: [], person_loves: [],
  },
});
expectStatus(otherPerson, [200, 201], 'save other person');

const inviteToAlice = await rpc('create_household_invite', {
  token: carolToken, body: { household: otherId, invite_email: alice.email },
});
expectStatus(inviteToAlice, [200, 201], 'invite Alice to other household');
const inviteToBob = await rpc('create_household_invite', {
  token: carolToken, body: { household: otherId, invite_email: bob.email },
});
expectStatus(inviteToBob, [200, 201], 'invite Bob to other household');

const rawJpeg = gpsJpeg();
const cleanedJpeg = stripJpegMetadata(rawJpeg);
check(rawJpeg.length > cleanedJpeg.length, 'the sample must contain removable metadata');
check(!Buffer.from(cleanedJpeg).toString('latin1').includes('GPS'), 'cleaned JPEG still contains GPS metadata');

async function uploadPhoto(token, householdId) {
  const uploadId = randomUUID();
  const response = await postJson(upload, token, {
    householdId, uploadId, jpeg: Buffer.from(rawJpeg).toString('base64'),
  });
  expectStatus(response, 200, `photo upload for ${householdId}`);
  check(typeof response.json?.objectKey === 'string', `photo upload returned no key: ${response.text}`);
  check(response.json.objectKey.startsWith(householdId + '/'), 'photo key must stay inside the household');
  return response.json.objectKey;
}

const photoAlice = await uploadPhoto(aliceToken, sharedId);
const photoBob = await uploadPhoto(bobToken, sharedId);
const photoPersonal = await uploadPhoto(aliceToken, personalId);
const photoCarol = await uploadPhoto(carolToken, otherId);

const directUpload = await request(`/storage/v1/object/household-photos/${sharedId}/direct-${randomUUID()}.jpg`, {
  method: 'POST', token: aliceToken, rawBody: rawJpeg,
  headers: { 'content-type': 'image/jpeg', 'x-upsert': 'false' },
});
check(directUpload.status >= 400 && directUpload.status < 500,
  `authenticated direct Storage upload should be denied, got ${directUpload.status}: ${directUpload.text}`);

const cleanDownload = await request(`/storage/v1/object/authenticated/household-photos/${photoAlice}`, {
  token: bobToken,
});
expectStatus(cleanDownload, 200, 'household member downloads cleaned photo');
check(cleanDownload.text.length > 0, 'cleaned photo download was empty');
const cleanBytes = Buffer.from(await (await fetch(`${apiUrl}/storage/v1/object/authenticated/household-photos/${photoAlice}`, {
  headers: { apikey: anonKey, authorization: `Bearer ${bobToken}` },
})).arrayBuffer());
assert.deepEqual(cleanBytes, Buffer.from(cleanedJpeg), 'stored photo must equal the cleaned JPEG bytes');

const nonMemberUpload = await postJson(upload, carolToken, {
  householdId: sharedId, uploadId: randomUUID(), jpeg: Buffer.from(rawJpeg).toString('base64'),
});
expectStatus(nonMemberUpload, 403, 'non-member photo upload is refused');

const badPhoto = await postJson(upload, aliceToken, {
  householdId: sharedId, uploadId: randomUUID(), jpeg: Buffer.from('not a jpeg').toString('base64'),
});
expectStatus(badPhoto, 400, 'invalid photo is refused');

const ingredients = JSON.stringify([
  { id: 'salt', name: 'Salt', quantity: 1, unit: 'tsp', estimated: false },
]);
const steps = JSON.stringify([{ id: 'cook', text: 'Cook it.' }]);

async function createRecipe(actor, household, name, photo = null) {
  const response = await rpc('create_recipe', {
    key: serviceKey, token: serviceKey,
    body: {
      actor: actor.id, household, dish_name: name, serving_count: 2, total_minutes: 10,
      ingredient_list: JSON.parse(ingredients), step_list: JSON.parse(steps), photo,
    },
  });
  expectStatus(response, [200, 201], `create recipe ${name}`);
  return response.json;
}

const sharedDishAlice = await createRecipe(alice, sharedId, 'Alice shared soup', photoAlice);
const sharedDishBob = await createRecipe(bob, sharedId, 'Bob shared salad', photoBob);
const personalDish = await createRecipe(alice, personalId, 'Alice personal toast', photoPersonal);
const otherDish = await createRecipe(carol, otherId, 'Carol other stew', photoCarol);

async function recipeVersion(token, dishId) {
  const response = await rpc('get_recipe', { token, body: { dish: dishId } });
  expectStatus(response, 200, 'read recipe version');
  return response.json.version.id;
}

const aliceSharedVersion = await recipeVersion(aliceToken, sharedDishAlice);
const bobSharedVersion = await recipeVersion(bobToken, sharedDishBob);
const alicePersonalVersion = await recipeVersion(aliceToken, personalDish);
const carolOtherVersion = await recipeVersion(carolToken, otherDish);

async function saveCook(token, body) {
  const response = await rpc('save_recipe_cook', { token, body });
  expectStatus(response, 200, 'save cook');
  return response.json;
}

const cookAlice = await saveCook(aliceToken, {
  household: sharedId, cook_title: 'Alice cook', cook_time: new Date().toISOString(),
  dish: sharedDishAlice, version: aliceSharedVersion, photo: photoAlice,
});
const cookBob = await saveCook(bobToken, {
  household: sharedId, cook_title: 'Bob cook', cook_time: new Date().toISOString(),
  dish: sharedDishBob, version: bobSharedVersion, photo: photoAlice,
});
const cookAlicePersonal = await saveCook(aliceToken, {
  household: personalId, cook_title: 'Alice personal cook', cook_time: new Date().toISOString(),
  dish: personalDish, version: alicePersonalVersion, photo: photoPersonal,
});
await saveCook(carolToken, {
  household: otherId, cook_title: 'Carol cook', cook_time: new Date().toISOString(),
  dish: otherDish, version: carolOtherVersion, photo: photoCarol,
});

const exportResponse = await postJson(exportAccount, aliceToken, {});
expectStatus(exportResponse, 200, 'export account');
assert.match(exportResponse.headers.get('content-disposition'), /attachment/);
assert.equal(exportResponse.headers.get('cache-control'), 'no-store');
const exported = exportResponse.json;
check(exported.account?.id === alice.id && exported.account?.email === alice.email, 'export account mismatch');
check('userMetadata' in exported.account, 'export missing account metadata field');
check(Array.isArray(exported.photoUploads) && exported.photoUploads.some((entry) => entry.objectKey === photoAlice),
  'export missing the caller upload ledger');
check(JSON.stringify(exported.households).includes(sharedId), 'export missing shared household');
check(JSON.stringify(exported.households).includes(personalId), 'export missing personal household');
check(!JSON.stringify(exported.households).includes(otherId), 'export leaked another household');
check(JSON.stringify(exported.dishes).includes(sharedDishAlice), 'export missing shared dish');
check(JSON.stringify(exported.dishes).includes(sharedDishBob), 'export missing other member shared dish');
check(!JSON.stringify(exported.dishes).includes(otherDish), 'export leaked another household dish');
check(JSON.stringify(exported.people).includes('Jo'), 'export missing shared person');
check(!JSON.stringify(exported.people).includes('Outsider'), 'export leaked another household person');
check(JSON.stringify(exported.cooks).includes(cookAlice), 'export missing authored cook');
check(!JSON.stringify(exported.cooks).includes(cookBob), 'export leaked another member cook');
check(JSON.stringify(exported.invites).includes(inviteToAlice.json), 'export missing invite to caller email');
check(!JSON.stringify(exported.invites).includes(inviteToBob.json), 'export leaked unrelated invite');
check(JSON.stringify(exported.photoKeys).includes(photoAlice), 'export missing household photo');
check(!JSON.stringify(exported.photoKeys).includes(photoCarol), 'export leaked another household photo');
assert.equal(exported.photos.length, exported.photoKeys.length, 'export signed URL count mismatch');
const exportedPhoto = exported.photos.find((entry) => entry.objectKey === photoAlice);
check(typeof exportedPhoto?.downloadUrl === 'string', 'export missing signed photo URL');
let signedDownload = await fetch(exportedPhoto.downloadUrl);
if (!signedDownload.ok) {
  signedDownload = await fetch(exportedPhoto.downloadUrl, { headers: { apikey: anonKey } });
}
check(signedDownload.status === 200, `download exported signed photo failed with ${signedDownload.status}`);
const signedBytes = Buffer.from(await signedDownload.arrayBuffer());
assert.deepEqual(signedBytes, Buffer.from(cleanedJpeg), 'exported photo bytes must match cleaned photo');

const carolExport = await postJson(exportAccount, carolToken, {});
expectStatus(carolExport, 200, 'export other account');
check(JSON.stringify(carolExport.json.dishes).includes(otherDish), 'other export missing its dish');
check(!JSON.stringify(carolExport.json.dishes).includes(sharedDishAlice), 'other export leaked shared dish');
check(!JSON.stringify(carolExport.json.photoKeys).includes(photoAlice), 'other export leaked shared photo');

const unauthenticatedExport = await exportAccount(new Request('https://local.test/function', {
  method: 'POST', body: '{}',
}));
assert.equal(unauthenticatedExport.status, 401, 'export must require authentication');
const directExport = await rpc('export_account_data', { token: aliceToken, body: { actor: alice.id } });
check(directExport.status >= 400 && directExport.status < 500,
  `authenticated direct export RPC should be denied, got ${directExport.status}`);

const notConfirmed = await postJson(deleteAccount, aliceToken, { confirm: false });
expectStatus(notConfirmed, 400, 'deletion requires confirmation');
const stillThere = await request('/auth/v1/user', { token: aliceToken });
expectStatus(stillThere, 200, 'unconfirmed deletion keeps the account');

const deleted = await postJson(deleteAccount, aliceToken, { confirm: true });
expectStatus(deleted, 200, 'delete account');
assert.deepEqual(deleted.json, { status: 'deleted' });

const authGone = await request(`/auth/v1/admin/users/${alice.id}`, { key: serviceKey, token: serviceKey });
expectStatus(authGone, [404, 200], 'read deleted Auth user');
if (authGone.status === 200) {
  const goneUser = authGone.json?.user ?? authGone.json;
  check(goneUser == null || Object.keys(goneUser).length === 0,
    `deleted Auth user should not be returned: ${authGone.text}`);
}
const signInGone = await request('/auth/v1/token?grant_type=password', {
  method: 'POST', body: { email: alice.email, password: alice.password },
});
check(signInGone.status >= 400 && signInGone.status < 500, 'deleted account must not sign in');

const survivorMembership = await request(
  `/rest/v1/household_members?select=household_id,role&household_id=eq.${sharedId}&user_id=eq.${bob.id}`,
  { token: bobToken },
);
expectStatus(survivorMembership, 200, 'read surviving household membership');
check(survivorMembership.json?.length === 1 && survivorMembership.json[0].role === 'owner',
  `remaining member should own the shared household: ${survivorMembership.text}`);

const personalGone = await request(`/rest/v1/households?id=eq.${personalId}&select=id`, {
  key: serviceKey, token: serviceKey,
});
expectStatus(personalGone, 200, 'read deleted personal household');
assert.deepEqual(personalGone.json, [], 'sole-member household must be removed');

const aliceCookGone = await request(`/rest/v1/cooks?id=eq.${cookAlice}&select=id`, {
  key: serviceKey, token: serviceKey,
});
expectStatus(aliceCookGone, 200, 'read deleted cook');
assert.deepEqual(aliceCookGone.json, [], 'departing user cook must be removed');

const bobCook = await request(`/rest/v1/cooks?id=eq.${cookBob}&select=photo_key,title`, {
  key: serviceKey, token: serviceKey,
});
expectStatus(bobCook, 200, 'read surviving cook');
check(bobCook.json?.length === 1 && bobCook.json[0].photo_key === null,
  `other member cook should survive without the deleted photo: ${bobCook.text}`);
const personalCookGone = await request(`/rest/v1/cooks?id=eq.${cookAlicePersonal}&select=id`, {
  key: serviceKey, token: serviceKey,
});
assert.deepEqual(personalCookGone.json, [], 'cook in retired household must be removed');

const dishesAfter = await request(
  `/rest/v1/dishes?select=id,photo_key&id=in.(${sharedDishAlice},${sharedDishBob})`,
  { key: serviceKey, token: serviceKey },
);
expectStatus(dishesAfter, 200, 'read surviving dishes');
const dishAliceRow = dishesAfter.json.find((row) => row.id === sharedDishAlice);
const dishBobRow = dishesAfter.json.find((row) => row.id === sharedDishBob);
check(dishAliceRow?.photo_key === null, 'shared dish photo reference to deleted photo must be cleared');
check(dishBobRow?.photo_key === photoBob, 'other member dish photo reference must survive');

const deletedPhoto = await request(`/storage/v1/object/authenticated/household-photos/${photoAlice}`, {
  token: bobToken,
});
check(deletedPhoto.status >= 400 && deletedPhoto.status < 500,
  `deleted photo should be gone, got ${deletedPhoto.status}`);
const sharedObjects = await request('/storage/v1/object/list/household-photos', {
  method: 'POST', key: serviceKey, token: serviceKey,
  body: { prefix: `${sharedId}/`, limit: 100, offset: 0 },
});
expectStatus(sharedObjects, 200, 'list surviving shared photos');
const sharedNames = Array.isArray(sharedObjects.json)
  ? sharedObjects.json.map((entry) => typeof entry?.name === 'string' ? entry.name : '') : [];
const aliceName = photoAlice.split('/')[1];
const bobName = photoBob.split('/')[1];
check(!sharedNames.some((name) => name === aliceName || name.endsWith('/' + aliceName)),
  'deleted photo still listed in shared household');
check(sharedNames.some((name) => name === bobName || name.endsWith('/' + bobName)),
  'surviving photo missing from shared household');
const personalObjects = await request('/storage/v1/object/list/household-photos', {
  method: 'POST', key: serviceKey, token: serviceKey,
  body: { prefix: `${personalId}/`, limit: 100, offset: 0 },
});
expectStatus(personalObjects, 200, 'list retired household photos');
assert.deepEqual(personalObjects.json, [], 'retired household photos must be removed');
const survivorPhoto = await request(`/storage/v1/object/authenticated/household-photos/${photoBob}`, {
  token: bobToken,
});
expectStatus(survivorPhoto, 200, 'other member photo survives');
const survivorBytes = Buffer.from(await (await fetch(`${apiUrl}/storage/v1/object/authenticated/household-photos/${photoBob}`, {
  headers: { apikey: anonKey, authorization: `Bearer ${bobToken}` },
})).arrayBuffer());
assert.deepEqual(survivorBytes, Buffer.from(cleanedJpeg), 'surviving photo must remain cleaned');

const inviteGone = await request(
  `/rest/v1/household_invites?id=eq.${inviteToAlice.json}&select=id`,
  { key: serviceKey, token: serviceKey },
);
expectStatus(inviteGone, 200, 'read deleted invite');
assert.deepEqual(inviteGone.json, [], 'invite addressed to deleted email must be removed');
const otherInvite = await request(
  `/rest/v1/household_invites?id=eq.${inviteToBob.json}&select=id`,
  { key: serviceKey, token: serviceKey },
);
expectStatus(otherInvite, 200, 'read surviving invite');
check(otherInvite.json?.length === 1, 'invite for another email must remain');

const carolRecipe = await rpc('get_recipe', { token: carolToken, body: { dish: otherDish } });
expectStatus(carolRecipe, 200, 'other household recipe survives');

const retryAfterComplete = await postJson(deleteAccount, aliceToken, { confirm: true });
assert.equal(retryAfterComplete.status, 401, 'a completed deletion cannot authenticate a retry');

// A deletion prepared by an interrupted request resumes and finishes from the endpoint alone.
const dave = await createUser(`c11-dave-${randomUUID()}@example.test`);
const daveToken = await signIn(dave);
const resumableRes = await rpc('create_household', { token: daveToken, body: { household_name: 'C11 resumable' } });
expectStatus(resumableRes, [200, 201], 'create resumable household');
const resumableId = resumableRes.json;
const photoDave = await uploadPhoto(daveToken, resumableId);
const prepared = await rpc('prepare_account_deletion', {
  key: serviceKey, token: serviceKey, body: { actor: dave.id },
});
expectStatus(prepared, [200, 204], 'service prepares an interrupted deletion');
const queuedDave = await request(
  `/rest/v1/rpc/account_deletion_photos`,
  { method: 'POST', key: serviceKey, token: serviceKey, body: { actor: dave.id } },
);
expectStatus(queuedDave, 200, 'read queued photos for the interrupted deletion');
check(Array.isArray(queuedDave.json) && queuedDave.json.some((row) => row.object_key === photoDave),
  `interrupted deletion should queue the account photo: ${queuedDave.text}`);
const resumed = await postJson(deleteAccount, daveToken, { confirm: true });
expectStatus(resumed, 200, 'resume deletion from the endpoint');
assert.deepEqual(resumed.json, { status: 'deleted' });
const daveSignInGone = await request('/auth/v1/token?grant_type=password', {
  method: 'POST', body: { email: dave.email, password: dave.password },
});
check(daveSignInGone.status >= 400 && daveSignInGone.status < 500, 'resumed deletion must remove Auth');
const resumableGone = await request(`/rest/v1/households?id=eq.${resumableId}&select=id`, {
  key: serviceKey, token: serviceKey,
});
expectStatus(resumableGone, 200, 'read resumed household');
assert.deepEqual(resumableGone.json, [], 'resumed deletion must remove the sole-member household');
const davePhotoGone = await request(
  `/storage/v1/object/authenticated/household-photos/${photoDave}`,
  { key: serviceKey, token: serviceKey },
);
check(davePhotoGone.status >= 400 && davePhotoGone.status < 500,
  `resumed deletion should remove the photo, got ${davePhotoGone.status}`);

console.log('C11 auth, export, metadata removal and account deletion HTTP checks passed.');
