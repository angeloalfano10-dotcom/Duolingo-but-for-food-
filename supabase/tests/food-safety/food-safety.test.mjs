// Food-safety regression probes across C4, C5, C6, C7 and C12 (remediation of the
// 2026-12-26 audit). Each test pins the fixed behaviour; control assertions keep the
// conservative paths covered. Run on the dedicated remediation branch.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseRecipeText } from '../../../packages/ai/dist/src/import/index.js';
import {
  ALLERGEN_REMINDER,
  matchesAllergen,
} from '../../functions/_shared/allergen-dictionary.mjs';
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

test('FIXED C4: serving suggestions block hidden dairy, gluten and compound allergens', () => {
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
      0,
      `FIXED: ${allergy} allergy must block ${garnish}: ${JSON.stringify(result)}`,
    );
    assert.equal(result.confidence, 'low');
    assert.match(result.reason, /label/i);
    assert.match(result.reason, /cross-contamination/i);
    assert.doesNotMatch(result.reason, /\b(?:safe to eat|allergen[- ]free|free from)\b/i);
  }
  const control = proposeRecipeEdits({
    version,
    feedback: 'Change the serving step to “Serve hot with butter.”',
    allergies: ['dairy'],
  });
  assert.equal(control.changes.length, 0, 'control: dairy allergy blocks plain butter');
});

test('FIXED C4+C5: an imported 74°C instruction creates a safetyNote and protects its timer', () => {
  const parsed = parseRecipeText(
    'Roast chicken\n\nServes 4.\n\nIngredients\n- 8 chicken thighs\n- 1 tbsp olive oil\n\n' +
    'Method\nRoast the chicken for 45 minutes until the centre reaches 74°C.\n',
  );
  const version = versionFrom(parsed);
  const step = version.steps[0];
  assert.match(step.safetyNote ?? '', /74\s*°C/i);
  assert.equal(step.timerSeconds, 2700);
  const result = proposeRecipeEdits({ version, feedback: 'Roast it for 20 minutes.' });
  assert.deepEqual(result.changes, []);
  assert.equal(result.confidence, 'low');
  assert.match(result.reason, /food-safety check/i);
  assert.match(result.reason, /45 minutes or longer/i);
  const longer = proposeRecipeEdits({ version, feedback: 'Roast it for 55 minutes.' });
  assert.deepEqual(longer.changes, [
    { target: 'step', targetId: step.id, field: 'timerSeconds', from: 2700, to: 3300 },
  ]);
});

test('FIXED C4: a safety-note step without a stored timer asks for the cue instead of a short timer', () => {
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
  assert.deepEqual(result.changes, []);
  assert.equal(result.confidence, 'low');
  assert.match(result.reason, /\?$/);
  assert.match(result.reason, /cue|temperature|timer alone/i);
});

test('FIXED C5: resting and stirring durations do not replace the main cooking timer', () => {
  const draft = parseRecipeText(
    'Chicken traybake\n\nServes 4.\n\nIngredients\n- 8 chicken thighs\n- 2 tbsp olive oil\n\nMethod\n' +
    'Roast the chicken on the tray for 45 minutes until the skin is crisp, then rest for 10 minutes.\n' +
    'Simmer the sauce for 20 minutes, stirring for the first 2 minutes.\n',
  );
  const roast = draft.steps.find((step) => /Roast the chicken/.test(step.text));
  const simmer = draft.steps.find((step) => /Simmer the sauce/.test(step.text));
  assert.equal(roast?.timerSeconds, 2700);
  assert.equal(simmer?.timerSeconds, 1200);

  const turning = parseRecipeText(
    'Roast vegetables\n\nServes 4.\n\nIngredients\n- 800 g vegetables\n\nMethod\n' +
    'Bake for 30 minutes, turning after 15 minutes.\n',
  );
  assert.equal(turning.steps[0]?.timerSeconds, 1800, 'a turning duration must not replace the bake timer');

  const single = parseRecipeText(
    'Roast potatoes\n\nServes 4.\n\nIngredients\n- 800 g potatoes\n\nMethod\nBake for 25 minutes.\n',
  );
  assert.equal(single.steps[0]?.timerSeconds, 1500, 'control: a single duration is kept');
});

test('FIXED C5: Tip and Note lines are preserved, with safety guidance in safetyNote', () => {
  const draft = parseRecipeText(
    'Roast chicken\n\nServes 4.\n\nIngredients\n- 8 chicken thighs\n- 1 tbsp oil\n\nMethod\n' +
    '1. Heat the oven to 200C.\n2. Roast for 35 minutes.\n' +
    'Tip: wash hands and boards after handling raw chicken.\n' +
    'Note: the thickest part must reach 74°C.\n',
  );
  const serialized = JSON.stringify(draft);
  assert.match(serialized, /wash hands and boards/i);
  assert.match(serialized, /74\s*°C/i);
  assert.equal(draft.steps.length, 2);
  const roast = draft.steps.find((step) => /Roast for 35 minutes/i.test(step.text));
  assert.match(roast?.safetyNote ?? '', /wash hands and boards/i);
  assert.match(roast?.safetyNote ?? '', /74\s*°C/i);
});

test('FIXED C7: Look sends the safetyNote and keeps thermometer or tasting steps unclear', async () => {
  let sentBody;
  const fetcher = async (_url, init) => {
    sentBody = JSON.parse(init.body);
    return Response.json({
      choices: [{ message: { content: '{"verdict":"ready"}' } }],
      usage: { prompt_tokens: 10, completion_tokens: 1 },
    });
  };
  const vision = openAiVision({ apiKey: 'test-key', model: 'vision-test', fetcher });
  const step = {
    id: 'roast',
    text: 'Roast the chicken until the skin is golden.',
    lookFor: 'Golden skin and clear juices.',
    safetyNote: 'The thigh must reach 74°C (165°F).',
  };
  const result = await vision({ jpeg: Uint8Array.of(255, 216, 255, 217), step });
  assert.equal(result.verdict, 'unclear', 'a thermometer safety note downgrades ready to unclear');
  const textPart = sentBody.messages[1].content.find((part) => part.type === 'text').text;
  assert.match(textPart, /safetyNote/);
  assert.match(textPart, /74/);
  assert.match(textPart, /165/);
  assert.match(sentBody.messages[0].content, /thermometer/i);
  assert.match(sentBody.messages[0].content, /cannot establish safe internal/i);

  const controlVision = openAiVision({ apiKey: 'test-key', model: 'vision-test', fetcher });
  const control = await controlVision({
    jpeg: Uint8Array.of(255, 216, 255, 217),
    step: { id: 'sear', text: 'Sear the chicken until deep brown.', lookFor: 'Deep brown crust.' },
  });
  assert.equal(control.verdict, 'ready', 'control: a visual-only cue keeps its ready verdict');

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
  assert.deepEqual(Object.keys(seenStep ?? {}).sort(), ['id', 'lookFor', 'safetyNote', 'text']);
  assert.match(seenStep.safetyNote, /74\s*°C/i);
  const answer = await response.json();
  assert.deepEqual(answer, lookAnswer('unclear'));
  assert.doesNotMatch(`${answer.headline} ${answer.detail}`, /\bsafe\b/i, 'copy never claims food is safe');
});

test('control C4: free-text substitutions do not invent ingredient changes', () => {
  const version = servingVersion();
  const result = proposeRecipeEdits({ version, feedback: 'Change the butter to olive oil.' });
  assert.deepEqual(result.changes, []);
  assert.equal(result.confidence, 'low');
});

test('FIXED C4/C6: the shared dictionary catches confirmed compound and derived allergens', () => {
  for (const [allergy, food] of [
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
    ['dairy', 'Pesto'],
  ]) {
    assert.equal(matchesAllergen(food, allergy), true, `${allergy} must catch ${food}`);
  }
  assert.equal(matchesAllergen('Tomato sauce', 'gluten'), false, 'control: generic sauce is not gluten');
  assert.equal(matchesAllergen('Tomato sauce', 'dairy'), false, 'control: generic sauce is not dairy');
  assert.match(ALLERGEN_REMINDER, /label/i);
  assert.match(ALLERGEN_REMINDER, /cross-contamination/i);
  assert.doesNotMatch(ALLERGEN_REMINDER, /\bsafe\b/i);
});

const starter = JSON.parse(readFileSync(new URL('../../../content/starter-recipes.json', import.meta.url), 'utf8'));
const rawProtein = starter.filter((recipe) =>
  recipe.ingredients.some(({ name }) => /chicken|beef|pork|sausage|prawn|fish|salmon|mince/i.test(name)));

test('FIXED C12: every raw-protein recipe carries cross-contamination guidance', () => {
  assert.ok(rawProtein.length >= 8);
  const withGuidance = rawProtein.filter((recipe) =>
    /board|cross|hands|\bwash\b|contaminat/i.test(JSON.stringify(recipe.steps)));
  assert.deepEqual(
    withGuidance.map(({ slug }) => slug).sort(),
    rawProtein.map(({ slug }) => slug).sort(),
  );
  for (const slug of [
    'lemon-garlic-chicken-thighs', 'sausage-pepper-pasta', 'chilli-prawn-stir-fry',
    'herby-fish-cakes', 'weeknight-chicken-curry', 'mustard-pork-chops-apples', 'beef-chilli',
    'beef-broccoli-stir-fry', 'miso-butter-salmon',
  ]) {
    assert.ok(rawProtein.some((recipe) => recipe.slug === slug), slug);
  }
});

test('FIXED C12: raw egg recipes carry cross-contamination guidance', () => {
  const eggRecipes = starter.filter((recipe) =>
    recipe.ingredients.some(({ name }) => /\begg/i.test(name)));
  assert.ok(eggRecipes.some(({ slug }) => slug === 'shakshuka'));
  for (const recipe of eggRecipes) {
    assert.match(JSON.stringify(recipe.steps), /raw egg|board|cross|hands|\bwash\b|contaminat/i, recipe.slug);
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

test('FIXED C12: README documents hidden allergens, compound ingredients and label checks', () => {
  const names = starter.flatMap((recipe) => recipe.ingredients.map(({ name }) => name));
  for (const ingredient of ['Orzo', 'Soy sauce', 'Vegetable stock', 'Beef stock']) {
    assert.ok(names.includes(ingredient), ingredient);
  }
  const readme = readFileSync(new URL('../../../content/README.md', import.meta.url), 'utf8');
  const allergenNote = readme.split('Allergens are not tagged separately')[1] ?? '';
  assert.match(allergenNote, /\bcelery\b/i);
  assert.match(allergenNote, /\bmustard\b/i);
  assert.match(allergenNote, /orzo/i);
  assert.match(allergenNote, /soy sauce/i);
  assert.match(allergenNote, /stock/i);
  assert.match(allergenNote, /label/i);
  assert.match(allergenNote, /cross-contamination/i);
  assert.match(allergenNote, /not\s+a\s+guarantee|not\s+proof/i);
});
