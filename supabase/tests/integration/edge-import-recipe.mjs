// Runtime check for the import-recipe Edge Function against the local Supabase stack.
// Run only when `supabase/functions/import-recipe/index.ts` exists; static Deno type-checking
// lives in the shared `edge` CI job, while this proves the function actually loads and saves.

import {
  connect,
  createConfirmedUser,
  expect,
  expectStatus,
  randomUUID,
  signIn,
} from './_supabase.mjs';

const client = connect();
const { request, rpc } = client;

const owner = await createConfirmedUser(client, `qa-edge-owner-${randomUUID()}@example.com`);
const outsider = await createConfirmedUser(client, `qa-edge-outsider-${randomUUID()}@example.com`);
const ownerToken = await signIn(client, owner.email, owner.password);
const outsiderToken = await signIn(client, outsider.email, outsider.password);

const homeResponse = await rpc('create_household', {
  token: ownerToken,
  body: { household_name: 'QA Edge Home' },
});
expectStatus(homeResponse, [200, 201], 'create household for edge import');
const homeId = homeResponse.json;

const otherResponse = await rpc('create_household', {
  token: outsiderToken,
  body: { household_name: 'QA Edge Elsewhere' },
});
expectStatus(otherResponse, [200, 201], 'create outsider household');

const functionPath = '/functions/v1/import-recipe';

const unauthorized = await request(functionPath, {
  method: 'POST',
  body: { householdId: homeId, text: 'Tomato soup' },
});
expectStatus(unauthorized, 401, 'import-recipe requires a bearer token');

const malformed = await request(functionPath, {
  method: 'POST',
  token: ownerToken,
  rawBody: '{',
  headers: { 'Content-Type': 'application/json' },
});
expectStatus(malformed, 400, 'malformed JSON is rejected');

const missingHousehold = await request(functionPath, {
  method: 'POST',
  token: ownerToken,
  body: { text: 'Tomato soup' },
});
expectStatus(missingHousehold, 400, 'missing householdId is rejected');

const badText = await request(functionPath, {
  method: 'POST',
  token: ownerToken,
  body: { householdId: homeId, text: 123 },
});
expectStatus(badText, 400, 'non-string recipe text is rejected');

const unreadable = await request(functionPath, {
  method: 'POST',
  token: ownerToken,
  body: { householdId: homeId, text: '' },
});
expectStatus(unreadable, 422, 'unreadable recipe text returns 422');
expect(
  unreadable.json?.error === 'importUnreadable',
  `unreadable import returned the wrong error: ${unreadable.text}`,
);

const recipeText = [
  'QA edge tomato soup',
  '',
  'Serves 2. 20 minutes.',
  '',
  '- 2 tomatoes',
  '- 1 tsp salt',
  '',
  'Simmer the tomatoes gently for 10 minutes.',
].join('\n');

const imported = await request(functionPath, {
  method: 'POST',
  token: ownerToken,
  body: { householdId: homeId, text: recipeText },
});
expectStatus(imported, 200, 'import-recipe saves a pasted recipe');
expect(
  typeof imported.json?.dishId === 'string' &&
    imported.json.dishId !== '' &&
    typeof imported.json?.draft?.name === 'string',
  `import-recipe returned an unexpected response: ${imported.text}`,
);

const recipe = await rpc('get_recipe', {
  token: ownerToken,
  body: { dish: imported.json.dishId },
});
expectStatus(recipe, 200, 'owner reads recipe created by edge function');
expect(
  String(recipe.json?.dish?.name ?? '').toLowerCase().includes('tomato soup'),
  `imported dish name is unexpected: ${recipe.text}`,
);

const outsiderImport = await request(functionPath, {
  method: 'POST',
  token: outsiderToken,
  body: { householdId: homeId, text: recipeText },
});
expectStatus(outsiderImport, [400, 403], 'non-member cannot import into another household');
expect(
  typeof outsiderImport.json === 'object' &&
    outsiderImport.json !== null &&
    typeof outsiderImport.json.error === 'string' &&
    outsiderImport.json.dishId === undefined,
  `non-member import returned an unexpected response: ${outsiderImport.text}`,
);

const idempotentMutation = randomUUID();
const idempotentBody = { householdId: homeId, text: recipeText, mutationId: idempotentMutation };
const importedOnce = await request(functionPath, {
  method: 'POST',
  token: ownerToken,
  body: idempotentBody,
});
expectStatus(importedOnce, 200, 'import-recipe saves a recipe with a mutationId');
expect(
  typeof importedOnce.json?.dishId === 'string' && importedOnce.json.dishId !== '',
  `idempotent import returned no dish: ${importedOnce.text}`,
);
const importedReplay = await request(functionPath, {
  method: 'POST',
  token: ownerToken,
  body: idempotentBody,
});
expectStatus(importedReplay, 200, 'import-recipe replays the same mutationId');
expect(
  importedReplay.json?.dishId === importedOnce.json?.dishId &&
    importedReplay.json?.draft?.name === importedOnce.json?.draft?.name,
  `replayed import should return the original dish and draft: ${importedReplay.text}`,
);
const badMutation = await request(functionPath, {
  method: 'POST',
  token: ownerToken,
  body: { householdId: homeId, text: recipeText, mutationId: 'not-a-uuid' },
});
expectStatus(badMutation, 400, 'import-recipe rejects a malformed mutationId');

const photoUploadId = randomUUID();
const foreignPhotoKey = `${otherResponse.json}/${photoUploadId}.jpg`;
const foreignPhoto = await request(functionPath, {
  method: 'POST',
  token: ownerToken,
  body: { householdId: homeId, text: recipeText, photoKey: foreignPhotoKey },
});
expectStatus(foreignPhoto, 422, 'another household photo key is rejected before provider setup');
expect(
  foreignPhoto.json?.error === 'photo_unreadable',
  `foreign photo key returned the wrong error: ${foreignPhoto.text}`,
);
const malformedPhoto = await request(functionPath, {
  method: 'POST',
  token: ownerToken,
  body: { householdId: homeId, text: recipeText, photoKey: `not-a-key-${photoUploadId}.jpg` },
});
expectStatus(malformedPhoto, 422, 'a malformed photo key is rejected');
const outsiderPhoto = await request(functionPath, {
  method: 'POST',
  token: outsiderToken,
  body: { householdId: homeId, text: recipeText, photoKey: `${homeId}/${photoUploadId}.jpg` },
});
expectStatus(outsiderPhoto, 403, 'a non-member is rejected before any stored photo download');

console.log('import-recipe Edge Function runtime checks passed.');
