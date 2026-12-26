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
