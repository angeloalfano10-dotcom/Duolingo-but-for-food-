// End-to-end check for the C4 propose Edge Function against the real local Supabase stack.
// It proves the function loads in the Edge Runtime, reads the caller's cook/recipe through RLS,
// writes a grounded proposal through C3, and preserves the old version when accepted.

import {
  connect,
  createConfirmedUser,
  expect,
  expectStatus,
  randomUUID,
  signIn,
} from './_supabase.mjs';

const client = connect();
const { serviceKey, request, rpc } = client;

const owner = await createConfirmedUser(client, `qa-propose-owner-${randomUUID()}@example.com`);
const outsider = await createConfirmedUser(client, `qa-propose-outsider-${randomUUID()}@example.com`);
const ownerToken = await signIn(client, owner.email, owner.password);
const outsiderToken = await signIn(client, outsider.email, outsider.password);

const homeResponse = await rpc('create_household', {
  token: ownerToken,
  body: { household_name: 'QA Propose Home' },
});
expectStatus(homeResponse, [200, 201], 'create household for propose');
const homeId = homeResponse.json;

const otherResponse = await rpc('create_household', {
  token: outsiderToken,
  body: { household_name: 'QA Propose Elsewhere' },
});
expectStatus(otherResponse, [200, 201], 'create outsider household for propose');

const ingredientList = [
  { id: 'salt', name: 'Salt', quantity: 2, unit: 'tsp', estimated: false },
];
const stepList = [
  { id: 'roast', text: 'Roast the chicken.', timerSeconds: 3600, safetyNote: 'Reach 74°C.' },
];

const dishResponse = await rpc('create_recipe', {
  key: serviceKey,
  token: serviceKey,
  body: {
    actor: owner.id,
    household: homeId,
    dish_name: 'QA Roast Chicken',
    serving_count: 4,
    total_minutes: 60,
    ingredient_list: ingredientList,
    step_list: stepList,
    source: 'https://example.test/qa-roast',
    photo: null,
  },
});
expectStatus(dishResponse, [200, 201], 'service role create_recipe for propose');
const dishId = dishResponse.json;

const recipe = await rpc('get_recipe', { token: ownerToken, body: { dish: dishId } });
expectStatus(recipe, 200, 'owner reads recipe for propose');
const versionId = recipe.json?.version?.id;
expect(typeof versionId === 'string', `recipe version missing: ${recipe.text}`);

const cookResponse = await rpc('save_recipe_cook', {
  token: ownerToken,
  body: {
    household: homeId,
    cook_title: 'QA Roast Chicken',
    cook_time: '2026-12-26T18:00:00Z',
    dish: dishId,
    version: versionId,
    mutation_id: randomUUID(),
  },
});
expectStatus(cookResponse, 200, 'owner saves cook for propose');
const cookId = cookResponse.json;
expect(typeof cookId === 'string' && cookId !== '', 'save_recipe_cook returned no id');

// C10's propose path is metered and ships with AI disabled. Enable it only when the RPC exists;
// local-rules needs no model rate.
const enableAi = await rpc('set_ai_enabled', {
  key: serviceKey,
  token: serviceKey,
  body: { p_enabled: true },
});
if (!['PGRST202', 'PGRST205'].includes(enableAi.json?.code ?? '') && enableAi.status !== 404) {
  expectStatus(enableAi, [200, 204], 'enable AI switch for propose probe');
}

const functionPath = '/functions/v1/propose';

const unauthorized = await request(functionPath, {
  method: 'POST',
  body: { cookId, feedback: 'Use 1 tsp of salt.' },
});
expectStatus(unauthorized, 401, 'propose requires a bearer token');

const malformed = await request(functionPath, {
  method: 'POST',
  token: ownerToken,
  rawBody: '{',
  headers: { 'Content-Type': 'application/json' },
});
expectStatus(malformed, 400, 'propose rejects malformed JSON');

const badCook = await request(functionPath, {
  method: 'POST',
  token: ownerToken,
  body: { cookId: 'not-a-uuid', feedback: 'Use less salt.' },
});
expectStatus(badCook, 400, 'propose rejects a bad cook id');

const outsiderCook = await request(functionPath, {
  method: 'POST',
  token: outsiderToken,
  body: { cookId, feedback: 'Use less salt.' },
});
expectStatus(outsiderCook, 404, 'outsider cannot propose on another household cook');

const proposed = await request(functionPath, {
  method: 'POST',
  token: ownerToken,
  body: { cookId, feedback: 'Use 1 tsp of salt.' },
});
expectStatus(proposed, 200, 'owner gets a grounded proposal');
const proposalId = proposed.json?.id;
expect(typeof proposalId === 'string' && proposalId !== '', `propose returned no id: ${proposed.text}`);
expect(
  Array.isArray(proposed.json?.changes) &&
    proposed.json.changes.length === 1 &&
    proposed.json.changes[0].targetId === 'salt' &&
    proposed.json.changes[0].from === 2 &&
    proposed.json.changes[0].to === 1,
  `propose returned unexpected changes: ${proposed.text}`,
);

const accepted = await rpc('accept_recipe_proposal', {
  token: ownerToken,
  body: { proposal: proposalId },
});
expectStatus(accepted, 200, 'owner accepts proposal');
expect(
  accepted.json?.number === 2 && accepted.json?.ingredients?.[0]?.quantity === 1,
  `accepted proposal did not create version 2: ${accepted.text}`,
);

const after = await rpc('get_recipe', { token: ownerToken, body: { dish: dishId } });
expectStatus(after, 200, 'owner reads recipe after accepting proposal');
expect(
  after.json?.version?.number === 2 &&
    after.json?.previous?.number === 1 &&
    after.json?.previous?.ingredients?.[0]?.quantity === 2,
  `original version was not preserved: ${after.text}`,
);

const stale = await request(functionPath, {
  method: 'POST',
  token: ownerToken,
  body: { cookId, feedback: 'Use 1.5 tsp of salt.' },
});
expectStatus(stale, 409, 'propose rejects a cook pinned to an old version');

console.log('C4 propose Edge Function checks passed.');
