import test from 'node:test';
import assert from 'node:assert/strict';
import { toDish, toListItem, toPerson, toProposal, toSharedPerson, recentCalendarMonths } from '../connected-mapping.ts';

test('C8 display quantities and chosen ticker name survive the UI mapping', () => {
  const dish = toDish({ id: 'd1', householdId: 'hh', name: 'Soup', currentVersionId: 'v1', timesMade: 3 }, 31);
  const item = { id: 'i1', name: 'Potatoes', amount: '2 kg', aisle: 'Produce', forDishes: [dish.id], probablyHave: false, ticked: true, tickedByName: 'Sam' };
  assert.equal(toListItem(item, [dish]).amount, '2 kg');
  assert.equal(toListItem(item, [dish]).fromDishName, 'Soup');
  assert.equal(toListItem(item, [dish]).tickedByName, 'Sam');
  assert.equal(toListItem({ ...item, ticked: false }, [dish]).tickedByName, undefined);
});

test('person mapping writes only server fields and never guesses allergies', () => {
  const person = { id: 'p1', name: 'Sam', allergies: ['peanuts'], dislikes: [], loves: [] };
  const ui = toPerson(person, false);
  assert.equal(ui.isActiveTonight, false);
  assert.deepEqual(toSharedPerson(ui), { name: 'Sam', allergies: ['peanuts'], dislikes: [], loves: [] });
});

test('proposal display labels preserve server-authored changes and proposal id', () => {
  const proposed = { id: 'p', dishId: 'd', baseVersionId: 'v', changes: [{ target: 'step', targetId: 's', field: 'text', from: 'Original', to: 'Updated' }], reason: 'Requested', confidence: 'high' };
  const ui = toProposal(proposed);
  assert.equal(ui.id, 'p');
  assert.deepEqual({ ...ui.changes[0], label: undefined }, { ...proposed.changes[0], label: undefined });
  assert.equal(ui.changes[0].label, 'Updated');
});

test('calendar loads both months, including new year rollover', () => {
  assert.deepEqual(recentCalendarMonths(new Date('2026-01-01T00:00:00Z')), ['2026-01', '2025-12']);
});
