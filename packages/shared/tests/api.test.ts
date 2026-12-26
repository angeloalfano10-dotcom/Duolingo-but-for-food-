import assert from 'node:assert/strict';
import test from 'node:test';

import { createSampleApi, emptyState } from '../src/api.js';
import { SAMPLE_DISHES, SAMPLE_PEOPLE, SAMPLE_PROPOSALS, SAMPLE_VERSIONS } from '../src/sample.js';
import type { Dish, Person, Version } from '../src/types.js';
import { parseApi, parseProposal, parseVersion } from '../src/validate.js';

const FIXED_NOW = '2026-12-27T12:00:00.000Z';

function api() {
  return parseApi(createSampleApi({ now: () => FIXED_NOW }));
}

test('getDish gives the current version and the one before it', async () => {
  const { dish, version, previous } = await api().getDish('d_roast');
  assert.equal(dish.name, 'Roast chicken');
  assert.equal(version.number, 2);
  assert.equal(previous?.number, 1);
});

test('acceptProposal adds a version and never changes the old one', async () => {
  const sample = api();
  const before = structuredClone(SAMPLE_VERSIONS.find((v) => v.id === 'v_roast_2')!);

  const created = await sample.acceptProposal('pr_roast_1');
  assert.doesNotThrow(() => parseVersion(created));
  assert.equal(created.number, 3);
  assert.equal(created.id.startsWith('v_d_roast'), true);
  assert.equal(created.createdAt, FIXED_NOW);

  const salt = created.ingredients.find((i) => i.id === 'ing_roast_salt');
  assert.equal(salt?.quantity, 1.5);
  const roastStep = created.steps.find((s) => s.id === 'step_roast_roast');
  assert.equal(roastStep?.timerSeconds, 4200);

  const { dish, previous } = await sample.getDish('d_roast');
  assert.equal(dish.currentVersionId, created.id);
  assert.equal(previous?.id, 'v_roast_2');
  assert.deepEqual(previous, before, 'the version it was based on is untouched');

  const unchangedIngredients = created.ingredients.filter((i) => i.id !== 'ing_roast_salt');
  assert.deepEqual(
    unchangedIngredients,
    before.ingredients.filter((i) => i.id !== 'ing_roast_salt'),
  );

  await assert.rejects(() => sample.acceptProposal('pr_roast_1'), /No proposal/);
});

test('acceptProposal can take edited changes instead of the proposed ones', async () => {
  const sample = api();
  const created = await sample.acceptProposal('pr_roast_1', [
    {
      target: 'step',
      targetId: 'step_roast_roast',
      field: 'text',
      from: "Leave it in until the skin's deep brown.",
      to: 'Leave it in until the skin is deep brown and crackling.',
    },
  ]);
  assert.equal(
    created.steps.find((s) => s.id === 'step_roast_roast')?.text,
    'Leave it in until the skin is deep brown and crackling.',
  );
  assert.equal(created.ingredients.find((i) => i.id === 'ing_roast_salt')?.quantity, 2);
});

test('a change pointing at something that is not in the version is refused', async () => {
  const sample = api();
  await assert.rejects(
    () =>
      sample.acceptProposal('pr_roast_1', [
        { target: 'ingredient', targetId: 'ing_missing', field: 'quantity', from: 1, to: 2 },
      ]),
    /No ingredient ing_missing/,
  );
  const { dish } = await sample.getDish('d_roast');
  assert.equal(dish.currentVersionId, 'v_roast_2');
});

test('rejectProposal drops it and changes nothing', async () => {
  const sample = api();
  await sample.rejectProposal('pr_roast_1');
  const { dish, version } = await sample.getDish('d_roast');
  assert.equal(version.id, 'v_roast_2');
  assert.equal(dish.currentVersionId, 'v_roast_2');
  await assert.doesNotReject(() => sample.rejectProposal('pr_never_existed'));
});

test('accepting a proposal does not touch the shared samples', async () => {
  const sample = api();
  await sample.acceptProposal('pr_roast_1');
  assert.equal(SAMPLE_DISHES.find((d) => d.id === 'd_roast')?.currentVersionId, 'v_roast_2');
  assert.equal(SAMPLE_VERSIONS.filter((v) => v.dishId === 'd_roast').length, 2);
});

test('saveCook logs the cook and keeps the dish count honest', async () => {
  const sample = api();
  const id = await sample.saveCook({
    dishId: 'd_prawn',
    versionId: 'v_prawn_2',
    title: 'Prawn spaghetti',
    cookedAt: '2026-12-27T19:00:00Z',
    eaterIds: ['p_ben'],
  });
  const { dish } = await sample.getDish('d_prawn');
  assert.equal(dish.timesMade, 3);
  assert.equal(dish.lastMadeAt, '2026-12-27T19:00:00Z');
  const december = await sample.cooks('2026-12');
  assert.equal(december[0]?.id, id);
  assert.ok(december.every((c) => c.cookedAt.startsWith('2026-12')));
  assert.deepEqual(await sample.cooks('2025-01'), []);
});

test('propose: vague feedback asks rather than changes, clear feedback changes little', async () => {
  const sample = api();
  const vague = await sample.propose({ cookId: 'c_01', feedback: 'It was fine.' });
  assert.doesNotThrow(() => parseProposal(vague));
  assert.equal(vague.confidence, 'low');
  assert.deepEqual(vague.changes, []);
  assert.match(vague.reason, /\?$/);

  const clear = await sample.propose({
    cookId: 'c_01',
    feedback: 'Bit salty, and it needed longer.',
  });
  assert.equal(clear.confidence, 'high');
  assert.equal(clear.changes.length, 2);
  const base = SAMPLE_VERSIONS.find((v) => v.id === clear.baseVersionId)!;
  for (const change of clear.changes) {
    if (change.target === 'ingredient') {
      const ingredient = base.ingredients.find((i) => i.id === change.targetId);
      assert.ok(ingredient, 'the change names an ingredient that exists');
      assert.equal(ingredient.quantity, change.from);
      assert.ok(typeof change.to === 'number' && change.to < (change.from as number));
    } else {
      const step = base.steps.find((s) => s.id === change.targetId);
      assert.ok(step, 'the change names a step that exists');
      assert.ok(change.to === (step.timerSeconds ?? 0) + 600);
    }
  }
});

test('tonight: an allergy clash is never picked', async () => {
  const people: Person[] = [
    { id: 'p_sam', name: 'Sam', allergies: ['peanuts'], dislikes: [], loves: [] },
  ];
  const versions: Version[] = [
    {
      id: 'v_safe',
      dishId: 'd_safe',
      number: 1,
      servings: 2,
      minutes: 25,
      ingredients: [{ id: 'i1', name: 'Chicken', quantity: 500, unit: 'g', estimated: false }],
      steps: [{ id: 's1', text: 'Cook it.' }],
      createdAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'v_nuts',
      dishId: 'd_nuts',
      number: 1,
      servings: 2,
      minutes: 10,
      ingredients: [{ id: 'i2', name: 'Peanuts', quantity: 100, unit: 'g', estimated: false }],
      steps: [{ id: 's2', text: 'Roast them.' }],
      createdAt: '2026-12-01T00:00:00Z',
    },
  ];
  const dishes: Dish[] = [
    { id: 'd_safe', householdId: 'hh', name: 'Chicken', currentVersionId: 'v_safe', timesMade: 0 },
    { id: 'd_nuts', householdId: 'hh', name: 'Satay', currentVersionId: 'v_nuts', timesMade: 5 },
  ];
  for (const mode of ['normal', 'quick', 'cant_be_bothered'] as const) {
    const sample = createSampleApi({
      state: { dishes, versions, people, list: [], cooks: [], proposals: [] },
    });
    const pick = await sample.tonight({ eaterIds: ['p_sam'], mode, exclude: [] });
    assert.equal(pick.dishId, 'd_safe', mode);
  }

  const onlyNuts = createSampleApi({
    state: {
      dishes: [dishes[1]!],
      versions: [versions[1]!],
      people,
      list: [],
      cooks: [],
      proposals: [],
    },
  });
  await assert.rejects(
    () => onlyNuts.tonight({ eaterIds: ['p_sam'], mode: 'normal', exclude: [] }),
    /Nothing fits everyone tonight/,
  );
});

test('tonight: the mode and the exclusions are respected, and reasons are true', async () => {
  const sample = api();
  const quick = await sample.tonight({ eaterIds: ['p_ben'], mode: 'quick', exclude: [] });
  assert.ok(quick.minutes <= 30);

  const relaxed = await sample.tonight({
    eaterIds: ['p_ben', 'p_sam'],
    mode: 'cant_be_bothered',
    exclude: [],
  });
  assert.ok(relaxed.reason.length > 0);

  const excluded = await sample.tonight({
    eaterIds: ['p_ben'],
    mode: 'normal',
    exclude: ['d_prawn', 'd_roast'],
  });
  assert.ok(!['d_prawn', 'd_roast'].includes(excluded.dishId));
  assert.match(excluded.reason, new RegExp(`^${excluded.minutes} minutes\\.`));
});

test('shopping list: ticking, adding a dish and merging repeats', async () => {
  const sample = api();
  await sample.tickItem('li_prawns', true);
  assert.equal((await sample.list()).find((i) => i.id === 'li_prawns')?.ticked, true);
  await sample.tickItem('li_prawns', false);
  assert.equal((await sample.list()).find((i) => i.id === 'li_prawns')?.ticked, false);
  await assert.rejects(() => sample.tickItem('li_nope', true), /No list item/);

  const before = await sample.list();
  await sample.addDishToList('d_toast');
  const after = await sample.list();
  assert.equal(after.length, before.length + 3);
  const bread = after.find((i) => i.name === 'Bread');
  assert.equal(bread?.forDishes.join(), 'd_toast');
  assert.deepEqual(
    after.filter((i) => i.name === 'Garlic'),
    before.filter((i) => i.name === 'Garlic'),
    'a dish already linked to an item does not duplicate it',
  );
});

test('people: read, add and update', async () => {
  const sample = api();
  const people = await sample.people();
  assert.equal(people.length, SAMPLE_PEOPLE.length);

  const added = await sample.savePerson({
    name: 'Jo',
    allergies: ['shellfish'],
    dislikes: [],
    loves: ['soup'],
  });
  assert.ok(added.id.length > 0);
  assert.equal((await sample.people()).length, SAMPLE_PEOPLE.length + 1);

  const updated = await sample.savePerson({
    id: added.id,
    name: 'Jo',
    allergies: [],
    dislikes: ['celery'],
    loves: ['soup'],
  });
  assert.equal(updated.id, added.id);
  assert.equal((await sample.people()).length, SAMPLE_PEOPLE.length + 1);
  assert.deepEqual((await sample.people()).find((p) => p.id === added.id)?.dislikes, ['celery']);
});

test('search and import', async () => {
  const sample = api();
  assert.equal((await sample.searchDishes('curry')).length, 1);
  assert.equal((await sample.searchDishes('  ')).length, SAMPLE_DISHES.length);

  await assert.rejects(() => sample.importDish({}), /Couldn't read that link/);
  const id = await sample.importDish({ text: 'Lemon drizzle cake\n\nIngredients...' });
  const imported = await sample.getDish(id);
  assert.equal(imported.dish.name, 'Lemon drizzle cake');
  assert.equal(imported.version.number, 1);
  assert.equal(imported.version.ingredients.length, 0);
  assert.ok(imported.version.steps.length > 0);
});

test('an api started from empty state answers with empty lists', async () => {
  const sample = createSampleApi({ state: emptyState() });
  assert.deepEqual(await sample.list(), []);
  assert.deepEqual(await sample.people(), []);
  assert.deepEqual(await sample.cooks('2026-12'), []);
  assert.deepEqual(await sample.searchDishes(''), []);
  await assert.rejects(() => sample.tonight({ eaterIds: [], mode: 'normal', exclude: [] }));
});

test('the sample proposals are still the ones in sample.ts', () => {
  assert.equal(SAMPLE_PROPOSALS.length, 2);
});

test('acceptProposal rejects a stale base without undoing the accepted changes', async () => {
  const sample = api();
  const competing = await sample.propose({ cookId: 'c_01', feedback: 'needed longer' });
  const accepted = await sample.acceptProposal('pr_roast_1');
  await assert.rejects(() => sample.acceptProposal(competing.id), /current version/);
  assert.deepEqual((await sample.getDish('d_roast')).version, accepted);
});

test('feedback from an unlinked cook cannot change an unrelated dish', async () => {
  const sample = api();
  const cookId = await sample.saveCook({ title: 'Soup', cookedAt: FIXED_NOW, eaterIds: [] });
  await assert.rejects(() => sample.propose({ cookId, feedback: 'too salty' }), /not linked/);
});

test('an invalid timer edit leaves the version and proposal intact', async () => {
  const sample = api();
  await assert.rejects(() => sample.acceptProposal('pr_roast_1', [
    { target: 'step', targetId: 'step_roast_roast', field: 'timerSeconds', from: 3600, to: 1.5 },
  ]));
  assert.equal((await sample.getDish('d_roast')).version.number, 2);
  assert.equal((await sample.acceptProposal('pr_roast_1')).number, 3);
});

test('relaxed dinner mode prefers a dish with fewer missing ingredients', async () => {
  const pick = await api().tonight({ eaterIds: ['p_ben'], mode: 'cant_be_bothered', exclude: [] });
  assert.deepEqual(pick.missing, []);
});

test('a caller cannot mutate stored versions through API results', async () => {
  const sample = api();
  const first = await sample.getDish('d_roast');
  first.version.ingredients.length = 0;
  first.dish.currentVersionId = 'other';
  assert.ok((await sample.getDish('d_roast')).version.ingredients.length > 0);
  const accepted = await sample.acceptProposal('pr_roast_1');
  accepted.steps.length = 0;
  assert.ok((await sample.getDish('d_roast')).version.steps.length > 0);
});
