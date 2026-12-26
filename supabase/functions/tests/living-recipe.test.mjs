import assert from 'node:assert/strict';
import test from 'node:test';
import { proposeRecipeEdits } from '../_shared/living-recipe.mjs';

function recipe() {
  return {
    id: 'v1',
    dishId: 'd1',
    number: 1,
    servings: 4,
    minutes: 75,
    ingredients: [
      { id: 'salt', name: 'Salt', quantity: 2, unit: 'tsp', estimated: false },
      { id: 'sugar', name: 'Sugar', quantity: 40, unit: 'g', estimated: false },
      { id: 'tomatoes', name: 'Chopped tomatoes', quantity: 4, unit: 'piece', estimated: false },
      { id: 'pork', name: 'Pork shoulder, bone in, skin scored', quantity: 1000, unit: 'g', estimated: false },
      { id: 'butter', name: 'Butter', quantity: 20, unit: 'g', estimated: false },
      { id: 'parsley', name: 'Fresh parsley', quantity: 10, unit: 'g', estimated: false },
      { id: 'peanuts', name: 'Peanuts', quantity: 50, unit: 'g', estimated: false },
    ],
    steps: [
      { id: 'roast', text: 'Roast the chicken.', timerSeconds: 3600, safetyNote: 'Reach 74°C.' },
      { id: 'serve', text: 'Serve hot.' },
    ],
    createdAt: '2026-12-26T12:00:00Z',
  };
}

test('handles mixed fractions, plural names and descriptive ingredient labels without inventing IDs', () => {
  const version = recipe();
  const fraction = proposeRecipeEdits({ version, feedback: 'Use 1 1/2 tsp of salt.' });
  assert.deepEqual(fraction.changes, [
    { target: 'ingredient', targetId: 'salt', field: 'quantity', from: 2, to: 1.5 },
  ]);

  const plural = proposeRecipeEdits({ version, feedback: 'Use half as much tomatoes.' });
  assert.deepEqual(plural.changes, [
    { target: 'ingredient', targetId: 'tomatoes', field: 'quantity', from: 4, to: 2 },
  ]);

  const converted = proposeRecipeEdits({ version, feedback: 'Use 0.8 kg of pork shoulder.' });
  assert.deepEqual(converted.changes, [
    { target: 'ingredient', targetId: 'pork', field: 'quantity', from: 1000, to: 800 },
  ]);

  const equivalent = proposeRecipeEdits({ version, feedback: 'Make the sugar 0.04 kg instead.' });
  assert.deepEqual(equivalent.changes, []);
  const changedEquivalent = proposeRecipeEdits({ version, feedback: 'Use 0.02 kg sugar instead.' });
  assert.deepEqual(changedEquivalent.changes, [
    { target: 'ingredient', targetId: 'sugar', field: 'quantity', from: 40, to: 20 },
  ]);

  const knownIds = new Set([...version.ingredients, ...version.steps].map(({ id }) => id));
  for (const result of [fraction, plural, converted, changedEquivalent]) {
    for (const edit of result.changes) assert.ok(knownIds.has(edit.targetId));
  }
});

test('accepts number words and trailing more, but keeps safety timers from shrinking', () => {
  const version = recipe();
  const longer = proposeRecipeEdits({ version, feedback: 'Give the roast ten minutes more.' });
  assert.deepEqual(longer.changes, [
    { target: 'step', targetId: 'roast', field: 'timerSeconds', from: 3600, to: 4200 },
  ]);

  const shorter = proposeRecipeEdits({ version, feedback: 'Roast for 45 minutes.' });
  assert.deepEqual(shorter.changes, []);
  assert.match(shorter.reason, /food-safety check.*(?:60 minutes|1 hour) or longer/i);
});

test('serving text edits only use listed ingredients and avoid household allergens', () => {
  const version = recipe();
  const added = proposeRecipeEdits({
    version,
    feedback: 'Change the serving step to “Serve hot with parsley.”',
  });
  assert.deepEqual(added.changes, [
    { target: 'step', targetId: 'serve', field: 'text', from: 'Serve hot.', to: 'Serve hot with parsley.' },
  ]);

  const dairy = proposeRecipeEdits({
    version,
    feedback: 'Change the serving step to “Serve hot with butter.”',
    allergies: ['dairy'],
  });
  assert.deepEqual(dairy.changes, []);

  const peanut = proposeRecipeEdits({
    version,
    feedback: 'Change the serving step to “Serve hot with peanuts.”',
    allergies: ['peanut'],
  });
  assert.deepEqual(peanut.changes, []);

  const unlisted = proposeRecipeEdits({
    version,
    feedback: 'Change the serving step to “Serve hot with basil.”',
  });
  assert.deepEqual(unlisted.changes, []);
});
