import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ALLERGEN_REMINDER,
  allergenGroupDefinitions,
  COMPOUND_DEFINITIONS,
  matchesAllergen,
} from '../_shared/allergen-dictionary.mjs';

const migration = readFileSync(
  new URL('../../migrations/20261226164000_allergen_dictionary.sql', import.meta.url),
  'utf8',
);

function generatedBlock(begin, end) {
  const start = migration.indexOf(begin);
  const stop = migration.indexOf(end);
  assert.ok(start >= 0 && stop > start, `missing ${begin} .. ${end}`);
  return migration.slice(start + begin.length, stop);
}

test('the C6 migration group definitions match the shared allergen dictionary', () => {
  const lines = generatedBlock(
    '-- BEGIN GENERATED GROUP VALUES',
    '-- END GENERATED GROUP VALUES',
  ).trim().split('\n').filter((line) => line.trim() !== '');
  const parsed = new Map();
  for (const line of lines) {
    const match = /^\s*\('([a-z_]+)', butterthumb_private\.food_lexemes\('([^']*)'\)(?: \|\| array\[([^\]]*)\]::text\[\])?\),?$/.exec(line);
    assert.ok(match, `could not parse generated group line: ${line}`);
    const singles = match[2].split(/\s+/).filter(Boolean);
    const compounds = match[3] ? [...match[3].matchAll(/'([^']+)'/g)].map((item) => item[1]) : [];
    parsed.set(match[1], { singles, compounds });
  }
  const expected = allergenGroupDefinitions();
  assert.equal(parsed.size, expected.length);
  for (const group of expected) {
    assert.ok(parsed.has(group.id), `missing SQL group ${group.id}`);
    const actual = parsed.get(group.id);
    assert.deepEqual(actual.singles, group.singleTerms, `${group.id} single terms differ`);
    assert.deepEqual(actual.compounds, group.compoundTokens, `${group.id} compound tokens differ`);
  }
  assert.ok(migration.includes(ALLERGEN_REMINDER), 'C6 reason reminder matches the shared constant');
});

test('the C6 migration compound tokens match the shared dictionary', () => {
  const tokens = [...generatedBlock(
    '-- BEGIN GENERATED COMPOUND TOKENS',
    '-- END GENERATED COMPOUND TOKENS',
  ).matchAll(/'([a-z0-9_]+)'/g)].map((match) => match[1]);
  assert.deepEqual(tokens, COMPOUND_DEFINITIONS.map(({ token }) => token));
});

test('compound tokens do not leak generic words into unrelated allergies', () => {
  assert.equal(matchesAllergen('Tomato sauce', 'gluten'), false);
  assert.equal(matchesAllergen('Tomato sauce', 'dairy'), false);
  assert.equal(matchesAllergen('Soy sauce', 'wheat'), true);
  assert.equal(matchesAllergen('Soy sauce', 'soy'), true);
  assert.equal(matchesAllergen('Vegetable stock', 'celery'), true);
  assert.equal(matchesAllergen('Worcestershire sauce', 'fish'), true);
  assert.equal(matchesAllergen('Crème fraîche', 'dairy'), true);
  assert.equal(matchesAllergen('Dried apricots', 'sulphites'), true);
});

test('the dictionary catches every confirmed compound, derived and alternative name', () => {
  const cases = [
    ['gluten', 'Orzo'],
    ['wheat', 'Soy sauce'],
    ['celery', 'Vegetable stock'],
    ['fish', 'Worcestershire sauce'],
    ['sesame', 'Hummus'],
    ['tree nuts', 'Pesto'],
    ['peanuts', 'Satay sauce'],
    ['egg', 'Albumen powder'],
    ['dairy', 'Whey powder'],
    ['tree nuts', 'Marzipan'],
    ['gluten', 'Malt vinegar'],
    ['dairy', 'Parmesan'],
    ['dairy', 'Casein'],
    ['dairy', 'Pesto'],
    ['egg', 'Mayonnaise'],
    ['tree nuts', 'Praline'],
    ['sesame', 'Houmous'],
    ['peanuts', 'Groundnut paste'],
    ['fish', 'Caesar dressing'],
    ['shellfish', 'Prawns'],
    ['shellfish', 'Oyster sauce'],
    ['soy', 'Miso'],
    ['gluten', 'Penne'],
    ['mustard', 'Wholegrain mustard'],
    ['sulphites', 'Chorizo'],
    ['sulphites', 'Dried apricots'],
    ['corn', 'Polenta'],
    ['lupin', 'Lupin flour'],
    ['seafood', 'Prawns'],
    ['seafood', 'Salmon'],
    ['shell fish', 'Prawns'],
    ['shellfish', 'Seafood mix'],
    ['nuts', 'Peanuts'],
  ];
  for (const [allergy, food] of cases) {
    assert.equal(matchesAllergen(food, allergy), true, `${allergy} must catch ${food}`);
  }
});

test('the reminder asks for label checks and cross-contamination and never claims safety', () => {
  assert.match(ALLERGEN_REMINDER, /label/i);
  assert.match(ALLERGEN_REMINDER, /cross-contamination/i);
  assert.doesNotMatch(ALLERGEN_REMINDER, /\bsafe\b/i);
});
