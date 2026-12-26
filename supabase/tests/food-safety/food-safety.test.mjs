// Independent food-safety audit probes across C4, C5, C7 and C12 (2026-12-26).
// Assertions marked CONFIRMED reproduce current unsafe or misleading behaviour found during the
// audit; control assertions show the conservative paths that already work. Keep this branch
// isolated; no feature branch is modified.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseRecipeText } from '../../../packages/ai/dist/src/import/index.js';
import { proposeRecipeEdits } from '../../functions/_shared/living-recipe.mjs';
import { lookAnswer, lookHandler, openAiVision } from '../../functions/_shared/look-handler.mjs';

const jpeg = Uint8Array.of(255, 216, 255, 225, 0, 5, 71, 80, 83, 255, 218, 0, 2, 12, 255, 0, 255, 217, 99);
const base64 = (bytes) => Buffer.from(bytes).toString('base64');

function versionFrom(draft) {
  return {
    id: 'version-1',
    dishId: 'dish-1',
    number: 1,
    servings: draft.servings,
    minutes: draft.minutes,
    ingredients: draft.ingredients,
    steps: draft.steps,
    createdAt: '2026-12-26T12:00:00Z',
  };
}

function servingVersion() {
  return {
    id: 'version-1',
    dishId: 'dish-1',
    number: 1,
    servings: 4,
    minutes: 20,
    ingredients: [
      { id: 'salt', name: 'Salt', quantity: 1, unit: 'tsp', estimated: false },
      { id: 'parmesan', name: 'Parmesan', quantity: 40, unit: 'g', estimated: false },
      { id: 'orzo', name: 'Orzo', quantity: 200, unit: 'g', estimated: false },
      { id: 'pesto', name: 'Pesto', quantity: 3, unit: 'tbsp', estimated: false },
      { id: 'hummus', name: 'Hummus', quantity: 200, unit: 'g', estimated: false },
      { id: 'satay', name: 'Satay sauce', quantity: 2, unit: 'tbsp', estimated: false },
      { id: 'butter', name: 'Butter', quantity: 20, unit: 'g', estimated: false },
    ],
    steps: [{ id: 'serve', text: 'Serve hot.' }],
    createdAt: '2026-12-26T12:00:00Z',
  };
}

test('CONFIRMED C4: serving suggestions miss hidden dairy, gluten and compound allergens', () => {
  const version = servingVersion();
  for (const [allergy, garnish] of [
    ['dairy', 'parmesan'],
    ['gluten', 'orzo'],
    ['tree nuts', 'pesto'],
    ['sesame', 'hummus'],
    ['peanut', 'satay sauce'],
  ]) {
    const result = proposeRecipeEdits({
      version,
      feedback: `Change the serving step to “Serve hot with ${garnish}.”`,
      allergies: [allergy],
    });
    assert.equal(
      result.changes.length,
      1,
      `CONFIRMED: ${allergy} allergy currently allows ${garnish}: ${JSON.stringify(result)}`,
    );
  }
  const control = proposeRecipeEdits({
    version,
    feedback: 'Change the serving step to “Serve hot with butter.”',
    allergies: ['dairy'],
  });
  assert.equal(control.changes.length, 0, 'control: dairy allergy blocks plain butter');
});

test('CONFIRMED C4+C5: an imported 74°C instruction does not protect its timer from C4', () => {
  const parsed = parseRecipeText(
    'Roast chicken\n\nServes 4.\n\nIngredients\n- 8 chicken thighs\n- 1 tbsp olive oil\n\n' +
    'Method\nRoast the chicken for 45 minutes until the centre reaches 74°C.\n',
  );
  const version = versionFrom(parsed);
  const step = version.steps[0];
  assert.equal(step.safetyNote, undefined, 'C5 parser creates no safetyNote for a 74°C instruction');
  assert.equal(step.timerSeconds, 2700);
  const result = proposeRecipeEdits({ version, feedback: 'Roast it for 20 minutes.' });
  assert.deepEqual(result.changes, [
    { target: 'step', targetId: step.id, field: 'timerSeconds', from: 2700, to: 1200 },
  ]);
  assert.equal(result.confidence, 'high');
  assert.doesNotMatch(result.reason, /safety|thermometer|74/i, 'no safety warning is attached');
});

test('CONFIRMED C4: a safety-note step without a stored timer accepts a one-minute timer', () => {
  const version = {
    id: 'version-1',
    dishId: 'dish-1',
    number: 1,
    servings: 4,
    minutes: 30,
    ingredients: [{ id: 'chicken', name: 'Chicken', quantity: 500, unit: 'g', estimated: false }],
    steps: [{ id: 'cook', text: 'Cook the chicken.', safetyNote: 'The chicken must reach 74°C.' }],
    createdAt: '2026-12-26T12:00:00Z',
  };
  const result = proposeRecipeEdits({ version, feedback: 'Cook it for 1 minute.' });
  assert.deepEqual(result.changes, [
    { target: 'step', targetId: 'cook', field: 'timerSeconds', from: null, to: 60 },
  ]);
  assert.equal(result.confidence, 'high');
});

test('CONFIRMED C5: a step with two durations takes the last one as its timer', () => {
  const draft = parseRecipeText(
    'Chicken traybake\n\nServes 4.\n\nIngredients\n- 8 chicken thighs\n- 2 tbsp olive oil\n\nMethod\n' +
    'Roast the chicken on the tray for 45 minutes until the skin is crisp, then rest for 10 minutes.\n' +
    'Simmer the sauce for 20 minutes, stirring for the first 2 minutes.\n',
  );
  const roast = draft.steps.find((step) => /Roast the chicken/.test(step.text));
  const simmer = draft.steps.find((step) => /Simmer the sauce/.test(step.text));
  assert.equal(roast?.timerSeconds, 600, 'CONFIRMED: the 45-minute roast gets the 10-minute rest timer');
  assert.equal(simmer?.timerSeconds, 120, 'CONFIRMED: the 20-minute simmer gets the 2-minute stir timer');

  const single = parseRecipeText(
    'Roast potatoes\n\nServes 4.\n\nIngredients\n- 800 g potatoes\n\nMethod\nBake for 25 minutes.\n',
  );
  assert.equal(single.steps[0]?.timerSeconds, 1500, 'control: a single duration is kept');
});

test('CONFIRMED C5: Tip and Note lines are dropped, including safety guidance', () => {
  const draft = parseRecipeText(
    'Roast chicken\n\nServes 4.\n\nIngredients\n- 8 chicken thighs\n- 1 tbsp oil\n\nMethod\n' +
    '1. Heat the oven to 200C.\n2. Roast for 35 minutes.\n' +
    'Tip: wash hands and boards after handling raw chicken.\n' +
    'Note: the thickest part must reach 74°C.\n',
  );
  const serialized = JSON.stringify(draft);
  assert.doesNotMatch(serialized, /wash hands|boards/i);
  assert.doesNotMatch(serialized, /74/);
  assert.equal(draft.steps.length, 2);
});

test('CONFIRMED C7: Look never sends the safetyNote to the vision provider or answer context', async () => {
  let sentBody;
  const vision = openAiVision({
    apiKey: 'test-key',
    model: 'vision-test',
    fetcher: async (_url, init) => {
      sentBody = JSON.parse(init.body);
      return Response.json({
        choices: [{ message: { content: '{"verdict":"ready"}' } }],
        usage: { prompt_tokens: 10, completion_tokens: 1 },
      });
    },
  });
  const step = {
    id: 'roast',
    text: 'Roast the chicken until the skin is golden.',
    lookFor: 'Golden skin and clear juices.',
    safetyNote: 'The thigh must reach 74°C (165°F).',
  };
  const result = await vision({ jpeg: Uint8Array.of(255, 216, 255, 217), step });
  assert.equal(result.verdict, 'ready');
  const textPart = sentBody.messages[1].content.find((part) => part.type === 'text').text;
  assert.doesNotMatch(textPart, /74|165|thermometer|safetyNote|reach/i);
  assert.match(sentBody.messages[0].content, /thermometer/i, 'prompt asks for unclear when a thermometer is needed');

  let seenStep;
  const db = {
    authenticate: async () => ({ actor: '00000000-0000-0000-0000-000000000001', authorization: 'Bearer test' }),
    request: async () => [{ household_id: '00000000-0000-0000-0000-000000000002', steps: [step] }],
  };
  const endpoint = lookHandler(db, async (context) => {
    seenStep = context.step;
    return { verdict: 'ready' };
  });
  const response = await endpoint(new Request('https://test.invalid/look', {
    method: 'POST',
    body: JSON.stringify({
      consent: true,
      versionId: '00000000-0000-0000-0000-000000000003',
      stepId: 'roast',
      jpeg: base64(jpeg),
    }),
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(Object.keys(seenStep ?? {}).sort(), ['id', 'lookFor', 'text']);
  const answer = await response.json();
  assert.deepEqual(answer, lookAnswer('ready'));
  assert.match(answer.detail, /thermometer/i);
  assert.doesNotMatch(`${answer.headline} ${answer.detail}`, /\bsafe\b/i, 'copy never claims food is safe');
});

test('control C4: free-text substitutions do not invent ingredient changes', () => {
  const version = servingVersion();
  const result = proposeRecipeEdits({ version, feedback: 'Change the butter to olive oil.' });
  assert.deepEqual(result.changes, []);
  assert.equal(result.confidence, 'low');
});

const starter = JSON.parse(readFileSync(new URL('../../../content/starter-recipes.json', import.meta.url), 'utf8'));
const rawProtein = starter.filter((recipe) =>
  recipe.ingredients.some(({ name }) => /chicken|beef|pork|sausage|prawn|fish|salmon|mince/i.test(name)));

test('CONFIRMED C12: most raw-protein recipes have no cross-contamination guidance', () => {
  assert.ok(rawProtein.length >= 8);
  const withGuidance = rawProtein.filter((recipe) =>
    /board|cross|hands|\bwash\b|contaminat/i.test(JSON.stringify(recipe.steps)));
  assert.deepEqual(withGuidance.map(({ slug }) => slug), ['beef-broccoli-stir-fry']);
  for (const slug of [
    'lemon-garlic-chicken-thighs', 'sausage-pepper-pasta', 'chilli-prawn-stir-fry',
    'herby-fish-cakes', 'weeknight-chicken-curry', 'mustard-pork-chops-apples', 'beef-chilli',
  ]) {
    assert.ok(rawProtein.some((recipe) => recipe.slug === slug), slug);
  }
});

test('control C12: every raw-protein recipe carries a °C thermometer safety note', () => {
  for (const recipe of rawProtein) {
    assert.ok(
      recipe.steps.some((step) => typeof step.safetyNote === 'string' && /°C/.test(step.safetyNote)),
      recipe.slug,
    );
  }
});

test('CONFIRMED C12: starter recipes use compound ingredients the README allergen note omits', () => {
  const names = starter.flatMap((recipe) => recipe.ingredients.map(({ name }) => name));
  for (const ingredient of ['Orzo', 'Soy sauce', 'Vegetable stock', 'Beef stock']) {
    assert.ok(names.includes(ingredient), ingredient);
  }
  const readme = readFileSync(new URL('../../../content/README.md', import.meta.url), 'utf8');
  const allergenNote = readme.split('Allergens are not tagged separately')[1] ?? '';
  assert.doesNotMatch(allergenNote, /\bcelery\b/i);
  assert.doesNotMatch(allergenNote, /\bmustard\b/i);
});
