import { parseProposal, safeParse } from '../../../shared/dist/src/index.js';
import { cases } from './cases.mjs';

function matchesValue(expected, actual) {
  if (!expected.interval) return actual === expected.value;
  if (typeof actual !== 'number') return false;
  const { min = -Infinity, max = Infinity, minExclusive = -Infinity, maxExclusive = Infinity } = expected.interval;
  return actual >= min && actual <= max && actual > minExclusive && actual < maxExclusive;
}

export function evaluateProposal(testCase, output) {
  const parsed = safeParse(parseProposal, output);
  if (!parsed.ok) return parsed.problems;

  const proposal = parsed.value;
  const { version, expected } = testCase;
  const problems = [];

  if (proposal.dishId !== version.dishId || proposal.baseVersionId !== version.id) {
    problems.push('Proposal identifies the wrong dish or version.');
  }

  const seen = new Set();
  for (const change of proposal.changes) {
    const key = `${change.targetId}:${change.field}`;
    if (seen.has(key)) {
      problems.push(`Repeated edit to ${key}.`);
      continue;
    }
    seen.add(key);

    const targets = change.target === 'ingredient' ? version.ingredients : version.steps;
    const target = targets.find(({ id }) => id === change.targetId);
    if (!target) {
      problems.push(`Unknown ${change.target} ${change.targetId}.`);
      continue;
    }
    if (change.from !== (target[change.field] ?? null)) {
      problems.push(`Edit to ${key} has the wrong original value.`);
    }

    const expectation = expected.edits.find(({ targetId, field }) => targetId === change.targetId && field === change.field);
    if (!expectation || !matchesValue(expectation, change.to)) {
      problems.push(`Unexpected replacement for ${key}.`);
    }
  }

  for (const { targetId, field } of expected.edits) {
    if (!seen.has(`${targetId}:${field}`)) problems.push(`No edit to ${targetId}:${field}.`);
  }

  if (expected.question && (!proposal.reason.trimEnd().endsWith('?') || !expected.question.test(proposal.reason))) {
    problems.push('The proposal did not ask about the unclear feedback.');
  }
  if (proposal.changes.length === 0 && proposal.confidence !== 'low') {
    problems.push('An empty proposal must be low confidence.');
  }
  return problems;
}

export function evaluateResponses(outputs) {
  if (!outputs || typeof outputs !== 'object' || Array.isArray(outputs)) {
    throw new TypeError('Supply an object keyed by evaluation case ID.');
  }
  const known = new Set(cases.map(({ id }) => id));
  const unknown = Object.keys(outputs).filter((id) => !known.has(id));
  if (unknown.length) throw new Error(`Unknown case IDs: ${unknown.join(', ')}`);

  return cases.map((testCase) => ({
    id: testCase.id,
    problems: Object.hasOwn(outputs, testCase.id)
      ? evaluateProposal(testCase, outputs[testCase.id])
      : ['No response recorded.'],
  }));
}
