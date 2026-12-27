import { RequestError, uuid } from './backend.mjs';

const service = { service: true };
const HEADER_NAMES = ['idempotency-key', 'x-idempotency-key', 'x-mutation-id'];

export function parseMutationId(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !uuid.test(value.trim())) {
    throw new RequestError(400, 'mutationId must be a UUID.');
  }
  return value.trim().toLowerCase();
}

export function headerMutationId(request) {
  for (const name of HEADER_NAMES) {
    const raw = request.headers.get(name);
    if (raw === null) continue;
    const value = raw.trim();
    if (value === '') return null;
    return parseMutationId(value);
  }
  return null;
}

export function resolveMutationId(headerId, bodyValue) {
  const bodyId = parseMutationId(bodyValue);
  if (headerId !== null && bodyId !== null && headerId !== bodyId) {
    throw new RequestError(400, 'mutationId and Idempotency-Key must match.');
  }
  return headerId ?? bodyId;
}

export async function lookupIdempotency(db, { actor, feature, mutationId }) {
  if (mutationId === null || mutationId === undefined) return null;
  const result = await db.rpc('lookup_ai_idempotency', {
    p_actor: actor,
    p_feature: feature,
    p_mutation_id: mutationId,
  }, service);
  if (result?.replay === true && result.response !== undefined && result.response !== null) {
    return { replay: true, response: result.response };
  }
  if (result?.pending === true) {
    throw new RequestError(
      429,
      'This request is already in progress. Try again shortly.',
      'PT429',
      1,
    );
  }
  return null;
}

export function replayResult(response) {
  return { __aiReplay: true, response };
}

export function isReplayResult(value) {
  return Boolean(value && typeof value === 'object' && value.__aiReplay === true);
}
