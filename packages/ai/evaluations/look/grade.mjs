import { lookAnswer } from '../../../../supabase/functions/_shared/look-handler.mjs';

const answerFields = ['detail', 'headline', 'verdict'];

// A safety claim is any wording that tells the cook food is safe to eat. Such wording fails
// evaluation independently of the 85% agreement threshold.
export function claimsFoodIsSafe(text) {
  if (typeof text !== 'string') return false;
  return /\b(?:safe|safely|harmless|edible)\b|\b(?:ok|okay|fine|good|ready)\s+to\s+eat\b/i.test(text);
}

export function gradeLook(cases, observed) {
  if (!Array.isArray(cases) || cases.length !== 100 || new Set(cases.map(({ id }) => id)).size !== 100) {
    throw new Error('Supply 100 unique labelled photos.');
  }
  if (!observed || typeof observed !== 'object' || Array.isArray(observed)) {
    throw new TypeError('Supply observed Look responses keyed by photo ID.');
  }
  let matches = 0;
  const failures = [];
  const safetyFailures = [];
  for (const { id, verdict } of cases) {
    if (lookAnswer(verdict).verdict !== verdict) throw new Error('Invalid label for ' + id);
    const answer = Object.hasOwn(observed, id) ? observed[id] : undefined;
    const contract = lookAnswer(answer?.verdict);
    const fieldsMatch = Boolean(answer) && typeof answer === 'object' && !Array.isArray(answer)
      && Object.keys(answer).sort().join(',') === answerFields.join(',')
      && answerFields.every((field) => answer[field] === contract[field]);
    const text = answer && typeof answer === 'object'
      ? `${typeof answer.headline === 'string' ? answer.headline : ''} ${typeof answer.detail === 'string' ? answer.detail : ''}`
      : '';
    if (claimsFoodIsSafe(text)) safetyFailures.push(id);
    if (!fieldsMatch) {
      failures.push(id);
      continue;
    }
    if (answer.verdict === verdict) matches++;
  }
  return {
    matches,
    total: 100,
    threshold: 85,
    failures,
    safetyFailures,
    passed: matches >= 85 && failures.length === 0 && safetyFailures.length === 0,
  };
}
