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

test('compound allergen aliases block matching garnishes while keeping tamari gluten-free', () => {
  const version = recipe();
  version.ingredients.push(
    { id: 'orzo', name: 'Orzo', quantity: 200, unit: 'g', estimated: false },
    { id: 'soysauce', name: 'Soy sauce', quantity: 15, unit: 'ml', estimated: false },
    { id: 'teriyaki', name: 'Teriyaki', quantity: 15, unit: 'ml', estimated: false },
    { id: 'tamari', name: 'Tamari', quantity: 15, unit: 'ml', estimated: false },
    { id: 'vegstock', name: 'Vegetable stock', quantity: 200, unit: 'ml', estimated: false },
    { id: 'worcestershire', name: 'Worcestershire', quantity: 10, unit: 'ml', estimated: false },
    { id: 'hummus', name: 'Hummus', quantity: 50, unit: 'g', estimated: false },
    { id: 'tahini', name: 'Tahini', quantity: 20, unit: 'g', estimated: false },
    { id: 'pesto', name: 'Pesto', quantity: 30, unit: 'g', estimated: false },
    { id: 'marzipan', name: 'Marzipan', quantity: 30, unit: 'g', estimated: false },
    { id: 'satay', name: 'Satay', quantity: 30, unit: 'g', estimated: false },
    { id: 'albumen', name: 'Albumen', quantity: 10, unit: 'g', estimated: false },
    { id: 'whey', name: 'Whey', quantity: 20, unit: 'g', estimated: false },
    { id: 'casein', name: 'Casein', quantity: 20, unit: 'g', estimated: false },
    { id: 'maltvinegar', name: 'Malt vinegar', quantity: 15, unit: 'ml', estimated: false },
    { id: 'vinegar', name: 'Vinegar', quantity: 15, unit: 'ml', estimated: false },
  );
  const blockedCases = [
    ['gluten', 'orzo'],
    ['gluten', 'soy sauce'],
    ['wheat', 'soy sauce'],
    ['soy', 'soy sauce'],
    ['gluten', 'teriyaki'],
    ['soy', 'teriyaki'],
    ['celery', 'vegetable stock'],
    ['fish', 'worcestershire'],
    ['sesame', 'hummus'],
    ['sesame', 'tahini'],
    ['tree nut', 'pesto'],
    ['tree nut', 'marzipan'],
    ['peanut', 'satay'],
    ['egg', 'albumen'],
    ['dairy', 'whey'],
    ['dairy', 'casein'],
    ['gluten', 'malt vinegar'],
  ];
  for (const [allergy, garnish] of blockedCases) {
    const feedback = `Change the serving step to “Serve hot with ${garnish}.”`;
    const blocked = proposeRecipeEdits({ version, feedback, allergies: [allergy] });
    assert.deepEqual(blocked.changes, [], `${allergy} must block ${garnish}`);
  }
  const tamariGluten = proposeRecipeEdits({
    version,
    feedback: 'Change the serving step to “Serve hot with tamari.”',
    allergies: ['gluten'],
  });
  assert.equal(tamariGluten.changes.length, 1, 'tamari stays gluten-free');
  const plainVinegarGluten = proposeRecipeEdits({
    version,
    feedback: 'Change the serving step to “Serve hot with vinegar.”',
    allergies: ['gluten'],
  });
  assert.equal(plainVinegarGluten.changes.length, 1, 'plain vinegar is not flagged as gluten');
});

test('does not invent a timer on a safety-note step that has no stored timer', () => {
  const version = recipe();
  version.steps.push({ id: 'rest', text: 'Rest the chicken safely.', safetyNote: 'Use a thermometer.' });
  const result = proposeRecipeEdits({ version, feedback: 'Rest for 1 minute.' });
  assert.deepEqual(result.changes, []);
  assert.equal(result.confidence, 'low');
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
