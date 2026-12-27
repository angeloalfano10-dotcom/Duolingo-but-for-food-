import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
        try {
          return nextResolve(specifier + '.ts', context);
        } catch {
          // Fall through to the original resolution error.
        }
      }
      throw error;
    }
  },
});

const { detectAllergensForDish, normalizeAllergenName } = await import('../../core/allergens.ts');
const { getTonightPicksFromState } = await import('../../core/tonightEngine.ts');
const { SEED_DISHES, SEED_KITCHEN_PROFILE, SEED_PEOPLE, SEED_SHOPPING_ITEMS, SEED_VERSIONS } = await import('../../core/seedData.ts');

const kitchenProfile = {
  appliances: ['oven', 'stovetop'],
  ovenOffsetMinutes: 0,
  ovenTempNote: '',
  defaultUnitSystem: 'metric',
  skillStyle: 'helpful',
};

function ingredient(id, name) {
  return { id, name, quantity: 1, unit: 'piece', estimated: false };
}

function version(id, dishId, number, ingredients, minutes = 20) {
  return {
    id,
    dishId,
    number,
    servings: 2,
    minutes,
    ingredients,
    steps: [{ id: `${id}-step`, text: 'Cook it.' }],
    createdAt: '2026-12-20T00:00:00Z',
  };
}

function dish(id, name, currentVersionId, extras = {}) {
  return {
    id,
    name,
    currentVersionId,
    timesMade: 0,
    tags: [],
    dishlistIds: [],
    minutes: 20,
    effort: 'easy',
    ...extras,
  };
}

test('allergen matching caches safely while preserving exclusions, aliases and custom terms', () => {
  assert.equal(normalizeAllergenName('Peanuts'), 'peanut');
  assert.equal(normalizeAllergenName('shell_fish'), 'shellfish');
  assert.equal(normalizeAllergenName('chickpeas'), 'chickpeas');
  assert.equal(normalizeAllergenName('   '), '');

  const dishVersion = version('v1', 'd1', 1, [
    ingredient('i1', 'Satay sauce'),
    ingredient('i2', 'Coconut milk'),
    ingredient('i3', 'Hummus'),
    ingredient('i4', 'Eggplant'),
    ingredient('i5', 'Chickpea flour'),
  ]);
  const people = [
    {
      id: 'p1',
      name: 'Sam',
      allergies: ['peanuts', 'sesame', 'dairy', 'egg', 'chickpeas'],
      dislikes: [],
      loves: [],
      isActiveTonight: true,
    },
    { id: 'p2', name: 'No allergies', allergies: [], dislikes: [], loves: [], isActiveTonight: true },
  ];
  const first = detectAllergensForDish(dishVersion, people);
  const second = detectAllergensForDish(dishVersion, people);
  assert.deepEqual(first, second);
  assert.deepEqual(
    first.map((alert) => [alert.allergen, alert.ingredientName, alert.personNames]),
    [
      ['peanuts', 'Satay sauce', ['Sam']],
      ['sesame', 'Hummus', ['Sam']],
      ['chickpeas', 'Chickpea flour', ['Sam']],
    ],
  );
  assert.equal(first.some((alert) => alert.ingredientName === 'Coconut milk'), false);
  assert.equal(first.some((alert) => alert.ingredientName === 'Eggplant'), false);
});

test('Tonight picks preserve deterministic scores, allergy ordering, missing items and version fallback', () => {
  const people = [
    { id: 'eater', name: 'Sam', allergies: ['peanuts'], dislikes: ['mushroom'], loves: ['lemon'], isActiveTonight: true },
    { id: 'inactive', name: 'Nan', allergies: ['shellfish'], dislikes: [], loves: ['prawns'], isActiveTonight: false },
  ];
  const dishes = [
    dish('d-peanut', 'Peanut noodles', 'v-peanut', { timesMade: 8, lastMadeAt: '2026-12-25T00:00:00Z' }),
    dish('d-rice', 'Lemon rice', 'v-rice', { dishlistIds: ['quick'] }),
    dish('d-fast', 'Quick tomato soup', 'v-fast-missing', { dishlistIds: ['quick'] }),
  ];
  const versions = [
    version('v-peanut', 'd-peanut', 1, [ingredient('i1', 'Peanuts'), ingredient('i2', 'Noodles')]),
    version('v-rice', 'd-rice', 1, [ingredient('i1', 'Rice'), ingredient('i2', 'Lemon')], 15),
    // Current pointer is deliberately missing; the engine falls back to the highest version.
    version('v-fast-1', 'd-fast', 1, [ingredient('i1', 'Tomatoes')], 40),
    version('v-fast-2', 'd-fast', 2, [ingredient('i1', 'Tomatoes')], 12),
  ];
  const shoppingItems = [
    { id: 's1', name: ' lemons ', unit: 'piece', quantity: null, aisle: 'Produce', checked: false, probablyHave: false },
    { id: 's2', name: 'Tomatoes', unit: 'piece', quantity: null, aisle: 'Produce', checked: false, probablyHave: false },
    { id: 's3', name: 'Rice', unit: 'piece', quantity: null, aisle: 'Cupboard', checked: true, probablyHave: false },
  ];
  const snapshot = JSON.stringify({ dishes, versions, people, shoppingItems });
  const options = { mode: 'normal', now: new Date('2026-12-26T16:30:00Z') };
  const picks = getTonightPicksFromState({
    dishes, versions, people, kitchenProfile, shoppingItems, options,
  });
  assert.equal(JSON.stringify({ dishes, versions, people, shoppingItems }), snapshot);
  assert.equal(picks.length, 3);
  const peanutPick = picks.find((pick) => pick.dish.id === 'd-peanut');
  assert.ok(peanutPick);
  assert.deepEqual(peanutPick.allergens.map((alert) => alert.allergen), ['peanuts']);
  assert.equal(picks[0].dish.id === 'd-peanut', false, 'allergen dish is demoted');
  const ricePick = picks.find((pick) => pick.dish.id === 'd-rice');
  assert.deepEqual(ricePick.missing, ['lemon']);
  assert.equal(ricePick.version.number, 1);
  const fastPick = picks.find((pick) => pick.dish.id === 'd-fast');
  assert.equal(fastPick.version.number, 2);
  assert.equal(fastPick.minutes, 12);
  assert.deepEqual(fastPick.missing, ['tomatoes']);

  const quickOnly = getTonightPicksFromState({
    dishes,
    versions,
    people,
    kitchenProfile,
    shoppingItems,
    options: { mode: 'quick', dishlistId: 'quick', excludeAllergens: true, now: options.now },
  });
  assert.deepEqual(quickOnly.map((pick) => pick.dish.id).sort(), ['d-fast', 'd-rice']);
  assert.deepEqual(
    quickOnly.map((pick) => pick.dish.id),
    getTonightPicksFromState({
      dishes,
      versions,
      people,
      kitchenProfile,
      shoppingItems,
      options: { mode: 'quick', dishlistId: 'quick', excludeAllergens: true, now: options.now },
    }).map((pick) => pick.dish.id),
  );
});

test('seed Tonight selection remains stable across repeated shared-cache calls', () => {
  const people = SEED_PEOPLE.filter((person) => person.isActiveTonight);
  const input = {
    dishes: SEED_DISHES,
    versions: SEED_VERSIONS,
    people: SEED_PEOPLE,
    kitchenProfile: SEED_KITCHEN_PROFILE,
    shoppingItems: SEED_SHOPPING_ITEMS,
    options: { mode: 'normal', now: new Date('2026-12-26T16:30:00Z') },
  };
  const first = getTonightPicksFromState(input);
  const second = getTonightPicksFromState(input);
  assert.deepEqual(second.map((pick) => [pick.dish.id, pick.matchScore, pick.missing]), first.map((pick) => [pick.dish.id, pick.matchScore, pick.missing]));
  assert.ok(first.length > 0);
  assert.equal(new Set(first.map((pick) => pick.dish.id)).size, first.length);
  assert.ok(people.length > 0);
});

test('allergen caches stay bounded under eviction without changing food-safety results', () => {
  const ingredients = Array.from({ length: 4300 }, (_, index) => ingredient(
    `i${index}`,
    index % 10 === 0 ? `Satay sauce ${index}` : index % 10 === 1 ? `Coconut milk ${index}` : `Ingredient ${index}`,
  ));
  const knownVersion = version('v-known', 'd-known', 1, ingredients);
  const people = [{
    id: 'p', name: 'Sam', allergies: ['peanuts', 'dairy'],
    dislikes: [], loves: [], isActiveTonight: true,
  }];
  const expected = detectAllergensForDish(knownVersion, people);
  assert.equal(expected.length, 430);
  assert.ok(expected.every((alert) => alert.allergen === 'peanuts' && alert.personNames[0] === 'Sam'));
  assert.equal(expected.some((alert) => alert.ingredientName.startsWith('Coconut milk')), false,
    'coconut milk exclusions remain intact after ingredient cache eviction');

  // More than MAX_REGEX_CACHE distinct custom allergy terms evict compiled regexes.
  const customPeople = Array.from({ length: 4200 }, (_, index) => ({
    id: `p${index}`,
    name: `Person ${index}`,
    allergies: [`custom${index}`],
    dislikes: [],
    loves: [],
    isActiveTonight: true,
  }));
  const firstMatch = detectAllergensForDish(
    version('v-custom', 'd-custom', 1, [ingredient('x', 'Custom100')]),
    customPeople,
  );
  assert.deepEqual(firstMatch.map((alert) => [alert.allergen, alert.personNames]), [
    ['custom100', ['Person 100']],
  ]);
  const afterEviction = detectAllergensForDish(
    version('v-custom-2', 'd-custom-2', 1, [ingredient('y', 'Custom4199')]),
    customPeople,
  );
  assert.deepEqual(afterEviction.map((alert) => [alert.allergen, alert.personNames]), [
    ['custom4199', ['Person 4199']],
  ]);

  // Known-allergen matching and exclusions are unchanged after both caches have evicted.
  const again = detectAllergensForDish(knownVersion, people);
  assert.deepEqual(again, expected);
  const repeated = detectAllergensForDish(knownVersion, people);
  assert.deepEqual(repeated, expected);
});
