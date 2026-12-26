import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import type { Ingredient, Step, Version } from '../src/types.js';
import { parseVersion } from '../src/validate.js';

interface StarterRecipe {
  slug: string;
  name: string;
  servings: number;
  minutes: number;
  ingredients: Ingredient[];
  steps: Step[];
}

const RECIPES_URL = new URL('../../../../content/starter-recipes.json', import.meta.url);
const recipes = JSON.parse(readFileSync(RECIPES_URL, 'utf8')) as StarterRecipe[];

const toVersion = (recipe: StarterRecipe): Version => ({
  id: `v_${recipe.slug}_1`,
  dishId: `d_${recipe.slug}`,
  number: 1,
  servings: recipe.servings,
  minutes: recipe.minutes,
  ingredients: recipe.ingredients,
  steps: recipe.steps,
  createdAt: '2026-01-01T00:00:00Z',
});

test('there are 20 starter dishes with unique slugs and names', () => {
  assert.equal(recipes.length, 20);
  const slugs = recipes.map((r) => r.slug);
  const names = recipes.map((r) => r.name);
  assert.equal(new Set(slugs).size, 20);
  assert.equal(new Set(names).size, 20);
  for (const slug of slugs) assert.match(slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
});

test('every starter dish is valid against the shared Version shape', () => {
  for (const recipe of recipes) {
    assert.doesNotThrow(() => parseVersion(toVersion(recipe)), recipe.slug);
    assert.deepEqual(
      Object.keys(recipe).sort(),
      ['ingredients', 'minutes', 'name', 'servings', 'slug', 'steps'],
      `${recipe.slug} has fields outside the recipe format`,
    );
  }
});

test('every starter dish is a real recipe: enough ingredients, steps and a timer', () => {
  for (const recipe of recipes) {
    assert.ok(recipe.ingredients.length >= 4, `${recipe.slug} has too few ingredients`);
    assert.ok(recipe.steps.length >= 3, `${recipe.slug} has too few steps`);
    assert.ok(
      recipe.steps.some((s) => typeof s.timerSeconds === 'number'),
      `${recipe.slug} has no timed step`,
    );
    assert.ok(recipe.minutes >= 10 && recipe.minutes <= 180, `${recipe.slug} minutes look wrong`);
    assert.ok(recipe.servings >= 1 && recipe.servings <= 8, `${recipe.slug} servings look wrong`);
  }
});

test('ingredient and step ids are stable-looking and unique inside each dish', () => {
  for (const recipe of recipes) {
    const ids = [...recipe.ingredients, ...recipe.steps].map((x) => x.id);
    assert.equal(new Set(ids).size, ids.length, `${recipe.slug} repeats an id`);
    for (const ingredient of recipe.ingredients) {
      assert.match(ingredient.id, /^ing_[a-z0-9_]+$/, recipe.slug);
    }
    for (const step of recipe.steps) {
      assert.match(step.id, /^step_[a-z0-9_]+$/, recipe.slug);
    }
  }
});

test('unknown amounts are flagged as estimates, and weights are grams', () => {
  const guessed = recipes.flatMap((r) => r.ingredients).filter((i) => i.quantity === null);
  assert.ok(guessed.length > 0);
  for (const ingredient of guessed) assert.equal(ingredient.estimated, true, ingredient.id);

  const grams = recipes
    .flatMap((r) => r.ingredients)
    .filter((i) => i.unit === 'g' && i.quantity !== null);
  assert.ok(grams.length > 50);
  for (const ingredient of grams) {
    assert.ok(ingredient.quantity! >= 10 && ingredient.quantity! <= 5000, ingredient.id);
  }
});

test('meat, fish and egg dishes carry a safety note', () => {
  const needsSafety = recipes.filter((r) =>
    r.ingredients.some((i) =>
      /chicken|beef|pork|sausage|mince|salmon|fish|prawn|egg/i.test(i.name),
    ),
  );
  for (const recipe of needsSafety) {
    assert.ok(
      recipe.steps.some((s) => typeof s.safetyNote === 'string' && s.safetyNote.length > 10),
      `${recipe.slug} should tell the cook when it is safely done`,
    );
  }
});

test('cooked pulses are weighed after draining, not counted as single pieces', () => {
  const pulses = recipes.flatMap((recipe) =>
    recipe.ingredients
      .filter((i) => /chickpea|black bean|kidney bean/i.test(i.name))
      .map((i) => ({ slug: recipe.slug, ingredient: i })),
  );
  assert.ok(pulses.length >= 3, 'expected the three pulse dishes');
  for (const { slug, ingredient } of pulses) {
    assert.equal(ingredient.unit, 'g', `${slug}: ${ingredient.name} must be a drained weight`);
    assert.ok(
      ingredient.quantity !== null && ingredient.quantity >= 300 && ingredient.quantity <= 800,
      `${slug}: ${ingredient.name} weight looks wrong`,
    );
    assert.match(ingredient.name, /drained/i, `${slug}: name should say drained`);
  }
});

test('oven recipes state an oven temperature', () => {
  for (const recipe of recipes) {
    const usesOven = recipe.steps.some((s) => /\b(oven|bake|roast)\b/i.test(s.text));
    if (!usesOven) continue;
    assert.ok(
      recipe.steps.some((s) => /\boven to \d{3}\s*°C\b/i.test(s.text)),
      `${recipe.slug} uses an oven without a stated temperature`,
    );
  }
});

test('stuffed peppers cook the rice before packing it into the peppers', () => {
  const recipe = recipes.find((r) => r.slug === 'stuffed-peppers');
  assert.ok(recipe);
  const riceStep = recipe.steps.findIndex((s) => /cook the rice/i.test(s.text));
  const packStep = recipe.steps.findIndex((s) => /pack it into the pepper/i.test(s.text));
  assert.ok(riceStep >= 0, 'missing rice cooking instruction');
  assert.ok(packStep > riceStep, 'rice must be cooked before packing');
  assert.equal(typeof recipe.steps[riceStep]!.timerSeconds, 'number');
});

test('baked feta instructs the roasting step before the orzo goes in', () => {
  const recipe = recipes.find((r) => r.slug === 'baked-feta-orzo');
  assert.ok(recipe);
  const roastStep = recipe.steps.findIndex(
    (s) => s.timerSeconds === 900 && /\broast\b/i.test(s.text),
  );
  const orzoStep = recipe.steps.findIndex((s) => /stir in the orzo/i.test(s.text));
  assert.ok(roastStep >= 0, 'the 15-minute step must tell the cook to roast');
  assert.ok(orzoStep > roastStep, 'roast the feta and tomatoes before adding orzo');
});

test('shakshuka defaults to firm yolks and states separate runny-yolk guidance', () => {
  const recipe = recipes.find((r) => r.slug === 'shakshuka');
  assert.ok(recipe);
  const eggStep = recipe.steps.find((s) => /crack an egg/i.test(s.text));
  assert.ok(eggStep);
  assert.match(eggStep.text, /yolks? (?:are )?firm/i);
  const guidance = `${eggStep.text} ${eggStep.safetyNote ?? ''}`;
  assert.match(guidance, /runny/i);
  assert.match(guidance, /pasteurised/i);
});

test('rest steps with a stated rest time carry a matching timer', () => {
  for (const recipe of recipes) {
    for (const step of recipe.steps) {
      const match = /\brest(?:ing)? for (\d+)\s*minutes?/i.exec(step.text);
      if (!match) continue;
      assert.equal(
        step.timerSeconds,
        Number(match[1]) * 60,
        `${recipe.slug}/${step.id} needs a ${match[1]}-minute timer`,
      );
    }
  }
});

test('meat, fish and prawn dishes give a thermometer temperature in a safety note', () => {
  const needsTemperature = recipes.filter((r) =>
    r.ingredients.some((i) => /chicken|beef|pork|sausage|mince|salmon|fish|prawn/i.test(i.name)),
  );
  for (const recipe of needsTemperature) {
    assert.ok(
      recipe.steps.some((s) => typeof s.safetyNote === 'string' && /\d{2,3}\s*°C/.test(s.safetyNote)),
      `${recipe.slug} needs a thermometer temperature in its safety note`,
    );
  }
});

test('total minutes cover the longest timer and ingredient names are unique', () => {
  for (const recipe of recipes) {
    const longest = Math.max(
      0,
      ...recipe.steps.map((s) => (typeof s.timerSeconds === 'number' ? s.timerSeconds : 0)),
    );
    assert.ok(
      recipe.minutes * 60 >= longest,
      `${recipe.slug}: ${recipe.minutes} minutes is shorter than its ${longest}s timer`,
    );
    const names = recipe.ingredients.map((i) => i.name.toLowerCase());
    assert.equal(new Set(names).size, names.length, `${recipe.slug} repeats an ingredient name`);
  }
});

test('the README table matches the checked-in starter recipes', () => {
  const readme = readFileSync(new URL('../../../../content/README.md', import.meta.url), 'utf8');
  for (const recipe of recipes) {
    const row = readme.split('\n').find((line) => line.includes(`\`${recipe.slug}\``));
    assert.ok(row, `${recipe.slug} is missing from content/README.md`);
    const cells = row!.split('|').map((cell) => cell.trim()).filter((cell) => cell !== '');
    assert.equal(cells[2], recipe.name, `${recipe.slug} README name`);
    assert.equal(Number(cells[3]), recipe.minutes, `${recipe.slug} README minutes`);
  }
});


test('raw meat, fish, prawn and egg dishes carry cross-contamination guidance', () => {
  const needsCrossContamination = recipes.filter((r) =>
    r.ingredients.some((i) =>
      /\b(chicken|beef|pork|sausage|mince|salmon|fish|prawn|egg)\b/i.test(i.name),
    ),
  );
  for (const recipe of needsCrossContamination) {
    assert.ok(
      recipe.steps.some((s) =>
        typeof s.safetyNote === 'string' && /board|cross|hands|\bwash\b|contaminat/i.test(s.safetyNote),
      ),
      `${recipe.slug} should tell the cook to wash hands and boards after raw food`,
    );
  }
  const shakshuka = recipes.find((r) => r.slug === 'shakshuka');
  assert.ok(shakshuka?.steps.some((s) => /raw egg/i.test(s.safetyNote ?? '')));
});

test('the README documents compound allergens, label checks and cross-contamination', () => {
  const readme = readFileSync(new URL('../../../../content/README.md', import.meta.url), 'utf8');
  const section = readme.split('Allergens are not tagged separately')[1] ?? '';
  for (const term of ['celery', 'mustard', 'orzo', 'soy sauce', 'stock', 'label', 'cross-contamination']) {
    assert.match(section, new RegExp(term, 'i'), `README allergen section should mention ${term}`);
  }
  assert.match(section, /not\s+a\s+guarantee|not\s+proof/i);
  for (const recipe of recipes) {
    assert.match(section, new RegExp(`\`${recipe.slug}\``), `README should list ${recipe.slug}`);
  }
});
