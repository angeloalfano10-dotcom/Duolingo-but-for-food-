// End-to-end checks through the real local Supabase services: Auth, PostgREST and Storage.
// These run against the disposable stack started by `.github/workflows/database.yml`.
// They cover the same happy paths and denials as the pgTAP tests, but through the HTTP APIs
// the app and Edge Functions actually call.

import {
  connect,
  createConfirmedUser,
  expect,
  expectStatus,
  randomUUID,
  signIn,
} from './_supabase.mjs';

const client = connect();
const { anonKey, serviceKey, request, rpc } = client;

const owner = await createConfirmedUser(client, `qa-owner-${randomUUID()}@example.com`);
const outsider = await createConfirmedUser(client, `qa-outsider-${randomUUID()}@example.com`);

const ownerToken = await signIn(client, owner.email, owner.password);
const outsiderToken = await signIn(client, outsider.email, outsider.password);

const wrongPassword = await request('/auth/v1/token?grant_type=password', {
  method: 'POST',
  body: { email: owner.email, password: `${owner.password}-wrong` },
});
expect(
  wrongPassword.status >= 400 && wrongPassword.status < 500,
  `Auth should reject a wrong password, got ${wrongPassword.status}`,
);

const homeResponse = await rpc('create_household', {
  token: ownerToken,
  body: { household_name: 'QA HTTP Home' },
});
expectStatus(homeResponse, [200, 201], 'create household A');
const homeId = homeResponse.json;
expect(typeof homeId === 'string' && homeId !== '', 'create_household returned no id');

const otherResponse = await rpc('create_household', {
  token: outsiderToken,
  body: { household_name: 'QA HTTP Elsewhere' },
});
expectStatus(otherResponse, [200, 201], 'create household B');
const otherHomeId = otherResponse.json;
expect(typeof otherHomeId === 'string' && otherHomeId !== homeId, 'second household id is distinct');

const listOwner = await request('/rest/v1/households?select=id', { token: ownerToken });
expectStatus(listOwner, 200, 'owner lists households');
expect(
  Array.isArray(listOwner.json) &&
    listOwner.json.length === 1 &&
    listOwner.json[0].id === homeId,
  `owner should only see their own household: ${listOwner.text}`,
);

const listOutsider = await request('/rest/v1/households?select=id', { token: outsiderToken });
expectStatus(listOutsider, 200, 'outsider lists households');
expect(
  Array.isArray(listOutsider.json) &&
    listOutsider.json.length === 1 &&
    listOutsider.json[0].id === otherHomeId,
  `outsider should only see their own household: ${listOutsider.text}`,
);

const savePerson = await rpc('save_household_person', {
  token: ownerToken,
  body: {
    household: homeId,
    person_name: 'Jo',
    person_allergies: ['peanuts'],
    person_dislikes: [],
    person_loves: [],
  },
});
expectStatus(savePerson, [200, 201], 'save household person');

const peopleOwner = await request('/rest/v1/people?select=name,allergies', { token: ownerToken });
expectStatus(peopleOwner, 200, 'owner reads people');
expect(
  Array.isArray(peopleOwner.json) &&
    peopleOwner.json.length === 1 &&
    peopleOwner.json[0].name === 'Jo' &&
    JSON.stringify(peopleOwner.json[0].allergies) === JSON.stringify(['peanuts']),
  `owner should read household allergies: ${peopleOwner.text}`,
);

const peopleOutsider = await request('/rest/v1/people?select=name', { token: outsiderToken });
expectStatus(peopleOutsider, 200, 'outsider reads people');
expect(
  Array.isArray(peopleOutsider.json) && peopleOutsider.json.length === 0,
  `outsider should not read another household's people: ${peopleOutsider.text}`,
);

const bucket = await request('/storage/v1/bucket/household-photos', {
  key: serviceKey,
  token: serviceKey,
});
expectStatus(bucket, 200, 'read bucket metadata');
expect(bucket.json?.public === false, `household-photos bucket must be private: ${bucket.text}`);

const photoPath = `${homeId}/qa-${randomUUID()}.jpg`;
// Minimal 1x1 JPEG accepted by the Storage API, C11's metadata stripper and dimension guard.
const sof = [0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00];
const jpeg = Buffer.from([
  0xff, 0xd8, ...sof, 0xff, 0xda, 0x00, 0x02, 0x0c, 0xff, 0xd9,
]);

let finalPhotoPath = photoPath;
const upload = await request(`/storage/v1/object/household-photos/${photoPath}`, {
  method: 'POST',
  token: ownerToken,
  rawBody: jpeg,
  headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'false' },
});
let usedSanitizedUpload = false;
if (upload.status >= 400 && upload.status < 500) {
  // C11 closes direct authenticated inserts. Use the sanitized upload endpoint when it exists
  // and assert that the old direct path is still denied.
  const sanitized = await request('/functions/v1/photo-upload', {
    method: 'POST',
    token: ownerToken,
    body: {
      householdId: homeId,
      uploadId: randomUUID(),
      jpeg: jpeg.toString('base64'),
    },
  });
  expectStatus(sanitized, 200, 'owner uploads photo through the sanitized endpoint');
  expect(
    typeof sanitized.json?.objectKey === 'string' && sanitized.json.objectKey !== '',
    `sanitized upload returned no object key: ${sanitized.text}`,
  );
  finalPhotoPath = sanitized.json.objectKey;
  usedSanitizedUpload = true;
  expect(
    upload.status >= 400 && upload.status < 500,
    `direct authenticated upload should be denied after C11, got ${upload.status}`,
  );
} else {
  expectStatus(upload, [200, 201], 'owner uploads photo');
}

if (usedSanitizedUpload) {
  const outsiderSanitized = await request('/functions/v1/photo-upload', {
    method: 'POST',
    token: outsiderToken,
    body: {
      householdId: homeId,
      uploadId: randomUUID(),
      jpeg: jpeg.toString('base64'),
    },
  });
  expect(
    outsiderSanitized.status === 403,
    `outsider sanitized upload should be forbidden, got ${outsiderSanitized.status}: ${outsiderSanitized.text}`,
  );
}

const outsiderUpload = await request(
  `/storage/v1/object/household-photos/${homeId}/outsider-${randomUUID()}.jpg`,
  {
    method: 'POST',
    token: outsiderToken,
    rawBody: jpeg,
    headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'false' },
  },
);
expect(
  outsiderUpload.status >= 400 && outsiderUpload.status < 500,
  `outsider upload should be denied, got ${outsiderUpload.status}: ${outsiderUpload.text}`,
);

const outsiderDownload = await request(
  `/storage/v1/object/authenticated/household-photos/${finalPhotoPath}`,
  { token: outsiderToken },
);
expect(
  outsiderDownload.status >= 400 && outsiderDownload.status < 500,
  `outsider download should be denied, got ${outsiderDownload.status}: ${outsiderDownload.text}`,
);

const publicDownload = await request(
  `/storage/v1/object/public/household-photos/${finalPhotoPath}`,
  { key: anonKey },
);
expect(
  publicDownload.status >= 400,
  `private bucket should not serve a public URL, got ${publicDownload.status}`,
);

const ingredientList = [{ id: 'salt', name: 'Salt', quantity: 1, unit: 'tsp', estimated: false }];
const stepList = [{ id: 'simmer', text: 'Simmer the soup gently.', timerSeconds: 600 }];

const dishResponse = await rpc('create_recipe', {
  key: serviceKey,
  token: serviceKey,
  body: {
    actor: owner.id,
    household: homeId,
    dish_name: 'QA soup',
    serving_count: 2,
    total_minutes: 20,
    ingredient_list: ingredientList,
    step_list: stepList,
    source: 'https://example.test/qa-soup',
    photo: null,
  },
});
expectStatus(dishResponse, [200, 201], 'service role create_recipe');
const dishId = dishResponse.json;
expect(typeof dishId === 'string' && dishId !== '', 'create_recipe returned no id');

const clientCreate = await rpc('create_recipe', {
  token: ownerToken,
  body: {
    actor: owner.id,
    household: homeId,
    dish_name: 'Client soup',
    serving_count: 2,
    total_minutes: 20,
    ingredient_list: ingredientList,
    step_list: stepList,
  },
});
expect(
  clientCreate.status >= 400 && clientCreate.status < 500,
  `authenticated clients must not call create_recipe, got ${clientCreate.status}`,
);

const recipeResponse = await rpc('get_recipe', { token: ownerToken, body: { dish: dishId } });
expectStatus(recipeResponse, 200, 'owner reads imported recipe');
expect(
  recipeResponse.json?.dish?.name === 'QA soup' &&
    recipeResponse.json?.dish?.sourceUrl === 'https://example.test/qa-soup' &&
    recipeResponse.json?.version?.number === 1,
  `get_recipe returned an unexpected payload: ${recipeResponse.text}`,
);

const outsiderRecipe = await rpc('get_recipe', {
  token: outsiderToken,
  body: { dish: dishId },
});
expect(
  outsiderRecipe.status >= 400 && outsiderRecipe.status < 500,
  `outsider get_recipe should be denied, got ${outsiderRecipe.status}`,
);

const mutationId = randomUUID();
const cookBody = {
  household: homeId,
  cook_title: 'QA soup',
  cook_time: '2026-12-20T18:00:00Z',
  dish: dishId,
  version: recipeResponse.json.version.id,
  mutation_id: mutationId,
};
const cookFirst = await rpc('save_recipe_cook', { token: ownerToken, body: cookBody });
expectStatus(cookFirst, 200, 'save recipe cook');
const cookId = cookFirst.json;
expect(typeof cookId === 'string' && cookId !== '', 'save_recipe_cook returned no id');

const cookRetry = await rpc('save_recipe_cook', { token: ownerToken, body: cookBody });
expectStatus(cookRetry, 200, 'retry save recipe cook');
expect(cookRetry.json === cookId, `cook retry should be idempotent: ${cookRetry.text}`);

const proposalResponse = await rpc('create_recipe_proposal', {
  key: serviceKey,
  token: serviceKey,
  body: {
    actor: owner.id,
    cook: cookId,
    expected_base: recipeResponse.json.version.id,
    edits: [{ target: 'ingredient', targetId: 'salt', field: 'quantity', from: 1, to: 0.5 }],
    explanation: 'Use less salt',
    confidence_level: 'high',
  },
});
expectStatus(proposalResponse, 200, 'service role create_recipe_proposal');
const proposalId = proposalResponse.json?.id;
expect(typeof proposalId === 'string' && proposalId !== '', 'create_recipe_proposal returned no id');

const acceptResponse = await rpc('accept_recipe_proposal', {
  token: ownerToken,
  body: { proposal: proposalId },
});
expectStatus(acceptResponse, 200, 'accept recipe proposal');
expect(
  acceptResponse.json?.number === 2 &&
    acceptResponse.json?.ingredients?.[0]?.quantity === 0.5,
  `accepted proposal did not create the edited version: ${acceptResponse.text}`,
);

const recipeAfterAccept = await rpc('get_recipe', { token: ownerToken, body: { dish: dishId } });
expectStatus(recipeAfterAccept, 200, 'read recipe after acceptance');
expect(
  recipeAfterAccept.json?.version?.number === 2 &&
    recipeAfterAccept.json?.previous?.number === 1 &&
    recipeAfterAccept.json?.previous?.ingredients?.[0]?.quantity === 1,
  `previous recipe version was not preserved: ${recipeAfterAccept.text}`,
);

const inviteResponse = await rpc('create_household_invite', {
  token: ownerToken,
  body: { household: homeId, invite_email: outsider.email },
});
expectStatus(inviteResponse, [200, 201], 'create household invite');
const inviteId = inviteResponse.json;
expect(typeof inviteId === 'string' && inviteId !== '', 'create_household_invite returned no id');

const acceptInvite = await rpc('accept_household_invite', {
  token: outsiderToken,
  body: { invite: inviteId },
});
expectStatus(acceptInvite, 200, 'accept household invite');
expect(acceptInvite.json === homeId, `accept_household_invite returned the wrong household: ${acceptInvite.text}`);

const peopleAfterJoin = await request('/rest/v1/people?select=name,allergies', {
  token: outsiderToken,
});
expectStatus(peopleAfterJoin, 200, 'joined member reads people');
expect(
  Array.isArray(peopleAfterJoin.json) &&
    peopleAfterJoin.json.length === 1 &&
    peopleAfterJoin.json[0].name === 'Jo',
  `joined member should read household people: ${peopleAfterJoin.text}`,
);

const memberDownload = await request(
  `/storage/v1/object/authenticated/household-photos/${finalPhotoPath}`,
  { token: outsiderToken },
);
expectStatus(memberDownload, 200, 'joined member downloads household photo');

const memberRecipe = await rpc('get_recipe', { token: outsiderToken, body: { dish: dishId } });
expectStatus(memberRecipe, 200, 'joined member reads recipe');

const deletePhoto = await request(`/storage/v1/object/household-photos/${finalPhotoPath}`, {
  method: 'DELETE',
  token: ownerToken,
});
expectStatus(deletePhoto, [200, 204], 'owner deletes household photo');

console.log('Auth, PostgREST and Storage HTTP checks passed.');
