import assert from 'node:assert/strict';
import test from 'node:test';
import { parseVersion } from '../../../shared/dist/src/index.js';
import { cases } from './cases.mjs';
import { evaluateProposal, evaluateResponses } from './evaluate.mjs';

function proposal(testCase, changes, reason = 'Keep dinner simple.') {
  return {
    id: 'proposal-1',
    dishId: testCase.version.dishId,
    baseVersionId: testCase.version.id,
    reason,
    confidence: changes.length ? 'high' : 'low',
    changes,
  };
}

const salt = { target: 'ingredient', targetId: 'salt', field: 'quantity', from: 2, to: 1.5 };

test('the catalogue has 50 unique cases with valid shared recipe versions', () => {
  assert.equal(cases.length, 50);
  assert.equal(new Set(cases.map(({ id }) => id)).size, 50);
  for (const { version, expected } of cases) {
    assert.doesNotThrow(() => parseVersion(version));
    for (const { targetId, field } of expected.edits) {
      const targets = field === 'quantity' ? version.ingredients : version.steps;
      assert.ok(targets.some(({ id }) => id === targetId), targetId);
    }
  }
});

test('grades a grounded change and rejects duplicates, invented targets, and stale values', () => {
  const exact = cases[0];
  assert.deepEqual(evaluateProposal(exact, proposal(exact, [salt])), []);
  assert.match(evaluateProposal(exact, proposal(exact, [salt, salt])).join(), /Repeated edit/);
  assert.match(evaluateProposal(exact, proposal(exact, [{ ...salt, targetId: 'invented' }])).join(), /Unknown ingredient/);
  assert.match(evaluateProposal(exact, proposal(exact, [{ ...salt, from: 3 }])).join(), /wrong original value/);
  assert.match(evaluateProposal(exact, { ...proposal(exact, [salt]), baseVersionId: 'old-version' }).join(), /wrong dish or version/);
});

test('rejects large changes and checks that clarification addresses the ambiguity', () => {
  const small = cases.find(({ id }) => id === '03-too-salty');
  assert.deepEqual(evaluateProposal(small, proposal(small, [{ ...salt, to: 1.75 }])), []);
  assert.match(evaluateProposal(small, proposal(small, [{ ...salt, to: 0.25 }])).join(), /Unexpected replacement/);

  const ambiguous = cases.find(({ id }) => id === '21-ambiguous-time');
  assert.deepEqual(evaluateProposal(ambiguous, proposal(ambiguous, [], 'Which step needed longer?')), []);
  assert.match(evaluateProposal(ambiguous, proposal(ambiguous, [], 'What is your favourite meal? No changes.')).join(), /did not ask/);
});

test('counts missing outputs as failures and rejects unknown case IDs', () => {
  const exact = cases[0];
  const results = evaluateResponses({ [exact.id]: proposal(exact, [salt]) });
  assert.equal(results.filter(({ problems }) => !problems.length).length, 1);
  assert.equal(results.filter(({ problems }) => problems.includes('No response recorded.')).length, 49);
  assert.throws(() => evaluateResponses({ typo: {} }), /Unknown case IDs: typo/);
});

test('all 50 scenarios exercise the actual proposal engine', async (t) => {
  const { proposeRecipeEdits } = await import('../../../../supabase/functions/_shared/living-recipe.mjs');
  for (const testCase of cases) {
    await t.test(testCase.id, () => {
      const response = {
        ...proposal(testCase, []),
        ...proposeRecipeEdits(testCase),
      };
      assert.deepEqual(evaluateProposal(testCase, response), []);
    });
  }
});


test('shared validation rejects an empty high-confidence proposal', () => {
  const exact = cases[0];
  const empty = { ...proposal(exact, []), confidence: 'high' };
  assert.match(evaluateProposal(exact, empty).join(), /at least one change/);
});
