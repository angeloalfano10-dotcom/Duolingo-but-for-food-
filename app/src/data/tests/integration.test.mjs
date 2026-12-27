import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { createAuthService } from '../auth.ts';
import { createDataService } from '../data-service.ts';
import { DataError } from '../errors.ts';
import { createHouseholdService } from '../households.ts';
import { mapListItem } from '../mapping.ts';
import { offlineData, sqliteJournalStore, SyncFailure } from '../offline.ts';
import {
  createSupabaseApi,
  parseListItemAmount,
} from '../supabase-api.ts';
import { createFakeSupabase, functionError } from './fake-supabase.mjs';

const HH = '11111111-1111-4111-8111-111111111111';
const HH2 = '11111111-1111-4111-8111-222222222222';
const DISH = '22222222-2222-4222-8222-222222222222';
const DISH2 = '22222222-2222-4222-8222-333333333333';
const V1 = '33333333-3333-4333-8333-111111111111';
const V2 = '33333333-3333-4333-8333-222222222222';
const V3 = '33333333-3333-4333-8333-333333333333';
const COOK = '44444444-4444-4444-8444-111111111111';
const PERSON = '55555555-5555-4555-8555-111111111111';

const ingredients = [
  { id: 'salt', name: 'Salt', quantity: 1.5, unit: 'tsp', estimated: false },
  { id: 'chicken', name: 'Chicken', quantity: 1600, unit: 'g', estimated: false },
];
const steps = [
  { id: 'roast', text: 'Roast the chicken.', timerSeconds: 4200, lookFor: 'Deep brown skin.' },
];

function version(id, number, minutes = 75) {
  return {
    id,
    dishId: DISH,
    number,
    servings: 4,
    minutes,
    ingredients,
    steps,
    reason: number === 1 ? 'Original recipe.' : 'Tweak from feedback.',
    createdAt: '2026-12-20T19:00:00Z',
  };
}

function dishJson(overrides = {}) {
  return {
    id: DISH,
    householdId: HH,
    name: 'Roast chicken',
    sourceUrl: 'https://example.test/roast',
    currentVersionId: V2,
    timesMade: 3,
    lastMadeAt: '2026-12-20T19:00:00Z',
    ...overrides,
  };
}

const cookRow = {
  id: COOK,
  dishId: DISH,
  versionId: V2,
  title: 'Roast chicken',
  cookedAt: '2026-12-20T19:15:00Z',
  feedback: 'Bit salty.',
  eaterIds: [PERSON],
};

const listItem = {
  id: '66666666-6666-4666-8666-111111111111',
  name: 'Onion',
  amount: '3',
  aisle: 'Produce',
  forDishes: [DISH],
  probablyHave: false,
  ticked: false,
};

function listItem2() {
  return {
    id: '66666666-6666-4666-8666-222222222222',
    name: 'Bread',
    amount: '2',
    aisle: 'Bakery',
    forDishes: [],
    probablyHave: false,
    ticked: false,
  };
}

function decodePhotoUpload(body) {
  assert.ok(body instanceof ArrayBuffer, 'photo-upload expects compact binary body');
  const bytes = new Uint8Array(body);
  let first = -1;
  let second = -1;
  for (let index = 0; index < bytes.length; index += 1) {
    if (bytes[index] !== 10) continue;
    if (first < 0) first = index;
    else {
      second = index;
      break;
    }
  }
  assert.ok(first > 0 && second > first);
  const decoder = new TextDecoder();
  return {
    householdId: decoder.decode(bytes.subarray(0, first)),
    uploadId: decoder.decode(bytes.subarray(first + 1, second)),
    bytes: bytes.subarray(second + 1),
  };
}

function backend() {
  const items = [listItem];
  const versions = new Map([[listItem.id, 1]]);
  const mutations = new Map();
  const fake = createFakeSupabase({
    session: { access_token: 'token', user: { id: '55555555-5555-4555-8555-999999999999', email: 'owner@example.test' } },
    households: [
      { id: HH, name: 'Home', created_at: '2026-12-01T00:00:00Z' },
    ],
    householdMembers: [
      { household_id: HH, user_id: '55555555-5555-4555-8555-999999999999', role: 'owner' },
    ],
    people: [
      { id: PERSON, household_id: HH, name: 'Sam', allergies: ['peanuts'], dislikes: [], loves: [] },
    ],
    dishes: [
      { id: DISH, household_id: HH, name: 'Roast chicken', photo_key: 'hh/photo.jpg', current_version_id: V2 },
    ],
    recipeVersions: [
      { id: V1, dish_id: DISH, household_id: HH, number: 1, servings: 4, minutes: 65, ingredients, steps, created_at: '2026-12-10T19:00:00Z' },
      { id: V2, dish_id: DISH, household_id: HH, number: 2, servings: 4, minutes: 75, ingredients, steps, reason: 'Tweak.', created_at: '2026-12-20T19:00:00Z' },
      { id: V3, dish_id: DISH2, household_id: HH, number: 1, servings: 2, minutes: 20, ingredients, steps, created_at: '2026-12-21T19:00:00Z' },
    ],
    cooks: [
      { id: COOK, household_id: HH, photo_key: 'hh/cook.jpg' },
    ],
    shoppingListItems: [
      { id: listItem.id, household_id: HH, version: 1 },
    ],
    photoUrls: {
      'hh/photo.jpg': 'https://signed.test/photo.jpg?token=1',
      'hh/cook.jpg': 'https://signed.test/cook.jpg?token=2',
    },
    rpc: {
      async get_recipe(args) {
        assert.equal(args.dish, DISH);
        return { data: { dish: dishJson(), version: version(V2, 2), previous: version(V1, 1, 65) } };
      },
      async search_recipe_summaries(args) {
        assert.equal(args.household, HH);
        const all = [dishJson(), dishJson({ id: DISH2, name: 'Butter pasta', currentVersionId: V3 })];
        return {
          data: (args.query === '' ? all : all.filter((dish) => dish.name.toLowerCase().includes(args.query.toLowerCase())))
            .map((dish) => ({
              dish, cursorName: dish.name.toLowerCase(), minutes: dish.id === DISH ? 75 : 25,
              photoKey: dish.id === DISH ? 'hh/photo.jpg' : null,
            })),
        };
      },
      async restore_recipe_version(args) {
        assert.equal(args.dish, DISH);
        assert.equal(args.version, V1);
        return { data: version(V3, 3, 75) };
      },
      async tonight_pick(args) {
        if (args.p_mode === 'cant_be_bothered' && args.p_exclude_dishes.length > 0) return { data: null };
        return {
          data: {
            dishId: DISH,
            reason: '75 minutes. Last made on 2026-12-20.',
            missing: [],
            minutes: 75,
            echoed: args.p_household,
          },
        };
      },
      async save_household_person(args) {
        if (args.person === PERSON) {
          return {
            data: {
              id: PERSON,
              household_id: HH,
              name: args.person_name,
              allergies: args.person_allergies,
              dislikes: args.person_dislikes,
              loves: args.person_loves,
            },
          };
        }
        return {
          data: {
            id: '55555555-5555-4555-8555-222222222222',
            household_id: HH,
            name: args.person_name,
            allergies: args.person_allergies,
            dislikes: args.person_dislikes,
            loves: args.person_loves,
          },
        };
      },
      async remove_household_person(args, state) {
        assert.equal(args.household, HH);
        const index = state.tables.people.findIndex((person) => person.id === args.person);
        if (index < 0) {
          return { data: null, error: { code: '42501', message: 'Person unavailable.', status: 403 } };
        }
        state.tables.people.splice(index, 1);
        return { data: null };
      },
      async save_recipe_cook(args) {
        if (args.mutation_id === 'conflict') {
          return { data: null, error: { code: '23505', message: 'This cook was already saved with different data.', status: 409 } };
        }
        return { data: COOK };
      },
      async accept_recipe_proposal(args) {
        if (args.proposal === 'stale-proposal') {
          return { data: null, error: { code: '40001', message: 'This proposal is based on an earlier version.', status: 409 } };
        }
        return { data: version(V3, 3, 75) };
      },
      async reject_recipe_proposal() {
        return { data: null };
      },
      async recipe_cooks(args) {
        assert.equal(args.household, HH);
        assert.equal(args.month, '2026-12');
        return { data: [cookRow] };
      },
      async get_shopping_list_snapshot(args) {
        assert.equal(args.household, HH);
        return { data: items.filter((item) => !args.target_item || item.id === args.target_item)
          .map((item) => ({ ...item, forDishes: [...item.forDishes], version: versions.get(item.id) })) };
      },
      async tick_shopping_item(args) {
        const prior = mutations.get(args.mutation_id);
        if (prior) return { data: prior.version };
        const item = items.find((candidate) => candidate.id === args.item);
        if (!item) return { data: null, error: { code: '42501', message: 'List item unavailable.', status: 403 } };
        const current = versions.get(item.id);
        if (args.expected_version !== null && args.expected_version !== undefined && args.expected_version !== current) {
          return { data: null, error: { code: '40001', message: 'The list item changed on another phone.', status: 409 } };
        }
        if (item.ticked !== args.ticked) {
          item.ticked = args.ticked;
          versions.set(item.id, current + 1);
        }
        mutations.set(args.mutation_id, { item: item.id, ticked: args.ticked, version: versions.get(item.id) });
        return { data: versions.get(item.id) };
      },
      async add_recipe_to_list(args) {
        assert.equal(args.household, HH);
        assert.equal(args.dish, DISH);
        return { data: null };
      },
      async add_shopping_list_item(args) {
        assert.equal(args.household, HH);
        items.push({
          id: listItem2().id,
          name: args.item_name,
          amount: args.quantity === null ? 'a bit' : `${args.quantity} ${args.unit}`,
          aisle: 'Other',
          forDishes: [],
          probablyHave: args.probably_have,
          ticked: false,
        });
        versions.set(listItem2().id, 1);
        return { data: listItem2().id };
      },
      async household_plan(args) {
        assert.equal(args.target, HH);
        return {
          data: {
            plan: 'free',
            aiEnabled: false,
            limits: {
              look: { period: 'lifetime', allowance: 5, used: 0 },
              living_recipe: { period: 'lifetime', allowance: 3, used: 0 },
              import: { period: 'month', allowance: 5, used: 1 },
            },
          },
        };
      },
      async link_household_subscription(args) {
        assert.equal(args.household, HH);
        return { data: null };
      },
      async create_household(args) {
        assert.equal(args.household_name, 'Home');
        return { data: HH2 };
      },
      async create_household_invite(args) {
        assert.equal(args.household, HH);
        assert.equal(args.invite_email, 'sam@example.test');
        return { data: '77777777-7777-4777-8777-111111111111' };
      },
      async accept_household_invite(args) {
        assert.equal(args.invite, '77777777-7777-4777-8777-111111111111');
        return { data: HH };
      },
      async revoke_household_invite(args) {
        assert.equal(args.household, HH);
        assert.equal(args.invite, '77777777-7777-4777-8777-111111111111');
        return { data: null };
      },
    },
    functions: {
      async 'photo-upload'(body) {
        const upload = decodePhotoUpload(body);
        assert.equal(upload.householdId, HH);
        assert.ok(/^[0-9a-f-]{36}$/i.test(upload.uploadId));
        assert.ok(upload.bytes.length > 0);
        return { objectKey: `${upload.householdId}/${upload.uploadId}.jpg` };
      },
      async 'import-recipe'(body) {
        assert.equal(body.householdId, HH);
        return { dishId: DISH, draft: { name: 'Imported soup' } };
      },
      async look(body) {
        assert.ok(body instanceof ArrayBuffer);
        return {
          verdict: 'not_yet',
          headline: 'Give it another look soon.',
          detail: 'Compare it with the written cue and check again.',
        };
      },
      async propose(body) {
        assert.equal(body.cookId, COOK);
        return {
          id: '88888888-8888-4888-8888-111111111111',
          dishId: DISH,
          baseVersionId: V2,
          changes: [{ target: 'ingredient', targetId: 'salt', field: 'quantity', from: 1.5, to: 1 }],
          reason: 'Less salt.',
          confidence: 'high',
        };
      },
      async 'account-export'(body) {
        assert.deepEqual(body, {});
        return { account: { id: 'user-1' }, exportedAt: '2026-12-26T15:00:00Z', photos: [] };
      },
      async 'account-delete'(body) {
        assert.equal(body.confirm, true);
        return { status: 'deleted' };
      },
    },
  });
  return fake;
}

function makeApi(fake, overrides = {}) {
  let counter = 0;
  const newId = overrides.newId ?? (() => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`);
  return createSupabaseApi({
    client: fake.client,
    householdId: HH,
    newId,
    photoConsent: true,
    readPhoto: async (uri) => {
      assert.equal(uri, 'file://local.jpg');
      return { base64: 'aGVsbG8=', mediaType: 'image/jpeg' };
    },
    ...overrides,
  });
}

test('getDish, search, dishes, versions and restore map real RPC/table replies', async () => {
  const fake = backend();
  const api = makeApi(fake);

  const bundle = await api.getDish(DISH);
  assert.equal(bundle.dish.id, DISH);
  assert.equal(bundle.dish.photoUrl, 'https://signed.test/photo.jpg?token=1');
  assert.equal(bundle.version.number, 2);
  assert.equal(bundle.previous?.number, 1);
  assert.equal(bundle.previous?.minutes, 65);

  const found = await api.searchDishes('roast');
  assert.deepEqual(found.map((dish) => dish.id), [DISH]);
  assert.equal(found[0].photoUrl, 'https://signed.test/photo.jpg?token=1');

  const summaries = await api.dishes();
  assert.equal(summaries.length, 2);
  assert.equal(summaries[0].minutes, 75);

  const history = await api.versions(DISH);
  assert.deepEqual(history.map((entry) => entry.number), [1, 2]);
  assert.equal(history[0].createdAt, '2026-12-10T19:00:00Z');

  const restored = await api.restoreVersion(DISH, V1);
  assert.equal(restored.number, 3);
  assert.equal(restored.ingredients[0].quantity, 1.5);
});

test('importDish passes text/url/photo requests to the Edge Function with mapped sources', async () => {
  const fake = backend();
  const api = makeApi(fake);

  assert.equal(await api.importDish({ text: 'Soup\n- 1 onion' }), DISH);
  assert.deepEqual(fake.calls.functions.at(-1), {
    name: 'import-recipe',
    body: { householdId: HH, text: 'Soup\n- 1 onion' },
  });

  await api.importDish({ url: 'https://example.test/recipe?utm=1' });
  assert.deepEqual(fake.calls.functions.at(-1), {
    name: 'import-recipe',
    body: { householdId: HH, url: 'https://example.test/recipe?utm=1' },
  });

  const uploadsBefore = fake.calls.functions.filter((call) => call.name === 'photo-upload').length;
  assert.equal(await api.importDish({ photoUri: 'file://local.jpg' }), DISH);
  const uploadCall = fake.calls.functions.filter((call) => call.name === 'photo-upload')[uploadsBefore];
  assert.ok(uploadCall);
  const upload = decodePhotoUpload(uploadCall.body);
  assert.deepEqual([...upload.bytes], [...Buffer.from('hello')]);
  const importCall = fake.calls.functions.at(-1);
  assert.equal(importCall.name, 'import-recipe');
  assert.equal(importCall.body.photoBase64, undefined);
  assert.equal(importCall.body.mediaType, 'image/jpeg');
  assert.equal(typeof importCall.body.photoKey, 'string');
  assert.equal(importCall.body.photoUri, undefined);

  await assert.rejects(() => api.importDish({ text: 'x', url: 'https://example.test' }), (error) => {
    assert.ok(error instanceof DataError);
    assert.equal(error.code, 'invalid_input');
    return true;
  });
});

test('look requires consent and sends JPEG bytes; tonight calls the allergy-first RPC', async () => {
  const fake = backend();
  const api = makeApi(fake, { photoConsent: false });
  await assert.rejects(
    () => api.look({ photoUri: 'file://local.jpg', versionId: V2, stepId: 'roast' }),
    (error) => error instanceof DataError && error.code === 'consent_required',
  );
  assert.equal(fake.calls.functions.length, 0);

  const allowed = makeApi(fake);
  const answer = await allowed.look({ photoUri: 'file://local.jpg', versionId: V2, stepId: 'roast' });
  assert.equal(answer.verdict, 'not_yet');
  assert.equal(fake.calls.functions.at(-1).name, 'look');
  assert.equal(new TextDecoder().decode(fake.calls.functions.at(-1).body), V2 + '\nroast\n1\nhello');

  const lookMutation = '99999999-9999-4999-8999-999999999991';
  await allowed.look({
    photoUri: 'file://local.jpg', versionId: V2, stepId: 'roast', mutationId: lookMutation,
  });
  assert.deepEqual(fake.calls.functions.at(-1).headers, { 'Idempotency-Key': lookMutation });
  await assert.rejects(
    () => allowed.look({
      photoUri: 'file://local.jpg', versionId: V2, stepId: 'roast', mutationId: 'not-a-uuid',
    }),
    (error) => error instanceof DataError && error.code === 'invalid_input',
  );

  await assert.rejects(
    () => allowed.tonight({ eaterIds: [], mode: 'normal', exclude: [] }),
    (error) => error instanceof DataError && error.code === 'no_pick',
  );
  const pick = await allowed.tonight({ eaterIds: [PERSON], mode: 'normal', exclude: [DISH2] });
  assert.equal(pick.dishId, DISH);
  const call = fake.calls.rpc.at(-1);
  assert.deepEqual(call, {
    name: 'tonight_pick',
    args: { p_household: HH, p_eater_ids: [PERSON], p_mode: 'normal', p_exclude_dishes: [DISH2] },
  });
  await assert.rejects(
    () => allowed.tonight({ eaterIds: [PERSON], mode: 'cant_be_bothered', exclude: [DISH2] }),
    (error) => error instanceof DataError && error.code === 'no_pick',
  );
});

test('saveCook, propose, accept and reject follow C3/C4 contracts and upload cook photos', async () => {
  const fake = backend();
  const api = makeApi(fake);
  const saved = await api.saveCook({
    title: 'Roast chicken',
    cookedAt: '2026-12-20T19:15:00Z',
    dishId: DISH,
    versionId: V2,
    feedback: 'Bit salty.',
    eaterIds: [PERSON],
  });
  assert.equal(saved, COOK);
  const cookCall = fake.calls.rpc.at(-1);
  assert.equal(cookCall.name, 'save_recipe_cook');
  assert.equal(cookCall.args.household, HH);
  assert.equal(cookCall.args.dish, DISH);
  assert.equal(cookCall.args.version, V2);
  assert.equal(cookCall.args.photo, null);
  assert.equal(cookCall.args.notes, 'Bit salty.');
  assert.deepEqual(cookCall.args.eaters, [PERSON]);
  assert.match(cookCall.args.mutation_id, /^[0-9a-f-]{36}$/i);

  await api.saveCook({
    title: 'Roast chicken',
    cookedAt: '2026-12-20T19:15:00Z',
    photoUrl: 'file://local.jpg',
    eaterIds: [],
  });
  const upload = fake.calls.functions.at(-1);
  assert.equal(upload.name, 'photo-upload');
  const cookWithPhoto = fake.calls.rpc.at(-1);
  assert.equal(cookWithPhoto.args.photo, `${HH}/${cookWithPhoto.args.mutation_id}.jpg`);

  const proposal = await api.propose({ cookId: COOK, feedback: 'Use less salt.' });
  assert.equal(proposal.changes[0].to, 1);
  assert.equal(proposal.confidence, 'high');
  const proposalMutation = '99999999-9999-4999-8999-999999999992';
  await api.propose({ cookId: COOK, feedback: 'Use less salt.', mutationId: proposalMutation });
  assert.deepEqual(fake.calls.functions.at(-1).headers, { 'Idempotency-Key': proposalMutation });
  await assert.rejects(
    () => api.propose({ cookId: COOK, feedback: 'Use less salt.', mutationId: 'bad' }),
    (error) => error instanceof DataError && error.code === 'invalid_input',
  );

  const accepted = await api.acceptProposal(proposal.id, proposal.changes);
  assert.equal(accepted.number, 3);
  const acceptCall = fake.calls.rpc.at(-1);
  assert.equal(acceptCall.name, 'accept_recipe_proposal');
  assert.deepEqual(acceptCall.args, { proposal: proposal.id, edits: proposal.changes });

  await api.rejectProposal(proposal.id);
  assert.equal(fake.calls.rpc.at(-1).name, 'reject_recipe_proposal');

  await assert.rejects(
    () => api.acceptProposal('stale-proposal'),
    (error) => error instanceof DataError && error.code === 'conflict',
  );

  const cooks = await api.cooks('2026-12');
  assert.equal(cooks.length, 1);
  assert.equal(cooks[0].photoUrl, 'https://signed.test/cook.jpg?token=2');
  assert.equal(cooks[0].eaterIds[0], PERSON);
  await assert.rejects(
    () => api.cooks('December'),
    (error) => error instanceof DataError && error.code === 'invalid_input',
  );
});

test('people mapping/saving and list/tick/list-add contracts use household scope', async () => {
  const fake = backend();
  const api = makeApi(fake);

  const people = await api.people();
  assert.equal(people.length, 1);
  assert.deepEqual(people[0].allergies, ['peanuts']);
  assert.ok(fake.calls.queries.some((query) => query.table === 'people'));

  const edited = await api.savePerson({
    id: PERSON,
    name: 'Sam',
    allergies: ['peanuts', 'shellfish'],
    dislikes: [],
    loves: ['prawns'],
  });
  assert.equal(edited.id, PERSON);
  assert.deepEqual(edited.allergies, ['peanuts', 'shellfish']);
  const saveCall = fake.calls.rpc.at(-1);
  assert.equal(saveCall.name, 'save_household_person');
  assert.equal(saveCall.args.person, PERSON);

  const created = await api.savePerson({ name: 'Alex', allergies: [], dislikes: [], loves: [] });
  assert.equal(created.id, '55555555-5555-4555-8555-222222222222');
  assert.equal(fake.calls.rpc.at(-1).args.person, null);

  await assert.rejects(
    () => api.savePerson({ name: 'Alex', allergies: [''], dislikes: [], loves: [] }),
    (error) => error instanceof DataError && error.code === 'invalid_input',
  );

  const list = await api.list();
  assert.deepEqual(list.map((item) => item.name), ['Onion']);
  assert.equal(fake.calls.rpc.filter((call) => call.name === 'get_shopping_list_snapshot').length, 1);

  await api.addDishToList(DISH);
  assert.deepEqual(fake.calls.rpc.at(-1), {
    name: 'add_recipe_to_list',
    args: { household: HH, dish: DISH },
  });

  await api.addListItem({ name: 'Milk', amount: '2 l' });
  const addCall = fake.calls.rpc.at(-1);
  assert.equal(addCall.name, 'add_shopping_list_item');
  assert.equal(addCall.args.quantity, 2000);
  assert.equal(addCall.args.unit, 'ml');
  assert.equal(addCall.args.estimated, true);

  await api.tickItem(listItem.id, true);
  const tickCall = fake.calls.rpc.at(-1);
  assert.equal(tickCall.name, 'tick_shopping_item');
  assert.equal(tickCall.args.item, listItem.id);
  assert.equal(tickCall.args.ticked, true);
  assert.equal(tickCall.args.expected_version, null);
  assert.match(tickCall.args.mutation_id, /^[0-9a-f-]{36}$/i);

  await assert.rejects(
    () => api.tickItem('99999999-9999-4999-8999-999999999999', true),
    (error) => error instanceof DataError && error.code === 'forbidden',
  );

  await api.removePerson(PERSON);
  assert.equal((await api.people()).some((person) => person.id === PERSON), false);
  const removeCall = fake.calls.rpc.at(-1);
  assert.equal(removeCall.name, 'remove_household_person');
  assert.deepEqual(removeCall.args, { household: HH, person: PERSON });
});

test('parseListItemAmount handles common QuickAdd amounts without inventing numbers', () => {
  assert.deepEqual(parseListItemAmount('3'), { quantity: 3, unit: 'piece', estimated: false });
  assert.deepEqual(parseListItemAmount('300 g'), { quantity: 300, unit: 'g', estimated: false });
  assert.deepEqual(parseListItemAmount('1.5 kg'), { quantity: 1500, unit: 'g', estimated: true });
  assert.deepEqual(parseListItemAmount('1 1/2 tbsp'), { quantity: 1.5, unit: 'tbsp', estimated: false });
  assert.deepEqual(parseListItemAmount('to taste'), { quantity: null, unit: 'to_taste', estimated: false });
  assert.deepEqual(parseListItemAmount('a bunch'), { quantity: null, unit: 'piece', estimated: true });
  assert.deepEqual(parseListItemAmount(''), { quantity: null, unit: 'piece', estimated: true });
});

test('realtime list subscription uses the C8 filter and unsubscribes cleanly', async () => {
  const fake = backend();
  const api = makeApi(fake);
  let changes = 0;
  const unsubscribe = api.subscribeList(() => { changes += 1; });
  const channel = fake.calls.channels.at(-1);
  assert.equal(channel.name, `shopping-list:${HH}`);
  assert.deepEqual(channel.calls[0], {
    type: 'postgres_changes',
    filter: {
      event: '*',
      schema: 'public',
      table: 'shopping_list_items',
      filter: `household_id=eq.${HH}`,
    },
  });
  assert.equal(channel.subscribed, true);

  fake.triggerRealtime();
  assert.equal(changes, 1);
  await api.addListItem({ name: 'Bread', amount: '2' });
  assert.equal(changes, 2);
  unsubscribe();
  assert.equal(fake.state.channelUnsubscribed, true);
});

test('plan, account export/delete and photo upload map Edge/RPC replies and errors', async () => {
  const fake = backend();
  const api = makeApi(fake);

  const plan = await api.plan();
  assert.equal(plan.plan, 'free');
  assert.equal(plan.aiEnabled, false);
  assert.equal(plan.limits.look.allowance, 5);
  assert.equal(plan.limits.import.used, 1);
  await api.linkHouseholdSubscription();
  assert.deepEqual(fake.calls.rpc.at(-1), {
    name: 'link_household_subscription',
    args: { household: HH },
  });

  const exported = await api.exportAccount();
  assert.equal(exported.exportedAt, '2026-12-26T15:00:00Z');
  assert.deepEqual(await api.deleteAccount(), { status: 'deleted' });

  const key = await api.uploadPhoto('file://local.jpg');
  assert.match(key, new RegExp(`^${HH}/[0-9a-f-]{36}\\.jpg$`, 'i'));

  fake.state.functionHandlers['account-delete'] = async () => ({ __error: functionError(409, { error: 'busy', message: 'Wait for the current photo upload to finish.' }) });
  await assert.rejects(
    () => api.deleteAccount(),
    (error) => error instanceof DataError && error.code === 'conflict' && /photo upload/.test(error.message),
  );

  fake.state.functionHandlers['account-delete'] = async () => ({ status: 'processing' });
  assert.deepEqual(await api.deleteAccount(), { status: 'processing' });
});

test('auth and household services cover sign-in, magic links, first-run household and invites', async () => {
  const fake = backend();
  const auth = createAuthService(fake.client);
  assert.equal((await auth.require()).actorId, '55555555-5555-4555-8555-999999999999');

  await auth.signInWithApple({ identityToken: 'apple-token', nonce: 'nonce-1' });
  assert.equal(fake.calls.auth.at(-1).action, 'signInWithIdToken');
  assert.equal(fake.calls.auth.at(-1).credentials.provider, 'apple');

  await auth.sendEmailLink('sam@example.test', 'butterthumb://auth');
  assert.equal(fake.calls.auth.at(-1).action, 'signInWithOtp');
  assert.equal(fake.calls.auth.at(-1).credentials.options.emailRedirectTo, 'butterthumb://auth');

  await auth.completeEmailLink('butterthumb://auth?code=pkce-code');
  assert.equal(fake.calls.auth.at(-1).action, 'exchangeCodeForSession');
  assert.equal(fake.calls.auth.at(-1).code, 'pkce-code');

  await auth.completeEmailLink('butterthumb://auth#access_token=a&refresh_token=r');
  assert.equal(fake.calls.auth.at(-1).action, 'setSession');
  assert.deepEqual(fake.calls.auth.at(-1).tokens, { access_token: 'a', refresh_token: 'r' });

  let observed = null;
  const stop = auth.onChange((user) => { observed = user; });
  fake.state.authCallback?.('SIGNED_IN', { access_token: 't', user: { id: 'actor-2' } });
  assert.equal(observed.actorId, 'actor-2');
  stop();
  assert.equal(fake.state.authUnsubscribed, true);

  const households = createHouseholdService(fake.client, '55555555-5555-4555-8555-999999999999');
  const list = await households.list();
  assert.deepEqual(list, [{ id: HH, name: 'Home', role: 'owner' }]);
  assert.equal(await households.createInvite(HH, 'SAM@example.test'), '77777777-7777-4777-8777-111111111111');
  assert.equal(await households.acceptInvite('77777777-7777-4777-8777-111111111111'), HH);
  await households.revokeInvite(HH, '77777777-7777-4777-8777-111111111111');

  const empty = createFakeSupabase({
    rpc: { async create_household() { return { data: HH2 }; } },
  });
  const fresh = createHouseholdService(empty.client, 'actor-1');
  const ensured = await fresh.ensure('Home');
  assert.deepEqual(ensured, { id: HH2, name: 'Home', role: 'owner' });
  assert.equal(empty.calls.rpc[0].name, 'create_household');
});

test('createDataService initializes a household, wraps offline queue and wipes local data on sign-out', async () => {
  const fake = backend();
  const storeData = new Map();
  const store = {
    async read(scope) {
      const value = storeData.get(scope);
      return value ? { version: value.version, journal: JSON.parse(JSON.stringify(value.journal)) } : null;
    },
    async write(scope, expectedVersion, journal) {
      const current = storeData.get(scope)?.version ?? 0;
      if (current !== expectedVersion) return false;
      storeData.set(scope, { version: current + 1, journal: JSON.parse(JSON.stringify(journal)) });
      return true;
    },
    async remove(scope) { storeData.delete(scope); },
    async clearAll() { storeData.clear(); },
  };
  let connected = true;
  const clearedActors = [];
  const service = await createDataService({
    client: fake.client,
    householdId: HH,
    newId: (() => { let i = 0; return () => `00000000-0000-4000-8000-${String(++i).padStart(12, '0')}`; })(),
    readPhoto: async () => ({ base64: 'aGVsbG8=', mediaType: 'image/jpeg' }),
    offline: {
      store,
      photos: ({ actor, household }) => ({
        actor,
        household: household.id,
        scopeDirectory: `file:///docs/butterthumb/${actor}/${household.id}/`,
        async persist(uri) { return uri; },
        async readBase64() { return 'aGVsbG8='; },
        async clear() {},
        async clearActor(target = actor) { clearedActors.push(target); },
      }),
      online: () => connected,
      newId: (() => { let i = 100; return () => `00000000-0000-4000-8000-${String(++i).padStart(12, '0')}`; })(),
    },
  });
  assert.equal(service.household.id, HH);
  assert.equal(service.user.actorId, '55555555-5555-4555-8555-999999999999');
  assert.equal(service.online instanceof Object, true);
  assert.ok(service.runtime);

  connected = false;
  const cookId = await service.api.saveCook({ title: 'Curry', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [] });
  assert.equal((await service.pending()).length, 1);
  assert.equal((await service.api.cooks('2026-12')).some((cook) => cook.id === cookId), true);

  connected = true;
  await service.clearLocalData();
  assert.equal((await service.pending()).length, 0);
  assert.equal(storeData.size, 0);
  assert.deepEqual(clearedActors, ['55555555-5555-4555-8555-999999999999']);
  await assert.rejects(
    () => service.api.saveCook({ title: 'Curry', cookedAt: '2026-12-21T00:00:00Z', eaterIds: [] }),
    (error) => error instanceof SyncFailure && error.kind === 'rejected',
  );

  const second = await createDataService({
    client: fake.client,
    householdId: HH,
    offline: {
      store,
      online: () => connected,
      newId: (() => { let i = 200; return () => `00000000-0000-4000-8000-${String(++i).padStart(12, '0')}`; })(),
    },
  });
  await second.api.saveCook({ title: 'Curry', cookedAt: '2026-12-21T00:00:00Z', eaterIds: [] });
  await second.flush();
  assert.equal((await second.pending()).length, 0);
  await second.signOut();
  assert.equal(storeData.size, 0);
  assert.equal(fake.calls.auth.at(-1).action, 'signOut');

  const empty = createFakeSupabase({
    session: { access_token: 't', user: { id: 'actor-new' } },
    rpc: { async create_household() { return { data: HH2 }; } },
  });
  const created = await createDataService({ client: empty.client, newId: () => '00000000-0000-4000-8000-000000000001' });
  assert.deepEqual(created.household, { id: HH2, name: 'Home', role: 'owner' });
});

test('mapListItem keeps the optional ticker display name', () => {
  const base = {
    id: 'l',
    name: 'Tomatoes',
    amount: '',
    aisle: 'Produce',
    forDishes: [],
    probablyHave: false,
    ticked: true,
  };
  assert.deepEqual(mapListItem(base), base);
  assert.deepEqual(mapListItem({ ...base, tickedByName: 'Sam' }), { ...base, tickedByName: 'Sam' });
  assert.throws(() => mapListItem({ ...base, tickedByName: '   ' }), /tickedByName/);
  assert.throws(() => mapListItem({ ...base, tickedByName: 7 }), /tickedByName/);
});

test('sqlite journal clear removes cached data and every scope on a shared device', async () => {
  const db = new DatabaseSync(':memory:');
  const store = await sqliteJournalStore({
    execAsync: async (sql) => db.exec(sql),
    getFirstAsync: async (sql, ...args) => db.prepare(sql).get(...args) ?? null,
    getAllAsync: async (sql, ...args) => db.prepare(sql).all(...args),
    runAsync: async (sql, ...args) => db.prepare(sql).run(...args),
  });
  const base = {
    store,
    api: {},
    online: () => false,
    newId: () => 'm1',
    remote: {
      saveCook: async () => 'server',
      list: async () => [],
      tick: async () => ({ item: listItem, revision: '2' }),
    },
  };
  const one = offlineData({ ...base, actor: 'a', household: 'h1' });
  const two = offlineData({ ...base, actor: 'a', household: 'h2' });
  await one.api.saveCook({ title: 'One', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [] });
  await two.api.saveCook({ title: 'Two', cookedAt: '2026-12-20T00:00:00Z', eaterIds: [] });
  assert.equal((await one.pending()).length, 1);
  await one.clear();
  assert.equal((await one.pending()).length, 0);
  assert.equal((await two.pending()).length, 1);
  await one.clearAll();
  assert.equal((await two.pending()).length, 0);
  db.close();
});
