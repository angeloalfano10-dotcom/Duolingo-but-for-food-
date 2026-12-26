// Real concurrent and isolation checks for the C8 shopping list, over Auth + PostgREST.
// Run by the database workflow when the shopping-list migration is present.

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

const owner = await createConfirmedUser(client, `qa-list-owner-${randomUUID()}@example.com`);
const member = await createConfirmedUser(client, `qa-list-member-${randomUUID()}@example.com`);
const outsider = await createConfirmedUser(client, `qa-list-outsider-${randomUUID()}@example.com`);
const ownerToken = await signIn(client, owner.email, owner.password);
const memberToken = await signIn(client, member.email, member.password);
const outsiderToken = await signIn(client, outsider.email, outsider.password);

function expectErrorCode(response, expected, label) {
  expect(
    response.status >= 400 && response.status < 500,
    `${label}: expected an error response, got ${response.status}: ${response.text}`,
  );
  const code = response.json?.code ?? response.json?.error_code;
  expect(
    code === expected,
    `${label}: expected SQLSTATE ${expected}, got ${code}: ${response.text}`,
  );
}

const homeResponse = await rpc('create_household', {
  token: ownerToken,
  body: { household_name: 'QA List Home' },
});
expectStatus(homeResponse, [200, 201], 'create household for shopping list');
const homeId = homeResponse.json;

const inviteResponse = await rpc('create_household_invite', {
  token: ownerToken,
  body: { household: homeId, invite_email: member.email },
});
expectStatus(inviteResponse, [200, 201], 'create invite for shopping-list member');
const acceptResponse = await rpc('accept_household_invite', {
  token: memberToken,
  body: { invite: inviteResponse.json },
});
expectStatus(acceptResponse, 200, 'accept shopping-list invite');

const otherHomeResponse = await rpc('create_household', {
  token: outsiderToken,
  body: { household_name: 'QA List Elsewhere' },
});
expectStatus(otherHomeResponse, [200, 201], 'create outsider household');

async function listFor(token, household) {
  const response = await rpc('get_shopping_list', { token, body: { household } });
  expectStatus(response, 200, 'read shopping list');
  expect(Array.isArray(response.json), `shopping list should be an array: ${response.text}`);
  return response.json;
}

async function itemRow(normalizedName) {
  const response = await request(
    `/rest/v1/shopping_list_items?select=id,normalized_name,version,ticked,ticked_by` +
      `&household_id=eq.${homeId}&normalized_name=eq.${encodeURIComponent(normalizedName)}`,
    { token: ownerToken },
  );
  expectStatus(response, 200, `read shopping item ${normalizedName}`);
  expect(
    Array.isArray(response.json) && response.json.length === 1,
    `expected one ${normalizedName} row: ${response.text}`,
  );
  return response.json[0];
}

async function countRows(table, query) {
  const response = await request(`/rest/v1/${table}?select=id&${query}`, {
    token: ownerToken,
  });
  expectStatus(response, 200, `read ${table}`);
  expect(Array.isArray(response.json), `expected rows from ${table}: ${response.text}`);
  return response.json.length;
}

// 1. Two phones adding the same normalized name concurrently produce one item and both amounts.
const onionA = await rpc('add_shopping_list_item', {
  token: ownerToken,
  body: {
    household: homeId,
    item_name: 'Onions',
    quantity: 2,
    unit: 'piece',
    mutation_id: randomUUID(),
  },
});
const onionB = await rpc('add_shopping_list_item', {
  token: memberToken,
  body: {
    household: homeId,
    item_name: 'onions',
    quantity: 1,
    unit: 'piece',
    mutation_id: randomUUID(),
  },
});
const [onionResA, onionResB] = await Promise.all([onionA, onionB]);
expectStatus(onionResA, 200, 'first concurrent manual add');
expectStatus(onionResB, 200, 'second concurrent manual add');
expect(
  onionResA.json === onionResB.json,
  `concurrent adds should return one item id: ${onionResA.text} / ${onionResB.text}`,
);
const onionId = onionResA.json;
const onionList = await listFor(ownerToken, homeId);
const onionItem = onionList.find((item) => item.id === onionId);
expect(onionItem && onionItem.amount === '3', `concurrent adds should total 3: ${JSON.stringify(onionItem)}`);
expect(
  (await countRows(
    'shopping_list_contributions',
    `household_id=eq.${homeId}&item_id=eq.${onionId}`,
  )) === 2,
  'both concurrent manual contributions should be stored once each',
);

// 2. Replaying the same mutation concurrently from one phone is idempotent.
const milkMutation = randomUUID();
const milkBody = {
  household: homeId,
  item_name: 'Milk',
  quantity: 200,
  unit: 'ml',
  mutation_id: milkMutation,
};
const [milkResA, milkResB] = await Promise.all([
  rpc('add_shopping_list_item', { token: ownerToken, body: milkBody }),
  rpc('add_shopping_list_item', { token: ownerToken, body: milkBody }),
]);
expectStatus(milkResA, 200, 'first concurrent idempotent add');
expectStatus(milkResB, 200, 'second concurrent idempotent add');
expect(
  milkResA.json === milkResB.json,
  `idempotent concurrent add returned different items: ${milkResA.text} / ${milkResB.text}`,
);
const milkList = await listFor(ownerToken, homeId);
const milkItem = milkList.find((item) => item.id === milkResA.json);
expect(milkItem && milkItem.amount === '200 ml', `idempotent add should not double milk: ${JSON.stringify(milkItem)}`);
expect(
  (await countRows(
    'shopping_list_contributions',
    `household_id=eq.${homeId}&client_mutation_id=eq.${milkMutation}`,
  )) === 1,
  'a replayed manual mutation should create one contribution',
);

// 3. Same mutation concurrently with different data: one wins, one gets 23505, no double amount.
const breadMutation = randomUUID();
const [breadResOne, breadResTwo] = await Promise.all([
  rpc('add_shopping_list_item', {
    token: ownerToken,
    body: { household: homeId, item_name: 'Bread', quantity: 1, unit: 'piece', mutation_id: breadMutation },
  }),
  rpc('add_shopping_list_item', {
    token: ownerToken,
    body: { household: homeId, item_name: 'Bread', quantity: 2, unit: 'piece', mutation_id: breadMutation },
  }),
]);
const breadSuccess = breadResOne.status === 200 ? breadResOne : breadResTwo;
const breadFailure = breadResOne.status === 200 ? breadResTwo : breadResOne;
expectStatus(breadSuccess, 200, 'one concurrent conflicting add should win');
expectErrorCode(breadFailure, '23505', 'concurrent conflicting add should conflict');
expect(
  (await countRows(
    'shopping_list_contributions',
    `household_id=eq.${homeId}&client_mutation_id=eq.${breadMutation}`,
  )) === 1,
  'a conflicting mutation should leave one contribution',
);

// 4. Concurrent recipe additions are idempotent and do not stack the ingredient.
const dishResponse = await rpc('create_recipe', {
  key: client.serviceKey,
  token: client.serviceKey,
  body: {
    actor: owner.id,
    household: homeId,
    dish_name: 'QA Chickpea curry',
    serving_count: 2,
    total_minutes: 20,
    ingredient_list: [
      { id: 'chickpeas', name: 'Chickpeas', quantity: 2, unit: 'piece', estimated: false },
      { id: 'spinach', name: 'Spinach', quantity: 100, unit: 'g', estimated: false },
    ],
    step_list: [{ id: 'simmer', text: 'Simmer the curry.', timerSeconds: 600 }],
    source: null,
    photo: null,
  },
});
expectStatus(dishResponse, [200, 201], 'create recipe for concurrent list adds');
const dishId = dishResponse.json;
const [recipeResA, recipeResB] = await Promise.all([
  rpc('add_recipe_to_list', { token: ownerToken, body: { household: homeId, dish: dishId } }),
  rpc('add_recipe_to_list', { token: memberToken, body: { household: homeId, dish: dishId } }),
]);
expectStatus(recipeResA, [200, 204], 'first concurrent recipe add');
expectStatus(recipeResB, [200, 204], 'second concurrent recipe add');
const recipeList = await listFor(ownerToken, homeId);
const chickpeas = recipeList.find((item) => item.name === 'Chickpeas');
expect(chickpeas && chickpeas.amount === '2', `concurrent recipe adds stacked chickpeas: ${JSON.stringify(chickpeas)}`);
expect(
  (await countRows(
    'shopping_list_contributions',
    `household_id=eq.${homeId}&dish_id=eq.${dishId}`,
  )) === 2,
  'concurrent recipe adds should keep one contribution per ingredient',
);

// 5. Concurrent ticks with the same expected version: one succeeds, one gets a 40001 conflict.
const tofuAdd = await rpc('add_shopping_list_item', {
  token: ownerToken,
  body: { household: homeId, item_name: 'Tofu', quantity: 1, unit: 'piece', mutation_id: randomUUID() },
});
expectStatus(tofuAdd, 200, 'add tofu item');
const tofuBefore = await itemRow('tofu');
const tofuMutationA = randomUUID();
const tofuMutationB = randomUUID();
const [tofuResA, tofuResB] = await Promise.all([
  rpc('tick_shopping_item', {
    token: ownerToken,
    body: { item: tofuBefore.id, ticked: true, expected_version: tofuBefore.version, mutation_id: tofuMutationA },
  }),
  rpc('tick_shopping_item', {
    token: memberToken,
    body: { item: tofuBefore.id, ticked: true, expected_version: tofuBefore.version, mutation_id: tofuMutationB },
  }),
]);
const tofuSuccess = tofuResA.status === 200 ? tofuResA : tofuResB;
const tofuConflict = tofuResA.status === 200 ? tofuResB : tofuResA;
expectStatus(tofuSuccess, 200, 'one concurrent tick should win');
expectErrorCode(tofuConflict, '40001', 'stale concurrent tick should conflict');
expect(
  tofuSuccess.json === tofuBefore.version + 1,
  `winning tick should advance exactly one version: ${tofuSuccess.text}`,
);
const tofuAfter = await itemRow('tofu');
expect(
  tofuAfter.version === tofuBefore.version + 1 && tofuAfter.ticked === true,
  `conflicting tick should leave the winning state: ${JSON.stringify(tofuAfter)}`,
);
const winnerId = tofuResA.status === 200 ? owner.id : member.id;
expect(tofuAfter.ticked_by === winnerId, `tick should record the winning caller: ${JSON.stringify(tofuAfter)}`);

// 6. Concurrent replay of one tick mutation advances once and returns the same version.
const yoghurtAdd = await rpc('add_shopping_list_item', {
  token: ownerToken,
  body: { household: homeId, item_name: 'Yoghurt', quantity: 500, unit: 'ml', mutation_id: randomUUID() },
});
expectStatus(yoghurtAdd, 200, 'add yoghurt item');
const yoghurtBefore = await itemRow('yoghurt');
const yoghurtMutation = randomUUID();
const yoghurtTickBody = {
  item: yoghurtBefore.id,
  ticked: true,
  expected_version: yoghurtBefore.version,
  mutation_id: yoghurtMutation,
};
const [yoghurtResA, yoghurtResB] = await Promise.all([
  rpc('tick_shopping_item', { token: ownerToken, body: yoghurtTickBody }),
  rpc('tick_shopping_item', { token: ownerToken, body: yoghurtTickBody }),
]);
expectStatus(yoghurtResA, 200, 'first concurrent tick replay');
expectStatus(yoghurtResB, 200, 'second concurrent tick replay');
expect(
  yoghurtResA.json === yoghurtBefore.version + 1 && yoghurtResB.json === yoghurtBefore.version + 1,
  `tick replay should return one new version: ${yoghurtResA.text} / ${yoghurtResB.text}`,
);
const yoghurtAfter = await itemRow('yoghurt');
expect(
  yoghurtAfter.version === yoghurtBefore.version + 1 && yoghurtAfter.ticked === true,
  `tick replay should advance once: ${JSON.stringify(yoghurtAfter)}`,
);
expect(
  (await countRows(
    'shopping_list_tick_requests',
    `household_id=eq.${homeId}&mutation_id=eq.${yoghurtMutation}`,
  )) === 1,
  'a replayed tick mutation should store one request',
);

// 7. An older tick retry does not overwrite a newer household change.
const untickResponse = await rpc('tick_shopping_item', {
  token: memberToken,
  body: { item: yoghurtBefore.id, ticked: false },
});
expectStatus(untickResponse, 200, 'another phone untick');
expect(untickResponse.json === yoghurtBefore.version + 2, 'untick should advance the version');
const replayResponse = await rpc('tick_shopping_item', {
  token: ownerToken,
  body: {
    item: yoghurtBefore.id,
    ticked: true,
    expected_version: yoghurtBefore.version,
    mutation_id: yoghurtMutation,
  },
});
expectStatus(replayResponse, 200, 'stale tick retry');
expect(
  replayResponse.json === yoghurtBefore.version + 1,
  `stale tick retry should return its original version: ${replayResponse.text}`,
);
const yoghurtFinal = await itemRow('yoghurt');
expect(
  yoghurtFinal.version === yoghurtBefore.version + 2 && yoghurtFinal.ticked === false,
  `stale tick retry should not overwrite the newer change: ${JSON.stringify(yoghurtFinal)}`,
);

// 8. Concurrent ticks without mutation ids do not double-advance the version.
const soapAdd = await rpc('add_shopping_list_item', {
  token: ownerToken,
  body: { household: homeId, item_name: 'Dish soap', probably_have: true, mutation_id: randomUUID() },
});
expectStatus(soapAdd, 200, 'add dish soap item');
const soapBefore = await itemRow('dish soap');
const [soapResA, soapResB] = await Promise.all([
  rpc('tick_shopping_item', { token: ownerToken, body: { item: soapBefore.id, ticked: true } }),
  rpc('tick_shopping_item', { token: memberToken, body: { item: soapBefore.id, ticked: true } }),
]);
expectStatus(soapResA, 200, 'first concurrent mutation-free tick');
expectStatus(soapResB, 200, 'second concurrent mutation-free tick');
expect(
  soapResA.json === soapBefore.version + 1 && soapResB.json === soapBefore.version + 1,
  `identical concurrent ticks should return one version: ${soapResA.text} / ${soapResB.text}`,
);
const soapAfter = await itemRow('dish soap');
expect(
  soapAfter.version === soapBefore.version + 1 && soapAfter.ticked === true,
  `identical concurrent ticks should advance once: ${JSON.stringify(soapAfter)}`,
);

// 9. Household isolation through HTTP for list reads, writes and direct table reads.
const outsiderRead = await rpc('get_shopping_list', {
  token: outsiderToken,
  body: { household: homeId },
});
expectErrorCode(outsiderRead, '42501', 'outsider cannot read another household list');
const outsiderAdd = await rpc('add_shopping_list_item', {
  token: outsiderToken,
  body: { household: homeId, item_name: 'Intruder' },
});
expectErrorCode(outsiderAdd, '42501', 'outsider cannot add to another household list');
const outsiderTick = await rpc('tick_shopping_item', {
  token: outsiderToken,
  body: { item: tofuBefore.id, ticked: true },
});
expectErrorCode(outsiderTick, '42501', 'outsider cannot tick another household item');
const outsiderRows = await request(
  `/rest/v1/shopping_list_items?select=id&household_id=eq.${homeId}`,
  { token: outsiderToken },
);
expectStatus(outsiderRows, 200, 'outsider reads shopping list rows');
expect(
  Array.isArray(outsiderRows.json) && outsiderRows.json.length === 0,
  `outsider should see no shopping rows through RLS: ${outsiderRows.text}`,
);

console.log('Shopping-list concurrency and isolation HTTP checks passed.');
