import { lookAnswer } from '../../../../supabase/functions/_shared/look-handler.mjs';

export function gradeLook(cases, observed) {
  if (cases.length !== 100 || new Set(cases.map(({ id }) => id)).size !== 100) {
    throw new Error('Supply 100 unique labelled photos.');
  }
  let matches = 0;
  const failures = [];
  for (const { id, verdict } of cases) {
    if (lookAnswer(verdict).verdict !== verdict) throw new Error('Invalid label for ' + id);
    const answer = Object.hasOwn(observed, id) ? observed[id] : undefined;
    const contract = lookAnswer(answer?.verdict);
    if (!answer || answer.verdict !== contract.verdict || answer.headline !== contract.headline || answer.detail !== contract.detail || answer.addSeconds !== undefined) {
      failures.push(id);
      continue;
    }
    if (answer.verdict === verdict) matches++;
  }
  return { matches, total: 100, failures, passed: matches >= 85 && failures.length === 0 };
}
