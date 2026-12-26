// Independent HTTP checks for C6 Tonight allergy safety and household isolation.
// Run by the database workflow when the Tonight migration is present.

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

const owner = await createConfirmedUser(client, `qa-tonight-owner-${randomUUID()}@example.com`);
const outsider = await createConfirmedUser(client, `qa-tonight-out-${randomUUID()}@example.com`);
const ownerToken = await signIn(client, owner.email, owner.password);
const outsiderToken = await signIn(client, outsider.email, outsider.password);

function rowFrom(response) {
  return Array.isArray(response.json) ? response.json[0] : response.json;
}

async function createHousehold(token, name) {
  const response = await rpc('create_household', {
    token,
    body: { household_name: name },
  });
  expectStatus(response, [200, 201], `create household ${name}`);
  expect(typeof response.json === 'string' && response.json !== '', 'create_household returned no id');
  return response.json;
}

async function createPerson(household, name, allergies) {
  const response = await rpc('save_household_person', {
    token: ownerToken,
    body: {
      household,
      person_name: name,
      person_allergies: allergies,
      person_dislikes: [],
      person_loves: [],
    },
  });
  expectStatus(response, [200, 201], `save person ${name}`);
  const row = rowFrom(response);
  expect(row && typeof row.id === 'string', `save person returned no id: ${response.text}`);
  return row.id;
}

async function createDish(household, name, minutes, ingredients, steps) {
  const response = await rpc('create_recipe', {
    key: client.serviceKey,
    token: client.serviceKey,
    body: {
      actor: owner.id,
      household,
      dish_name: name,
      serving_count: 2,
      total_minutes: minutes,
      ingredient_list: ingredients,
      step_list: steps,
      source: null,
      photo: null,
    },
  });
  expectStatus(response, [200, 201], `create dish ${name}`);
  expect(typeof response.json === 'string' && response.json !== '', 'create_recipe returned no id');
  return response.json;
}

async function pick(household, eaters, mode = 'normal', exclude = [], token = ownerToken) {
  const response = await rpc('tonight_pick', {
    token,
    body: {
      p_household: household,
      p_eater_ids: eaters,
      p_mode: mode,
      p_exclude_dishes: exclude,
    },
  });
  expectStatus(response, 200, 'call tonight_pick');
  return response.json;
}

function expectErrorCode(response, expected, label) {
  expect(
    response.status >= 400,
    `${label}: expected an error response, got ${response.status}: ${response.text}`,
  );
  const code = response.json?.code ?? response.json?.error_code;
  expect(code === expected, `${label}: expected SQLSTATE ${expected}, got ${code}: ${response.text}`);
}

const home = await createHousehold(ownerToken, 'QA Tonight Home');

const sam = await createPerson(home, 'Sam', ['peanuts']);
const dee = await createPerson(home, 'Dee', ['dairy']);
const sea = await createPerson(home, 'Sea', ['shellfish']);
const ses = await createPerson(home, 'Ses', ['sesame']);
const lee = await createPerson(home, 'Lee', []);
const pat = await createPerson(home, 'Pat', ['!!!']);

const step = [{ id: 'cook', text: 'Cook it.', timerSeconds: 300 }];
const ingredient = (id, name) => [{ id, name, quantity: 100, unit: 'g', estimated: false }];

const peanutDish = await createDish(home, 'Peanut butter noodles', 4, ingredient('i1', 'Peanut butter'), step);
const groundnutDish = await createDish(home, 'Groundnut stew', 6, ingredient('i1', 'Groundnut paste'), step);
const hiddenPeanutDish = await createDish(
  home,
  'Hidden satay',
  5,
  ingredient('i1', 'Chicken'),
  [{ id: 's1', text: 'Stir in peanut sauce.' }],
);
const dairyDish = await createDish(home, 'Butter beans', 10, ingredient('i1', 'Butter beans'), step);
const shellfishDish = await createDish(home, 'Prawn pasta', 8, ingredient('i1', 'Prawns'), step);
const sesameDish = await createDish(home, 'Sesame crusted tofu', 7, ingredient('i1', 'Tofu'), step);
const emptyDish = await createDish(home, 'Mystery stew', 5, [], step);
const plainDish = await createDish(home, 'Plain rice', 25, ingredient('i1', 'Rice'), step);

const peanutOnly = await pick(home, [sam], 'normal', [
  groundnutDish,
  hiddenPeanutDish,
  dairyDish,
  shellfishDish,
  sesameDish,
  emptyDish,
  plainDish,
]);
expect(peanutOnly === null, `peanut dish should exclude alone: ${JSON.stringify(peanutOnly)}`);

const groundnutOnly = await pick(home, [sam], 'normal', [
  peanutDish,
  hiddenPeanutDish,
  dairyDish,
  shellfishDish,
  sesameDish,
  emptyDish,
  plainDish,
]);
expect(groundnutOnly === null, `peanuts should catch groundnut via common-name expansion: ${JSON.stringify(groundnutOnly)}`);

const hiddenOnly = await pick(home, [sam], 'normal', [
  peanutDish,
  groundnutDish,
  dairyDish,
  shellfishDish,
  sesameDish,
  emptyDish,
  plainDish,
]);
expect(hiddenOnly === null, `peanut in step text should exclude: ${JSON.stringify(hiddenOnly)}`);

const sesameOnly = await pick(home, [ses], 'normal', [
  peanutDish,
  groundnutDish,
  hiddenPeanutDish,
  dairyDish,
  shellfishDish,
  emptyDish,
  plainDish,
]);
expect(sesameOnly === null, `sesame in dish name should exclude: ${JSON.stringify(sesameOnly)}`);

const dairyOnly = await pick(home, [dee], 'normal', [
  peanutDish,
  groundnutDish,
  hiddenPeanutDish,
  shellfishDish,
  sesameDish,
  emptyDish,
  plainDish,
]);
expect(dairyOnly === null, `dairy allergy should exclude butter beans: ${JSON.stringify(dairyOnly)}`);

const shellfishOnly = await pick(home, [sea], 'normal', [
  peanutDish,
  groundnutDish,
  hiddenPeanutDish,
  dairyDish,
  sesameDish,
  emptyDish,
  plainDish,
]);
expect(shellfishOnly === null, `shellfish allergy should exclude prawns: ${JSON.stringify(shellfishOnly)}`);

const emptyWithAllergy = await pick(home, [sam], 'normal', [
  peanutDish,
  groundnutDish,
  hiddenPeanutDish,
  dairyDish,
  shellfishDish,
  sesameDish,
  plainDish,
]);
expect(
  emptyWithAllergy === null,
  `empty ingredient list must not be trusted with an allergic eater: ${JSON.stringify(emptyWithAllergy)}`,
);

const emptyWithoutAllergy = await pick(home, [lee], 'normal', [
  peanutDish,
  groundnutDish,
  hiddenPeanutDish,
  dairyDish,
  shellfishDish,
  sesameDish,
  plainDish,
]);
expect(
  emptyWithoutAllergy?.dishId === emptyDish,
  `empty ingredient list is allowed without allergies: ${JSON.stringify(emptyWithoutAllergy)}`,
);

const unverifiable = await pick(home, [pat], 'normal');
expect(unverifiable === null, `unverifiable allergy must return no pick: ${JSON.stringify(unverifiable)}`);

// The combined eater set must avoid every allergy and the empty ingredient dish.
const combined = await pick(home, [sam, dee, sea, ses], 'normal');
expect(
  combined?.dishId === plainDish,
  `combined allergies should pick only plain rice: ${JSON.stringify(combined)}`,
);
expect(
  typeof combined?.reason === 'string' &&
    combined.reason.includes('25 minutes') &&
    /check product labels/i.test(combined.reason) &&
    /cross-contamination/i.test(combined.reason) &&
    !/\b(safe|allergy[- ]free|free from)\b/i.test(combined.reason),
  `reason should use stored facts, remind about labels and avoid safety claims: ${combined?.reason}`,
);
expect(
  Array.isArray(combined?.missing) && combined.missing.length === 0,
  `missing should be an empty array without a shopping list: ${JSON.stringify(combined)}`,
);

const excludedSafe = await pick(home, [sam, dee, sea, ses], 'normal', [plainDish]);
expect(
  excludedSafe === null,
  `excluding the only safe dish must not fall back to an allergy clash: ${JSON.stringify(excludedSafe)}`,
);

const noEaters = await pick(home, []);
expect(noEaters === null, `empty eater list must return null: ${JSON.stringify(noEaters)}`);

const badMode = await rpc('tonight_pick', {
  token: ownerToken,
  body: { p_household: home, p_eater_ids: [sam], p_mode: 'slow', p_exclude_dishes: [] },
});
expectErrorCode(badMode, '22023', 'unsupported mode should be rejected');

const outsiderHome = await createHousehold(outsiderToken, 'QA Tonight Outsider');
const outsiderPerson = await rpc('save_household_person', {
  token: outsiderToken,
  body: {
    household: outsiderHome,
    person_name: 'Out',
    person_allergies: [],
    person_dislikes: [],
    person_loves: [],
  },
});
expectStatus(outsiderPerson, [200, 201], 'save outsider person');

const nonmemberPick = await rpc('tonight_pick', {
  token: outsiderToken,
  body: { p_household: home, p_eater_ids: [sam], p_mode: 'normal', p_exclude_dishes: [] },
});
expectErrorCode(nonmemberPick, '42501', 'nonmember cannot request tonight for another household');

const foreignEater = await rpc('tonight_pick', {
  token: ownerToken,
  body: { p_household: home, p_eater_ids: ['99999999-9999-4999-8999-999999999999'], p_mode: 'normal' },
});
expectErrorCode(foreignEater, '22023', 'unknown eater should be rejected');

// C6 seafood/shellfish aliases must be safe over the real HTTP path too.
const aliasHome = await createHousehold(ownerToken, 'QA Tonight Aliases');
const aliasPrawn = await createDish(aliasHome, 'Prawn alias dish', 8, ingredient('i1', 'Prawns'), step);
const aliasWhitefish = await createDish(aliasHome, 'Whitefish alias dish', 9, ingredient('i1', 'Whitefish'), step);
const aliasPlain = await createDish(aliasHome, 'Rice alias dish', 25, ingredient('i1', 'Rice'), step);
const aliasLabels = ['seafood', 'Sea Food', 'shell fish', 'shell-fish', 'crustaceans'];
let seafoodAliasEater = null;
for (const label of aliasLabels) {
  const eater = await createPerson(aliasHome, `Alias ${label}`, [label]);
  if (label === 'seafood') seafoodAliasEater = eater;
  const onlyPrawn = await pick(aliasHome, [eater], 'normal', [aliasWhitefish, aliasPlain]);
  expect(
    onlyPrawn === null,
    `${label} allergy must exclude a prawns dish: ${JSON.stringify(onlyPrawn)}`,
  );
  const onlyPlain = await pick(aliasHome, [eater], 'normal', [aliasPrawn, aliasWhitefish]);
  expect(
    onlyPlain?.dishId === aliasPlain,
    `${label} allergy should still pick plain rice: ${JSON.stringify(onlyPlain)}`,
  );
}
const seafoodWhitefish = await pick(aliasHome, [seafoodAliasEater], 'normal', [aliasPrawn, aliasPlain]);
expect(
  seafoodWhitefish === null,
  `seafood allergy must exclude a whitefish dish: ${JSON.stringify(seafoodWhitefish)}`,
);

console.log('Tonight allergy-safety and household-isolation HTTP checks passed.');
