import assert from 'node:assert/strict';
import test from 'node:test';

import {
  EMPTY_COOKS,
  EMPTY_DISHES,
  EMPTY_LIST,
  EMPTY_PEOPLE,
  EMPTY_PERSON,
  LONG_TEXT,
  SAMPLE_COOKS,
  SAMPLE_DISHES,
  SAMPLE_ERRORS,
  SAMPLE_LIST,
  SAMPLE_LOOK_ANSWERS,
  SAMPLE_PEOPLE,
  SAMPLE_PROPOSALS,
  SAMPLE_TONIGHT_PICK,
  SAMPLE_TONIGHT_PICK_CANT_BE_BOTHERED,
  SAMPLE_VERSIONS,
  SCREEN_SAMPLES,
} from '../src/sample.js';
import {
  parseCook,
  parseDish,
  parseListItem,
  parseLookAnswer,
  parsePerson,
  parseProposal,
  parseTonightPick,
  parseVersion,
} from '../src/validate.js';
import type { Ingredient, Step } from '../src/types.js';

test('every dish and version in the samples is valid', () => {
  for (const dish of SAMPLE_DISHES) assert.doesNotThrow(() => parseDish(dish), dish.id);
  for (const version of SAMPLE_VERSIONS) {
    assert.doesNotThrow(() => parseVersion(version), version.id);
  }
});

test('every other sample is valid too', () => {
  for (const cook of SAMPLE_COOKS) assert.doesNotThrow(() => parseCook(cook), cook.id);
  for (const person of SAMPLE_PEOPLE) assert.doesNotThrow(() => parsePerson(person), person.id);
  for (const item of SAMPLE_LIST) assert.doesNotThrow(() => parseListItem(item), item.id);
  for (const proposal of SAMPLE_PROPOSALS) {
    assert.doesNotThrow(() => parseProposal(proposal), proposal.id);
  }
  assert.doesNotThrow(() => parseTonightPick(SAMPLE_TONIGHT_PICK));
  assert.doesNotThrow(() => parseTonightPick(SAMPLE_TONIGHT_PICK_CANT_BE_BOTHERED));
  for (const answer of Object.values(SAMPLE_LOOK_ANSWERS)) {
    assert.doesNotThrow(() => parseLookAnswer(answer));
  }
  assert.doesNotThrow(() => parsePerson(EMPTY_PERSON));
});

test('ids are unique across the samples', () => {
  const ids = [
    ...SAMPLE_PEOPLE.map((p) => p.id),
    ...SAMPLE_DISHES.map((d) => d.id),
    ...SAMPLE_VERSIONS.map((v) => v.id),
    ...SAMPLE_PROPOSALS.map((p) => p.id),
    ...SAMPLE_COOKS.map((c) => c.id),
    ...SAMPLE_LIST.map((l) => l.id),
  ];
  assert.equal(new Set(ids).size, ids.length);

  // Ingredient and step ids stay the same from one version of a dish to the next,
  // so they are only expected to be unique inside a version.
  for (const version of SAMPLE_VERSIONS) {
    const inside = [...version.ingredients, ...version.steps].map((x) => x.id);
    assert.equal(new Set(inside).size, inside.length, version.id);
  }
});

test('references between samples all point at something real', () => {
  const dishIds = new Set(SAMPLE_DISHES.map((d) => d.id));
  const versionIds = new Map(SAMPLE_VERSIONS.map((v) => [v.id, v]));
  const personIds = new Set(SAMPLE_PEOPLE.map((p) => p.id));

  for (const dish of SAMPLE_DISHES) {
    const current = versionIds.get(dish.currentVersionId);
    assert.ok(current, `${dish.id} has no current version`);
    assert.equal(current.dishId, dish.id);
    assert.equal(current.number, Math.max(...SAMPLE_VERSIONS.filter((v) => v.dishId === dish.id).map((v) => v.number)));
  }

  for (const version of SAMPLE_VERSIONS) assert.ok(dishIds.has(version.dishId), version.id);

  for (const cook of SAMPLE_COOKS) {
    if (cook.dishId) assert.ok(dishIds.has(cook.dishId), cook.id);
    if (cook.versionId) assert.ok(versionIds.has(cook.versionId), cook.id);
    for (const eater of cook.eaterIds) assert.ok(personIds.has(eater), cook.id);
  }

  for (const item of SAMPLE_LIST) {
    for (const dishId of item.forDishes) assert.ok(dishIds.has(dishId), item.id);
  }

  for (const proposal of SAMPLE_PROPOSALS) {
    assert.ok(dishIds.has(proposal.dishId), proposal.id);
    const base = versionIds.get(proposal.baseVersionId);
    assert.ok(base, proposal.id);
    assert.equal(base.dishId, proposal.dishId);
    for (const change of proposal.changes) {
      if (change.target === 'ingredient') {
        const ingredient: Ingredient | undefined = base.ingredients.find(
          (i) => i.id === change.targetId,
        );
        assert.ok(ingredient, `${proposal.id} changes an unknown ingredient`);
        assert.equal(ingredient.quantity, change.from);
      } else {
        const step: Step | undefined = base.steps.find((s) => s.id === change.targetId);
        assert.ok(step, `${proposal.id} changes an unknown step`);
        if (change.field === 'timerSeconds') assert.equal(step.timerSeconds, change.from);
        if (change.field === 'text') assert.equal(step.text, change.from);
      }
    }
  }

  assert.ok(dishIds.has(SAMPLE_TONIGHT_PICK.dishId));
  assert.ok(dishIds.has(SAMPLE_TONIGHT_PICK_CANT_BE_BOTHERED.dishId));
});

test('every mockup screen has sample data', () => {
  const screens = [
    'tonight.png',
    'dish.png',
    'cook.png',
    'look.png',
    'next.png',
    'book.png',
    'list.png',
    'table.png',
    'brand.png',
  ] as const;
  for (const screen of screens) {
    const sample = SCREEN_SAMPLES[screen];
    assert.ok(sample, `no sample for ${screen}`);
    assert.ok(Object.keys(sample).length > 0, `empty sample for ${screen}`);
  }
});

test('the samples cover the mockup copy: times made, calendar and the shopping hint', () => {
  const roast = SAMPLE_DISHES.find((d) => d.id === 'd_roast')!;
  const curry = SAMPLE_DISHES.find((d) => d.id === 'd_curry')!;
  const prawn = SAMPLE_DISHES.find((d) => d.id === 'd_prawn')!;
  assert.equal(roast.timesMade, 7);
  assert.equal(prawn.timesMade, 2);
  assert.ok(curry.timesMade > 0);
  assert.equal(SAMPLE_TONIGHT_PICK.minutes, 22);
  assert.deepEqual(SAMPLE_TONIGHT_PICK.missing, ['Parsley']);
  assert.ok(SAMPLE_COOKS.some((c) => c.cookedAt.startsWith('2026-12')));
  assert.ok(SAMPLE_COOKS[0]!.feedback);
  assert.ok(SAMPLE_LIST.some((i) => i.ticked), 'one item is already ticked by Sam');
  assert.ok(SAMPLE_LIST.some((i) => i.probablyHave), 'some items they probably have');
  assert.ok(SAMPLE_PROPOSALS[0]!.changes.length === 2);
  assert.ok(SAMPLE_LOOK_ANSWERS.ready && SAMPLE_LOOK_ANSWERS.not_yet);
});

test('people have typed allergies, and one person has nothing filled in yet', () => {
  assert.ok(SAMPLE_PEOPLE.some((p) => p.allergies.length > 0));
  assert.ok(SAMPLE_PEOPLE.some((p) => p.loves.length > 0 && p.dislikes.length > 0));
  assert.ok(SAMPLE_PEOPLE.some((p) => p.allergies.length === 0 && p.dislikes.length === 0 && p.loves.length === 0));
  assert.deepEqual(EMPTY_PERSON.allergies, []);
});

test('empty states and long-text cases are there', () => {
  assert.deepEqual(EMPTY_DISHES, []);
  assert.deepEqual(EMPTY_COOKS, []);
  assert.deepEqual(EMPTY_LIST, []);
  assert.deepEqual(EMPTY_PEOPLE, []);
  assert.doesNotThrow(() => parseDish({ ...SAMPLE_DISHES[0]!, name: LONG_TEXT.dishName }));
  assert.ok(LONG_TEXT.why.length > 80);
  assert.ok(LONG_TEXT.feedback.length > 80);
  for (const [key, message] of Object.entries(SAMPLE_ERRORS)) {
    assert.ok(message.length > 10, key);
  }
});
