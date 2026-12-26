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


test('ambiguity questions list the matched ingredients instead of assuming salt', () => {
  const version = recipe();
  version.ingredients.push({ id: 'passata', name: 'Tomato passata', quantity: 200, unit: 'g', estimated: false });
  const result = proposeRecipeEdits({ version, feedback: 'Use less tomato.' });
  assert.deepEqual(result.changes, []);
  assert.equal(result.confidence, 'low');
  assert.match(result.reason, /tomato/i);
  assert.match(result.reason, /tomatoes|passata/i);
  assert.doesNotMatch(result.reason, /salt/i);
});

test('ambiguous amount alternatives ask instead of picking one', () => {
  const version = recipe();
  for (const feedback of [
    'Use 1 or 2 tsp of salt.',
    'Use one or two teaspoons of salt.',
    'Roast it for 60 or 70 minutes.',
  ]) {
    const result = proposeRecipeEdits({ version, feedback });
    assert.deepEqual(result.changes, [], feedback);
    assert.equal(result.confidence, 'low', feedback);
    assert.match(result.reason, /\?$/, feedback);
  }
});

test('an unmatched shorter-time note asks about the shorter step, not the longer one', () => {
  const result = proposeRecipeEdits({ version: recipe(), feedback: 'Cook it 5 minutes less.' });
  assert.deepEqual(result.changes, []);
  assert.equal(result.confidence, 'low');
  assert.match(result.reason, /\?$/);
  assert.match(result.reason, /shorter/i);
  assert.doesNotMatch(result.reason, /longer/i);
});

test('negated feedback does not invert the requested change', () => {
  const version = recipe();
  for (const feedback of [
    "Don't change the salt.",
    "It wasn't too salty.",
    "Don't add more salt.",
    "Don't use less salt.",
  ]) {
    const result = proposeRecipeEdits({ version, feedback });
    assert.deepEqual(result.changes, [], feedback);
    assert.equal(result.confidence, 'low', feedback);
  }
  const mixed = proposeRecipeEdits({
    version,
    feedback: "Don't change the salt, but roast 10 minutes longer.",
  });
  assert.deepEqual(mixed.changes, [
    { target: 'step', targetId: 'roast', field: 'timerSeconds', from: 3600, to: 4200 },
  ]);
});

test('garnish suggestions block common allergen names and conservative groups', () => {
  const version = recipe();
  version.ingredients.push({ id: 'vinegar', name: 'Vinegar', quantity: 15, unit: 'ml', estimated: false });
  for (const [allergy, ingredient] of [['nuts', 'peanuts'], ['sulphites', 'vinegar']]) {
    const feedback = `Change the serving step to “Serve hot with ${ingredient}.”`;
    const allowed = proposeRecipeEdits({ version, feedback });
    assert.equal(allowed.changes.length, 1, `${ingredient} is listed and allowed without allergies`);
    const blocked = proposeRecipeEdits({ version, feedback, allergies: [allergy] });
    assert.deepEqual(blocked.changes, [], `${allergy} must block ${ingredient}`);
    assert.equal(blocked.confidence, 'low');
  }
});

test('seafood aliases, spelling variations and plurals block matching garnishes', () => {
  const version = recipe();
  version.ingredients.push(
    { id: 'prawns', name: 'Prawns', quantity: 200, unit: 'g', estimated: false },
    { id: 'whitefish', name: 'Whitefish', quantity: 200, unit: 'g', estimated: false },
    { id: 'seafood', name: 'Seafood mix', quantity: 200, unit: 'g', estimated: false },
  );
  const cases = [
    ['seafood', 'prawns'],
    ['seafood', 'seafood'],
    ['seafood', 'whitefish'],
    ['sea food', 'prawns'],
    ['shell fish', 'prawns'],
    ['shell-fish', 'prawns'],
    ['shellfish', 'seafood'],
    ['crustaceans', 'prawns'],
    ['prawns', 'prawns'],
    ['prawn', 'prawns'],
  ];
  for (const [allergy, garnish] of cases) {
    const feedback = `Change the serving step to “Serve hot with ${garnish}.”`;
    const allowed = proposeRecipeEdits({ version, feedback });
    assert.equal(allowed.changes.length, 1, `${garnish} is listed and allowed without allergies`);
    const blocked = proposeRecipeEdits({ version, feedback, allergies: [allergy] });
    assert.deepEqual(blocked.changes, [], `${allergy} must block ${garnish}`);
    assert.equal(blocked.confidence, 'low');
  }
  const safe = proposeRecipeEdits({
    version,
    feedback: 'Change the serving step to “Serve hot with parsley.”',
    allergies: ['seafood', 'shell fish'],
  });
  assert.equal(safe.changes.length, 1, 'a seafood allergy still allows a safe listed garnish');
});

test('shared allergen dictionary blocks compound garnishes and reminds about labels', () => {
  const version = recipe();
  version.ingredients.push(
    { id: 'parmesan', name: 'Parmesan', quantity: 40, unit: 'g', estimated: false },
    { id: 'orzo', name: 'Orzo', quantity: 200, unit: 'g', estimated: false },
    { id: 'pesto', name: 'Pesto', quantity: 3, unit: 'tbsp', estimated: false },
    { id: 'hummus', name: 'Hummus', quantity: 200, unit: 'g', estimated: false },
    { id: 'satay', name: 'Satay sauce', quantity: 2, unit: 'tbsp', estimated: false },
  );
  for (const [allergy, garnish] of [
    ['dairy', 'parmesan'],
    ['gluten', 'orzo'],
    ['tree nuts', 'pesto'],
    ['sesame', 'hummus'],
    ['peanut', 'satay sauce'],
  ]) {
    const feedback = `Change the serving step to “Serve hot with ${garnish}.”`;
    const allowed = proposeRecipeEdits({ version, feedback });
    assert.equal(allowed.changes.length, 1, `${garnish} is listed and allowed without allergies`);
    const blocked = proposeRecipeEdits({ version, feedback, allergies: [allergy] });
    assert.deepEqual(blocked.changes, [], `${allergy} must block ${garnish}`);
    assert.equal(blocked.confidence, 'low');
    assert.match(blocked.reason, /label/i);
    assert.match(blocked.reason, /cross-contamination/i);
    assert.doesNotMatch(blocked.reason, /\b(?:safe to eat|allergen[- ]free|free from)\b/i);
  }
  const notified = proposeRecipeEdits({
    version, feedback: 'Use 1 tsp of salt.', allergies: ['dairy'],
  });
  assert.equal(notified.changes.length, 1);
  assert.match(notified.reason, /label/i);
  assert.match(notified.reason, /cross-contamination/i);
  const control = proposeRecipeEdits({ version, feedback: 'Use 1 tsp of salt.' });
  assert.equal(control.reason, 'Try these small changes next time.');
});

test('safety-sensitive text cues protect timers and no-timer steps ask for the cue', () => {
  const version = recipe();
  version.steps.push({
    id: 'bake-cue',
    text: 'Bake the chicken until the centre reaches 74°C.',
    timerSeconds: 2700,
  });
  version.steps.push({
    id: 'cook-note',
    text: 'Cook the chicken.',
    safetyNote: 'The chicken must reach 74°C.',
  });
  const shorter = proposeRecipeEdits({ version, feedback: 'Bake it for 20 minutes.' });
  assert.deepEqual(shorter.changes, []);
  assert.equal(shorter.confidence, 'low');
  assert.match(shorter.reason, /food-safety check/i);
  assert.match(shorter.reason, /45 minutes or longer/i);

  const longer = proposeRecipeEdits({ version, feedback: 'Bake it for 55 minutes.' });
  assert.deepEqual(longer.changes, [
    { target: 'step', targetId: 'bake-cue', field: 'timerSeconds', from: 2700, to: 3300 },
  ]);

  const noTimer = proposeRecipeEdits({ version, feedback: 'Cook it for 1 minute.' });
  assert.deepEqual(noTimer.changes, []);
  assert.equal(noTimer.confidence, 'low');
  assert.match(noTimer.reason, /\?$/);
  assert.match(noTimer.reason, /cue|temperature|timer alone/i);
});

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

test('proposals never mutate the recipe version and only edit existing ids', () => {
  const version = deepFreeze(recipe());
  const results = [
    proposeRecipeEdits({ version, feedback: 'Use 1½ tsp salt and roast 10 minutes longer.' }),
    proposeRecipeEdits({ version, feedback: 'Change the serving step to “Serve hot with parsley.”' }),
    proposeRecipeEdits({ version, feedback: 'Use half as much tomatoes.' }),
  ];
  const items = [...version.ingredients, ...version.steps];
  const ids = new Set(items.map(({ id }) => id));
  for (const result of results) {
    assert.ok(result.changes.length > 0);
    assert.equal(result.confidence, 'high');
    for (const edit of result.changes) {
      assert.ok(ids.has(edit.targetId));
      const item = items.find(({ id }) => id === edit.targetId);
      assert.equal(edit.from, item[edit.field] ?? null);
    }
  }
});
