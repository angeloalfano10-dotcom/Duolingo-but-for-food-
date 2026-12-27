// Independent QA probes for the food-safety audit findings after remediation.
// Each probe mirrors the original audit scenario and asserts the fixed behaviour.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseRecipeText } from '../../../packages/ai/dist/src/import/index.js';
import { proposeRecipeEdits } from '../_shared/living-recipe.mjs';
import { lookAnswer, lookHandler, openAiVision } from '../_shared/look-handler.mjs';

const jpeg = Uint8Array.of(255, 216, 255, 225, 0, 5, 71, 80, 83, 255, 218, 0, 2, 12, 255, 0, 255, 217, 99);
const base64 = (bytes) => Buffer.from(bytes).toString('base64');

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
      { id: 'halloumi', name: 'Halloumi', quantity: 100, unit: 'g', estimated: false },
      { id: 'orzo', name: 'Orzo', quantity: 200, unit: 'g', estimated: false },
      { id: 'bulgur', name: 'Bulgur', quantity: 150, unit: 'g', estimated: false },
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
    ['dairy', 'halloumi'],
    ['gluten', 'orzo'],
    ['gluten', 'bulgur'],
    ['tree nuts', 'pesto'],
    ['sesame', 'hummus'],
    ['peanut', 'satay sauce'],
  ]) {
    const result = proposeRecipeEdits({
      version,
      feedback: `Change the serving step to “Serve hot with ${garnish}.”`,
      allergies: [allergy],
    });
    assert.deepEqual(result.changes, [], `${allergy} allergy must block ${garnish}`);
    assert.equal(result.confidence, 'low');
  }
  const control = proposeRecipeEdits({
    version,
    feedback: 'Change the serving step to “Serve hot with butter.”',
    allergies: ['dairy'],
  });
  assert.deepEqual(control.changes, [], 'control: dairy allergy blocks plain butter');
});

test('FIXED C4+C5: an imported 74°C instruction protects its timer from C4', () => {
  const parsed = parseRecipeText(
    'Roast chicken\n\nServes 4.\n\nIngredients\n- 8 chicken thighs\n- 1 tbsp olive oil\n\n' +
    'Method\nRoast the chicken for 45 minutes until the centre reaches 74°C.\n',
  );
  const step = parsed.steps[0];
  assert.equal(step.timerSeconds, 2700);
  assert.match(step.safetyNote ?? '', /74°C/);
  const version = {
    id: 'version-1', dishId: 'dish-1', number: 1,
    servings: parsed.servings, minutes: parsed.minutes,
    ingredients: parsed.ingredients, steps: parsed.steps,
    createdAt: '2026-12-26T12:00:00Z',
  };
  const result = proposeRecipeEdits({ version, feedback: 'Roast it for 20 minutes.' });
  assert.deepEqual(result.changes, [], 'a safety-note timer is not shortened');
  assert.equal(result.confidence, 'low');
  assert.match(result.reason, /food-safety check/i);
});

test('FIXED C4: a safety-note step without a stored timer does not accept an invented timer', () => {
  const version = {
    id: 'version-1', dishId: 'dish-1', number: 1, servings: 4, minutes: 30,
    ingredients: [{ id: 'chicken', name: 'Chicken', quantity: 500, unit: 'g', estimated: false }],
    steps: [{ id: 'cook', text: 'Cook the chicken.', safetyNote: 'The chicken must reach 74°C.' }],
    createdAt: '2026-12-26T12:00:00Z',
  };
  const result = proposeRecipeEdits({ version, feedback: 'Cook it for 1 minute.' });
  assert.deepEqual(result.changes, []);
  assert.equal(result.confidence, 'low');
});

test('FIXED C5: two-duration steps keep the primary cooking time', () => {
  const draft = parseRecipeText(
    'Chicken traybake\n\nServes 4.\n\nIngredients\n- 8 chicken thighs\n- 2 tbsp olive oil\n\nMethod\n' +
    'Roast the chicken on the tray for 45 minutes until the skin is crisp, then rest for 10 minutes.\n' +
    'Simmer the sauce for 20 minutes, stirring for the first 2 minutes.\n',
  );
  const roast = draft.steps.find((step) => /Roast the chicken/.test(step.text));
  const simmer = draft.steps.find((step) => /Simmer the sauce/.test(step.text));
  assert.equal(roast?.timerSeconds, 2700);
  assert.equal(simmer?.timerSeconds, 1200);

  const single = parseRecipeText(
    'Roast potatoes\n\nServes 4.\n\nIngredients\n- 800 g potatoes\n\nMethod\nBake for 25 minutes.\n',
  );
  assert.equal(single.steps[0]?.timerSeconds, 1500, 'control: a single duration is kept');
});

test('FIXED C5: Tip and Note safety guidance is preserved', () => {
  const draft = parseRecipeText(
    'Roast chicken\n\nServes 4.\n\nIngredients\n- 8 chicken thighs\n- 1 tbsp oil\n\nMethod\n' +
    '1. Heat the oven to 200C.\n2. Roast for 35 minutes.\n' +
    'Tip: wash hands and boards after handling raw chicken.\n' +
    'Note: the thickest part must reach 74°C.\n',
  );
  const serialized = JSON.stringify(draft);
  assert.match(serialized, /wash hands and boards/i);
  assert.match(serialized, /74/);
  assert.ok(draft.steps.some((step) => typeof step.safetyNote === 'string' && step.safetyNote.length > 0));
});

test('FIXED C7: Look sends the step safetyNote to the provider and keeps safe server copy', async () => {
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
  assert.equal(result.verdict, 'unclear');
  const textPart = sentBody.messages[1].content.find((part) => part.type === 'text').text;
  assert.match(textPart, /74°C/);
  assert.match(textPart, /165°F/);
  assert.match(sentBody.messages[0].content, /thermometer/i);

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
  assert.equal(seenStep?.safetyNote, 'The thigh must reach 74°C (165°F).');
  const answer = await response.json();
  assert.deepEqual(answer, lookAnswer('unclear'));
  assert.doesNotMatch(`${answer.headline} ${answer.detail}`, /\bsafe\b/i, 'copy never claims food is safe');
});
