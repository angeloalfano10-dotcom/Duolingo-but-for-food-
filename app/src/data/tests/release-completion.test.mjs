import assert from 'node:assert/strict';
import test from 'node:test';

import { DataError } from '../errors.ts';
import { createSupabaseApi } from '../supabase-api.ts';
import { createFakeSupabase } from './fake-supabase.mjs';

const HH = '11111111-1111-4111-8111-111111111111';
const DISH = '22222222-2222-4222-8222-222222222222';
const V1 = '33333333-3333-4333-8333-111111111111';
const V2 = '33333333-3333-4333-8333-222222222222';
const COOK = '44444444-4444-4444-8444-111111111111';
const LIST = '55555555-5555-4555-8555-111111111111';
const ingredients = [{ id: 'egg', name: 'Egg', quantity: 2, unit: 'piece', estimated: false }];
const steps = [{ id: 'cook', text: 'Cook the egg.', timerSeconds: 120 }];

function version(id, number, minutes) {
  return {
    id, dishId: DISH, number, servings: 2, minutes, ingredients, steps,
    reason: 'Edited recipe', createdAt: '2026-12-26T12:00:00Z',
  };
}

function cook(id, cookedAt) {
  return { id, dishId: DISH, versionId: V2, title: 'Test omelette', cookedAt, eaterIds: [] };
}

function makeApi(rpc, options = {}) {
  const fake = createFakeSupabase({ rpc, ...options });
  const api = createSupabaseApi({ client: fake.client, householdId: HH });
  return { api, fake };
}

test('saveRecipeVersion sends trimmed recipe fields and maps the new version', async () => {
  const calls = [];
  const { api } = makeApi({
    async save_recipe_version(args) {
      calls.push(args);
      return { data: version(V2, 2, args.minutes), error: null };
    },
  });
  const saved = await api.saveRecipeVersion({
    dishId: DISH, baseVersionId: V1, name: '  Test omelette  ', servings: 2, minutes: 12,
    ingredients, steps, reason: '  Longer timer  ',
  });
  assert.equal(saved.id, V2);
  assert.equal(saved.number, 2);
  assert.deepEqual(calls[0], {
    household: HH, dish: DISH, base_version: V1, recipe_name: 'Test omelette',
    servings: 2, minutes: 12, ingredients, steps, reason: 'Longer timer',
  });
  await assert.rejects(
    () => api.saveRecipeVersion({ dishId: DISH, baseVersionId: V1, name: ' ', servings: 2, minutes: 10, ingredients, steps }),
    (error) => error instanceof DataError && error.code === 'invalid_input',
  );
});

test('saveRecipeVersion maps stale base version to a conflict error', async () => {
  const { api } = makeApi({
    async save_recipe_version() {
      return { data: null, error: { code: '40001', message: 'This recipe changed on another device.', status: 400 } };
    },
  });
  await assert.rejects(
    () => api.saveRecipeVersion({ dishId: DISH, baseVersionId: V1, name: 'Test', servings: 2, minutes: 10, ingredients, steps }),
    (error) => error instanceof DataError && error.code === 'conflict' && error.remoteCode === '40001',
  );
});

test('deleteRecipe validates input and calls the soft-delete RPC', async () => {
  const calls = [];
  const { api } = makeApi({
    async delete_recipe(args) {
      calls.push(args);
      return { data: null, error: null };
    },
  });
  await api.deleteRecipe(DISH);
  assert.deepEqual(calls, [{ household: HH, dish: DISH }]);
  await assert.rejects(() => api.deleteRecipe('  '), (error) => error instanceof DataError && error.code === 'invalid_input');
});

test('addDishToList chooses the scaled RPC only for non-unit scales', async () => {
  const calls = [];
  const { api } = makeApi({
    async add_recipe_to_list(args) {
      calls.push({ name: 'add_recipe_to_list', args });
      return { data: null, error: null };
    },
    async add_scaled_recipe_to_list(args) {
      calls.push({ name: 'add_scaled_recipe_to_list', args });
      return { data: null, error: null };
    },
  });
  await api.addDishToList(DISH);
  await api.addDishToList(DISH, 2.5);
  assert.deepEqual(calls, [
    { name: 'add_recipe_to_list', args: { household: HH, dish: DISH } },
    { name: 'add_scaled_recipe_to_list', args: { household: HH, dish: DISH, scale: 2.5 } },
  ]);
  await assert.rejects(() => api.addDishToList(DISH, 0), (error) => error instanceof DataError && error.code === 'invalid_input');
  await assert.rejects(() => api.addDishToList(DISH, 25), (error) => error instanceof DataError && error.code === 'invalid_input');
});

test('clearCheckedShopping returns the removed count and rejects malformed replies', async () => {
  const calls = [];
  const { api } = makeApi({
    async clear_checked_shopping_items(args) {
      calls.push(args);
      return { data: 3, error: null };
    },
  });
  assert.equal(await api.clearCheckedShopping(), 3);
  assert.deepEqual(calls, [{ household: HH }]);
  const malformed = makeApi({ async clear_checked_shopping_items() { return { data: 'three', error: null }; } });
  await assert.rejects(() => malformed.api.clearCheckedShopping(), (error) => error instanceof DataError && error.code === 'invalid_response');
});

test('cookHistoryPage sends paired cursor fields and validates pages', async () => {
  const calls = [];
  const { api } = makeApi({
    async recipe_cook_history(args) {
      calls.push(args);
      return { data: [cook(COOK, '2026-12-20T19:15:00Z')], error: null };
    },
  }, { tables: { cooks: [] } });
  const rows = await api.cookHistoryPage({ beforeAt: '2026-12-21T00:00:00Z', beforeId: COOK, pageSize: 2 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, COOK);
  assert.deepEqual(calls, [{
    household: HH, before_at: '2026-12-21T00:00:00Z', before_id: COOK, page_size: 2,
  }]);
  await assert.rejects(() => api.cookHistoryPage({ beforeAt: '2026-12-21T00:00:00Z' }), (error) => error instanceof DataError && error.code === 'invalid_input');
  await assert.rejects(() => api.cookHistoryPage({ pageSize: 0 }), (error) => error instanceof DataError && error.code === 'invalid_input');
});

test('provisionStarterRecipes returns a count and rejects negative replies', async () => {
  const calls = [];
  const { api } = makeApi({
    async provision_starter_recipes(args) {
      calls.push(args);
      return { data: 20, error: null };
    },
  });
  assert.equal(await api.provisionStarterRecipes(), 20);
  assert.deepEqual(calls, [{ household: HH }]);
  const malformed = makeApi({ async provision_starter_recipes() { return { data: -1, error: null }; } });
  await assert.rejects(() => malformed.api.provisionStarterRecipes(), (error) => error instanceof DataError && error.code === 'invalid_response');
});

test('Dishlist operations validate inputs and map records', async () => {
  const calls = [];
  const { api } = makeApi({
    async get_dishlists(args) {
      calls.push({ name: 'get_dishlists', args });
      return { data: [{ id: LIST, name: 'Sunday', dishIds: [DISH], createdAt: '2026-12-26T12:00:00Z' }], error: null };
    },
    async create_dishlist(args) {
      calls.push({ name: 'create_dishlist', args });
      return { data: { id: LIST, name: args.list_name, dishIds: [], createdAt: '2026-12-26T12:00:00Z' }, error: null };
    },
    async set_dishlist_dish(args) {
      calls.push({ name: 'set_dishlist_dish', args });
      return { data: null, error: null };
    },
    async delete_dishlist(args) {
      calls.push({ name: 'delete_dishlist', args });
      return { data: null, error: null };
    },
  });
  const lists = await api.listDishlists();
  assert.deepEqual(lists, [{ id: LIST, name: 'Sunday', dishIds: [DISH], createdAt: '2026-12-26T12:00:00Z' }]);
  const created = await api.createDishlist('  Sunday  ');
  assert.equal(created.name, 'Sunday');
  await api.setDishlistDish(LIST, DISH, true);
  await api.deleteDishlist(LIST);
  assert.deepEqual(calls, [
    { name: 'get_dishlists', args: { household: HH } },
    { name: 'create_dishlist', args: { household: HH, list_name: 'Sunday' } },
    { name: 'set_dishlist_dish', args: { household: HH, dishlist: LIST, dish: DISH, included: true } },
    { name: 'delete_dishlist', args: { household: HH, dishlist: LIST } },
  ]);
  await assert.rejects(() => api.createDishlist(' '), (error) => error instanceof DataError && error.code === 'invalid_input');
  await assert.rejects(() => api.setDishlistDish('', DISH, true), (error) => error instanceof DataError && error.code === 'invalid_input');
  const malformed = makeApi({ async get_dishlists() { return { data: [{ id: LIST, dishIds: [] }], error: null }; } });
  await assert.rejects(() => malformed.api.listDishlists(), (error) => error instanceof DataError && error.code === 'invalid_response');
});
