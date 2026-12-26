import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { UNITS } from '@butterthumb/shared';

const url = new URL('../fixtures/import/cases.json', import.meta.url);
const fixture = JSON.parse(readFileSync(url, 'utf8'));
const cases = fixture.cases;

test('there are 30 import cases: 12 text, 9 links and 9 photos', () => {
  assert.equal(cases.length, 30);
  const count = (kind) => cases.filter((c) => c.kind === kind).length;
  assert.equal(count('text'), 12);
  assert.equal(count('url'), 9);
  assert.equal(count('photo'), 9);
});

test('ids are unique and kinds are known', () => {
  const ids = cases.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const c of cases) assert.ok(['text', 'url', 'photo'].includes(c.kind), c.id);
});

test('every case has the right input and a way to be read', () => {
  for (const c of cases) {
    assert.ok(c.input, c.id);
    if (c.kind === 'text') assert.ok(c.input.text.length > 0, c.id);
    if (c.kind === 'url') {
      assert.match(c.input.url, /^https:\/\//, c.id);
      assert.equal(typeof c.scraped, 'string', c.id);
    }
    if (c.kind === 'photo') {
      assert.match(c.input.photoUri, /^fixture:\/\/photos\//, c.id);
      assert.equal(typeof c.scraped, 'string', c.id);
    }
  }
});

test('error cases and normal cases are shaped differently', () => {
  for (const c of cases) {
    if (c.expectError) {
      assert.equal(c.expected, null, c.id);
      assert.ok(['importUnreadable'].includes(c.expectError), c.id);
    } else {
      assert.equal(c.expectError, undefined, c.id);
      assert.ok(c.expected, `${c.id} needs an expected result`);
      assert.ok(c.expected.name.length > 0, c.id);
      assert.ok(Number.isInteger(c.expected.servings) && c.expected.servings >= 1, c.id);
      assert.ok(Number.isInteger(c.expected.minutes) && c.expected.minutes >= 1, c.id);
    }
  }
});

test('expected ingredients and steps use the shared shapes', () => {
  for (const c of cases) {
    if (!c.expected) continue;
    for (const ingredient of c.expected.ingredients) {
      assert.equal(typeof ingredient.name, 'string', c.id);
      assert.ok(ingredient.name.length > 0, c.id);
      assert.ok(UNITS.includes(ingredient.unit), `${c.id}: bad unit ${ingredient.unit}`);
      assert.equal(typeof ingredient.estimated, 'boolean', c.id);
      if (ingredient.quantity === null && ingredient.unit !== 'to_taste') {
        assert.equal(ingredient.estimated, true, `${c.id}: unknown amount must be an estimate`);
      } else if (ingredient.unit === 'to_taste') {
        assert.equal(ingredient.quantity, null, `${c.id}: to_taste carries no number`);
      } else {
        assert.ok(ingredient.quantity > 0, c.id);
      }
    }
    for (const step of c.expected.steps) {
      assert.ok(step.text && step.text.length >= 3, `${c.id}: step text too thin`);
      if (step.timerSeconds !== undefined) {
        assert.ok(Number.isInteger(step.timerSeconds) && step.timerSeconds > 0, c.id);
      }
    }
    const hasSteps = c.expected.steps.length > 0 || (c.expected.stepsMin ?? 0) > 0;
    assert.ok(hasSteps, `${c.id} needs steps or stepsMin`);
  }
});

test('sources are kept where the input had one', () => {
  for (const c of cases) {
    if (!c.expected) continue;
    if (c.kind === 'url') assert.equal(c.expected.sourceUrl, c.input.url, c.id);
    if (c.kind === 'photo') assert.equal(c.expected.photoUri, c.input.photoUri, c.id);
    if (c.kind === 'text') {
      assert.equal(c.expected.sourceUrl, undefined, c.id);
      assert.equal(c.expected.photoUri, undefined, c.id);
    }
  }
});

test('the fixtures cover the rules the task cares about', () => {
  const all = cases.filter((c) => c.expected);
  const guesses = all.flatMap((c) => c.expected.ingredients).filter((i) => i.estimated);
  assert.ok(guesses.length >= 15, 'missing amounts must be covered');
  const timers = all.flatMap((c) => c.expected.steps).filter((s) => s.timerSeconds !== undefined);
  assert.ok(timers.length >= 12, 'timers must be covered');
  const errors = cases.filter((c) => c.expectError);
  assert.equal(errors.length, 3);
  assert.ok(
    all.some((c) => c.expected.ingredients.some((i) => i.unit === 'to_taste')),
    'to_taste is covered',
  );
  assert.ok(
    all.some((c) => c.expected.ingredients.length === 0),
    'the label-only photo case has no ingredient list',
  );
});
