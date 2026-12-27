import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COOK_SESSION_MAX_AGE_MS,
  cookSessionKey,
  parseCookSession,
} from '../../screens/cook-look/cookSessionData.ts';

const NOW = 1_800_000_000_000;
const TIMERS = [
  {
    id: 'timer-1',
    label: 'Step 1',
    durationSeconds: 300,
    remainingMs: 120000,
    endAt: null,
    status: 'paused',
    stepId: 's1',
  },
];
const VALID = {
  versionId: 'v1',
  stepIndex: 2,
  checkedIngredientIds: { i1: true, i2: 'yes' },
  usingAltByStep: { s1: 'oven', s2: null },
  timers: TIMERS,
  activeTimerId: 'timer-1',
  savedAt: NOW - 5000,
};

test('cook session keys stay scoped to the account, household and dish', () => {
  assert.equal(cookSessionKey('actor', 'home', 'dish'), 'butterthumb:ui:actor:home:cook:dish');
  assert.notEqual(cookSessionKey('a', 'h', 'd'), cookSessionKey('b', 'h', 'd'));
});

test('persisted cook session restores steps, timers and pending progress for the same version', () => {
  const restored = parseCookSession(JSON.stringify(VALID), NOW, 'v1');
  assert.equal(restored?.stepIndex, 2);
  assert.equal(restored?.activeTimerId, 'timer-1');
  assert.deepEqual(restored?.checkedIngredientIds, { i1: true });
  assert.deepEqual(restored?.usingAltByStep, { s1: 'oven', s2: null });
  assert.equal(restored?.timers[0]?.remainingMs, 120000);
});

test('stale, malformed or other-version sessions are ignored instead of crashing cook mode', () => {
  assert.equal(parseCookSession(null, NOW), null);
  assert.equal(parseCookSession('{', NOW), null);
  assert.equal(parseCookSession(JSON.stringify({ ...VALID, savedAt: NOW - COOK_SESSION_MAX_AGE_MS - 1 }), NOW), null);
  assert.equal(parseCookSession(JSON.stringify(VALID), NOW, 'v2'), null);
  assert.equal(parseCookSession(JSON.stringify({ ...VALID, timers: [{ ...TIMERS[0], status: 'lost' }] }), NOW), null);
  assert.equal(parseCookSession(JSON.stringify({ ...VALID, timers: [] }), NOW), null);
});
