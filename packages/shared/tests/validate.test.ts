import assert from 'node:assert/strict';
import test from 'node:test';

import { createSampleApi } from '../src/api.js';
import { SAMPLE_DISHES, SAMPLE_PEOPLE, SAMPLE_VERSIONS } from '../src/sample.js';
import type { Cook, Dish, Ingredient, Person, Version } from '../src/types.js';
import {
  parseApi,
  parseChange,
  parseCook,
  parseDish,
  parseDishWithVersion,
  parseIngredient,
  parseListItem,
  parseLookAnswer,
  parsePerson,
  parseProposal,
  parseStep,
  parseTonightPick,
  parseVersion,
  safeParse,
  ValidationError,
} from '../src/validate.js';

const goodIngredient: Ingredient = {
  id: 'ing_1',
  name: 'Salt',
  quantity: 2,
  unit: 'tsp',
  estimated: false,
};

const goodVersion = SAMPLE_VERSIONS[0]!;
const goodDish = SAMPLE_DISHES[0]!;
const goodPerson = SAMPLE_PEOPLE[0]!;

test('ingredient: accepts null quantity and every unit', () => {
  assert.deepEqual(parseIngredient({ ...goodIngredient, quantity: null }), {
    ...goodIngredient,
    quantity: null,
  });
  assert.equal(parseIngredient({ ...goodIngredient, unit: 'to_taste' }).unit, 'to_taste');
});

test('ingredient: rejects unknown units, bad quantities and missing names', () => {
  assert.throws(
    () => parseIngredient({ ...goodIngredient, unit: 'cups' }),
    /unit: expected one of g, ml/,
  );
  assert.throws(() => parseIngredient({ ...goodIngredient, quantity: 0 }), /quantity/);
  assert.throws(() => parseIngredient({ ...goodIngredient, quantity: -2 }), /quantity/);
  assert.throws(() => parseIngredient({ ...goodIngredient, quantity: '2' }), /quantity/);
  assert.throws(() => parseIngredient({ ...goodIngredient, name: '   ' }), /name/);
  assert.throws(() => parseIngredient({ ...goodIngredient, estimated: 'no' }), /estimated/);
  assert.throws(() => parseIngredient(null), /expected an object/);
});

test('step: timer must be a whole number of seconds, text is required', () => {
  const step = parseStep({
    id: 's1',
    text: 'Roast it.',
    timerSeconds: 1600,
    lookFor: 'Deep brown.',
    safetyNote: 'Piping hot.',
    why: 'Crisp skin.',
  });
  assert.equal(step.timerSeconds, 1600);
  assert.throws(() => parseStep({ id: 's1', text: 'Roast it.', timerSeconds: 0 }), /timerSeconds/);
  assert.throws(() => parseStep({ id: 's1', text: 'Roast it.', timerSeconds: 1.5 }), /timerSeconds/);
  assert.throws(() => parseStep({ id: 's1', text: '' }), /text/);
});

test('dish: accepts the samples, rejects bad counts and versions', () => {
  assert.deepEqual(parseDish(goodDish), goodDish);
  assert.throws(() => parseDish({ ...goodDish, timesMade: -1 }), /timesMade/);
  assert.throws(() => parseDish({ ...goodDish, timesMade: 1.5 }), /timesMade/);
  assert.throws(() => parseDish({ ...goodDish, currentVersionId: '' }), /currentVersionId/);
  assert.throws(() => parseDish({ ...goodDish, lastMadeAt: 'yesterday' }), /lastMadeAt/);
  const minimal: Dish = {
    id: 'd',
    householdId: 'h',
    name: 'Toast',
    currentVersionId: 'v',
    timesMade: 0,
  };
  assert.deepEqual(parseDish(minimal), minimal);
});

test('version: rejects empty steps, bad numbers and collects every problem at once', () => {
  assert.deepEqual(parseVersion(goodVersion), goodVersion);
  assert.throws(
    () => parseVersion({ ...goodVersion, steps: [] }),
    /version\.steps: expected at least one step/,
  );
  assert.throws(() => parseVersion({ ...goodVersion, servings: 0 }), /servings/);
  assert.throws(() => parseVersion({ ...goodVersion, minutes: -5 }), /minutes/);
  assert.throws(() => parseVersion({ ...goodVersion, number: 0 }), /number/);
  assert.throws(() => parseVersion({ ...goodVersion, createdAt: 'soon' }), /createdAt/);

  const err = safeParse(parseVersion, {
    ...goodVersion,
    servings: 0,
    ingredients: [{ ...goodIngredient, unit: 'cups' }],
  });
  assert.equal(err.ok, false);
  if (!err.ok) {
    assert.equal(err.problems.length, 2);
    assert.match(err.problems.join('\n'), /servings/);
    assert.match(err.problems.join('\n'), /ingredients\[0\]\.unit/);
  }
});

test('change: an ingredient change may only change quantity, a step change never does', () => {
  assert.deepEqual(
    parseChange({ target: 'ingredient', targetId: 'i', field: 'quantity', from: 2, to: 1.5 }),
    { target: 'ingredient', targetId: 'i', field: 'quantity', from: 2, to: 1.5 },
  );
  assert.deepEqual(
    parseChange({ target: 'step', targetId: 's', field: 'text', from: 'old', to: 'new' }),
    { target: 'step', targetId: 's', field: 'text', from: 'old', to: 'new' },
  );
  assert.throws(
    () => parseChange({ target: 'ingredient', targetId: 'i', field: 'text', from: 'a', to: 'b' }),
    /ingredient change can only change quantity/,
  );
  assert.throws(
    () => parseChange({ target: 'step', targetId: 's', field: 'quantity', from: 1, to: 2 }),
    /step change can only change timerSeconds or text/,
  );
  assert.throws(
    () => parseChange({ target: 'step', targetId: 's', field: 'timerSeconds', from: 300, to: 0 }),
    /at least 1 second/,
  );
  assert.throws(
    () => parseChange({ target: 'step', targetId: 's', field: 'text', from: null, to: null }),
    /change\.to/,
  );
  assert.deepEqual(
    parseChange({ target: 'step', targetId: 's', field: 'timerSeconds', from: 300, to: '600' }),
    { target: 'step', targetId: 's', field: 'timerSeconds', from: 300, to: '600' },
  );
});

test('proposal: high confidence needs a change, low confidence may have none', () => {
  const base = {
    id: 'pr',
    dishId: 'd',
    baseVersionId: 'v',
    reason: 'Try again.',
  };
  assert.throws(
    () => parseProposal({ ...base, changes: [], confidence: 'high' }),
    /high-confidence proposal needs at least one change/,
  );
  assert.deepEqual(parseProposal({ ...base, changes: [], confidence: 'low' }).changes, []);
  assert.throws(
    () => parseProposal({ ...base, changes: [], confidence: 'sure' }),
    /confidence/,
  );
  assert.throws(
    () =>
      parseProposal({
        ...base,
        confidence: 'high',
        changes: [{ target: 'ingredient', targetId: 'i', field: 'quantity', from: 1, to: 2 }],
        reason: '',
      }),
    /reason/,
  );
});

test('cook, person, list item and tonight pick', () => {
  const cook: Cook = {
    id: 'c',
    title: 'Roast chicken',
    cookedAt: '2026-12-24T18:05:00Z',
    eaterIds: ['p_ben'],
  };
  assert.deepEqual(parseCook(cook), cook);
  assert.throws(() => parseCook({ ...cook, eaterIds: ['p_ben', 3] }), /eaterIds\[1\]/);
  assert.throws(() => parseCook({ ...cook, cookedAt: 'Christmas' }), /cookedAt/);
  assert.throws(() => parseCook({ ...cook, feedback: '' }), /feedback/);

  const person: Person = { id: 'p', name: 'Sam', allergies: ['peanuts'], dislikes: [], loves: [] };
  assert.deepEqual(parsePerson(person), person);
  assert.throws(() => parsePerson({ ...person, allergies: undefined }), /allergies/);

  const item = {
    id: 'l',
    name: 'Tomatoes',
    amount: '',
    aisle: 'Produce',
    forDishes: ['d'],
    probablyHave: false,
    ticked: true,
  };
  assert.deepEqual(parseListItem(item), item);
  const named = { ...item, tickedByName: 'Sam' };
  assert.deepEqual(parseListItem(named), named);
  assert.throws(() => parseListItem({ ...item, tickedByName: '   ' }), /tickedByName/);
  assert.throws(() => parseListItem({ ...item, tickedByName: 3 }), /tickedByName/);
  assert.throws(() => parseListItem({ ...item, ticked: 'yes' }), /ticked/);
  assert.throws(() => parseListItem({ ...item, amount: 2 }), /amount/);

  const pick = { dishId: 'd', reason: '22 minutes.', missing: [], minutes: 22 };
  assert.deepEqual(parseTonightPick(pick), pick);
  assert.throws(() => parseTonightPick({ ...pick, reason: '' }), /reason/);
  assert.throws(() => parseTonightPick({ ...pick, minutes: 22.5 }), /minutes/);
});

test('look answer: verdict must be one of the four, addSeconds a positive whole number', () => {
  assert.equal(
    parseLookAnswer({ verdict: 'ready', headline: "That's done.", detail: 'Deep brown.' })
      .verdict,
    'ready',
  );
  assert.equal(
    parseLookAnswer({
      verdict: 'not_yet',
      headline: 'Not yet.',
      detail: 'Give it longer.',
      addSeconds: 300,
    }).addSeconds,
    300,
  );
  assert.throws(
    () => parseLookAnswer({ verdict: 'safe', headline: 'Safe.', detail: 'Eat it.' }),
    /verdict/,
  );
  assert.throws(
    () =>
      parseLookAnswer({
        verdict: 'fix_it',
        headline: 'Bit watery.',
        detail: 'Bubble it down.',
        addSeconds: 0,
      }),
    /addSeconds/,
  );
});

test('dish with version: checks the dish, the version and the optional previous one', () => {
  const copy = SAMPLE_VERSIONS[0]!;
  const older: Version = { ...copy, id: 'v_older', number: 0 };
  assert.equal(parseDishWithVersion({ dish: goodDish, version: goodVersion }).previous, undefined);
  assert.equal(
    parseDishWithVersion({ dish: goodDish, version: goodVersion, previous: { ...older, number: 1 } })
      .previous?.id,
    'v_older',
  );
  const bad = safeParse(parseDishWithVersion, {
    dish: { ...goodDish, name: '' },
    version: { ...goodVersion, minutes: 0 },
  });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.problems.length, 2);
});

test('api: every method must be there and be a function', () => {
  assert.doesNotThrow(() => parseApi(createSampleApi()));
  const partial = { ...createSampleApi(), tickItem: 'yes' } as unknown;
  assert.throws(() => parseApi(partial), /api\.tickItem: expected a function/);
  assert.throws(() => parseApi({}), /api\.importDish/);
});

test('validation errors list every problem', () => {
  try {
    parseDish({ id: '', householdId: 'h', name: '', currentVersionId: 'v', timesMade: -1 });
    assert.fail('expected a throw');
  } catch (err) {
    assert.ok(err instanceof ValidationError);
    assert.equal(err.problems.length, 3);
  }
});

