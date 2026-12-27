import assert from 'node:assert/strict';
import test from 'node:test';
import { parseRecipeTextDetailed } from '../src/import/parser.js';

test('primary cooking durations are kept when a step also rests, stirs or turns', () => {
  const { draft } = parseRecipeTextDetailed(
    'Chicken traybake\n\nServes 4.\n\nIngredients\n- 8 chicken thighs\n\nMethod\n' +
    'Roast the chicken on the tray for 45 minutes until the skin is crisp, then rest for 10 minutes.\n' +
    'Simmer the sauce for 20 minutes, stirring for the first 2 minutes.\n' +
    'Bake the potatoes for 30 minutes, turning after 15 minutes.\n',
  );
  const byText = (pattern: RegExp) => draft.steps.find((step) => pattern.test(step.text));
  assert.equal(byText(/Roast the chicken/)?.timerSeconds, 2700);
  assert.equal(byText(/Simmer the sauce/)?.timerSeconds, 1200);
  assert.equal(byText(/Bake the potatoes/)?.timerSeconds, 1800);
});

test('a single secondary-sounding duration is still a timer, while ambiguous primaries stay open', () => {
  const { draft } = parseRecipeTextDetailed(
    'Rest and bake\n\nServes 4.\n\nIngredients\n- 1 loaf\n\nMethod\nRest for 4 minutes.\n' +
    'Bake the potatoes in the oven for 20 minutes, then bake them again for another 25 minutes.\n',
  );
  const rest = draft.steps.find((step) => /Rest for 4 minutes/.test(step.text));
  assert.equal(rest?.timerSeconds, 240);
  const bake = draft.steps.find((step) => /Bake the potatoes/.test(step.text));
  assert.equal(bake?.timerSeconds, undefined, 'two primary durations are left undecided');
  assert.match(bake?.text ?? '', /20 minutes.*25 minutes/);
});

test('Tip and Note lines are preserved and safety guidance becomes a safetyNote', () => {
  const { draft } = parseRecipeTextDetailed(
    'Roast chicken\n\nServes 4.\n\nIngredients\n- 8 chicken thighs\n\nMethod\n' +
    '1. Heat the oven to 200C.\n2. Roast for 35 minutes.\n' +
    'Tip: wash hands and boards after handling raw chicken.\n' +
    'Note: the thickest part must reach 74°C.\n' +
    'Tip: a mandoline saves time.\n',
  );
  assert.equal(draft.steps.length, 2);
  const serialized = JSON.stringify(draft);
  assert.match(serialized, /wash hands and boards/i);
  assert.match(serialized, /74\s*°C/);
  assert.match(serialized, /mandoline saves time/i);
  const roast = draft.steps.find((step) => /Roast for 35 minutes/.test(step.text));
  assert.match(roast?.safetyNote ?? '', /wash hands and boards/i);
  assert.match(roast?.safetyNote ?? '', /74\s*°C/);
  assert.match(roast?.why ?? '', /mandoline saves time/i);
});

test('temperature and food-safety cues create a safetyNote while keeping the step text', () => {
  const { draft } = parseRecipeTextDetailed(
    'Chicken\n\nServes 4.\n\nIngredients\n- 8 chicken thighs\n\nMethod\n' +
    'Roast the chicken for 45 minutes until the centre reaches 74°C.\n' +
    'Sear the beef until cooked through and piping hot.\n',
  );
  const roast = draft.steps.find((step) => /Roast the chicken/.test(step.text));
  assert.match(roast?.safetyNote ?? '', /74\s*°C/);
  assert.match(roast?.text ?? '', /74\s*°C/);
  const sear = draft.steps.find((step) => /Sear the beef/.test(step.text));
  assert.match(sear?.safetyNote ?? '', /cooked through|piping hot/i);
});
