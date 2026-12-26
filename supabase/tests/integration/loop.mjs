// Stage 2 integrated loop check: import a recipe through the C5 Edge Function, save a cook,
// ask C4's propose Edge Function for a small change, accept it, and verify version 2 exists while
// version 1 is untouched. Runs only when both Edge Functions are present on the branch.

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

const owner = await createConfirmedUser(client, `qa-loop-owner-${randomUUID()}@example.com`);
const ownerToken = await signIn(client, owner.email, owner.password);

const homeResponse = await rpc('create_household', {
  token: ownerToken,
  body: { household_name: 'QA Loop Home' },
});
expectStatus(homeResponse, [200, 201], 'create household for loop');
const homeId = homeResponse.json;

const recipeText = [
  'QA loop soup',
  '',
  'Serves 2. 20 minutes.',
  '',
  '- 2 tsp salt',
  '- 1 onion',
  '',
  'Simmer the onions with the salt for 10 minutes.',
].join('\n');

const imported = await request('/functions/v1/import-recipe', {
  method: 'POST',
  token: ownerToken,
  body: { householdId: homeId, text: recipeText },
});
expectStatus(imported, 200, 'C5 import-recipe saves the recipe');
const dishId = imported.json?.dishId;
expect(typeof dishId === 'string' && dishId !== '', `import returned no dish id: ${imported.text}`);

const recipe = await rpc('get_recipe', { token: ownerToken, body: { dish: dishId } });
expectStatus(recipe, 200, 'read version 1 after import');
const first = recipe.json?.version;
expect(first?.number === 1, `import did not create version 1: ${recipe.text}`);
const salt = first?.ingredients?.find((item) => /salt/i.test(item.name ?? ''));
expect(salt && salt.quantity === 2 && salt.unit === 'tsp', `imported salt is unexpected: ${recipe.text}`);
const versionId = first.id;

const cookResponse = await rpc('save_recipe_cook', {
  token: ownerToken,
  body: {
    household: homeId,
    cook_title: 'QA loop soup',
    cook_time: '2026-12-26T19:00:00Z',
    dish: dishId,
    version: versionId,
    mutation_id: randomUUID(),
  },
});
expectStatus(cookResponse, 200, 'save cook in the loop');
const cookId = cookResponse.json;
expect(typeof cookId === 'string' && cookId !== '', 'save_recipe_cook returned no id');

// C10 ships the AI switch disabled. Enable it only when the RPC exists; local-rules needs no rate.
const enableAi = await rpc('set_ai_enabled', {
  key: serviceKey,
  token: serviceKey,
  body: { p_enabled: true },
});
if (!['PGRST202', 'PGRST205'].includes(enableAi.json?.code ?? '') && enableAi.status !== 404) {
  expectStatus(enableAi, [200, 204], 'enable AI switch for loop probe');
}

const proposed = await request('/functions/v1/propose', {
  method: 'POST',
  token: ownerToken,
  body: { cookId, feedback: 'Use 1 tsp of salt.' },
});
expectStatus(proposed, 200, 'C4 propose makes a grounded proposal');
expect(
  Array.isArray(proposed.json?.changes) &&
    proposed.json.changes.length === 1 &&
    proposed.json.changes[0].from === 2 &&
    proposed.json.changes[0].to === 1,
  `propose returned unexpected changes: ${proposed.text}`,
);
const proposalId = proposed.json.id;

const accepted = await rpc('accept_recipe_proposal', {
  token: ownerToken,
  body: { proposal: proposalId },
});
expectStatus(accepted, 200, 'accept the loop proposal');
expect(accepted.json?.number === 2, `accept did not create version 2: ${accepted.text}`);

const after = await rpc('get_recipe', { token: ownerToken, body: { dish: dishId } });
expectStatus(after, 200, 'read version 2 after accepting');
const secondSalt = after.json?.version?.ingredients?.find((item) => /salt/i.test(item.name ?? ''));
const firstSalt = after.json?.previous?.ingredients?.find((item) => /salt/i.test(item.name ?? ''));
expect(
  after.json?.version?.number === 2 &&
    secondSalt?.quantity === 1 &&
    after.json?.previous?.number === 1 &&
    firstSalt?.quantity === 2,
  `loop did not preserve version 1 while changing version 2: ${after.text}`,
);

console.log('C5 import -> cook -> C4 propose -> accept loop checks passed.');
