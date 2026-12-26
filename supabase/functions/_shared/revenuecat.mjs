import { enforceRateLimit, handler, input, RequestError, uuid } from './backend.mjs';

const MAX_ALIASES = 25;
const DEFAULT_CONCURRENCY = 5;
const DEFAULT_ALIAS_TIMEOUT_MS = 12_000;
const DEFAULT_TOTAL_TIMEOUT_MS = 90_000;

function equalHeader(value, expected) {
  if (!expected || value?.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= value.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

function boundedInteger(value, fallback, minimum, maximum) {
  return Number.isInteger(value) && value >= minimum ? Math.min(value, maximum) : fallback;
}

function withTimeout(promise, timeoutMs) {
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('The RevenueCat lookup timed out.')), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function entitlement(subscriber, id, sandbox, observedMs) {
  const entry = subscriber.entitlements[id];
  if (!entry) return { active: false, until: null };
  const subscription = subscriber.subscriptions?.[entry.product_identifier];
  if (!subscription || subscription.is_sandbox !== sandbox) return { active: false, until: null };
  const until = entry.expires_date;
  if (until !== null && (typeof until !== 'string' || !Number.isFinite(Date.parse(until)))) {
    throw new RequestError(502, 'RevenueCat returned an invalid entitlement.');
  }
  const active = until === null || Date.parse(until) > observedMs;
  return { active, until };
}

export function revenueCatHandler({
  db,
  bearer,
  apiKey,
  plusId,
  householdId,
  sandbox = false,
  fetcher = fetch,
  concurrency = DEFAULT_CONCURRENCY,
  aliasTimeoutMs = DEFAULT_ALIAS_TIMEOUT_MS,
  totalTimeoutMs = DEFAULT_TOTAL_TIMEOUT_MS,
}) {
  const maxConcurrency = boundedInteger(concurrency, DEFAULT_CONCURRENCY, 1, 10);
  const perAliasTimeout = boundedInteger(aliasTimeoutMs, DEFAULT_ALIAS_TIMEOUT_MS, 1, 120_000);
  const requestBudget = boundedInteger(totalTimeoutMs, DEFAULT_TOTAL_TIMEOUT_MS, 1, 150_000);

  return handler(async (request) => {
    if (!equalHeader(request.headers.get('authorization'), bearer)) throw new RequestError(401, 'Webhook authentication failed.');
    if (!apiKey || !plusId || !householdId) throw new RequestError(503, 'RevenueCat is not configured.');
    await enforceRateLimit(db, 'webhook:revenuecat', 120, 60,
      'Too many webhook deliveries. Try again shortly.');

    const { event } = await input(request, 96_000);
    if (!event || typeof event.type !== 'string') throw new RequestError(400, 'RevenueCat event required.');
    if (event.type === 'TEST') return { updated: 0 };

    const unique = new Set([event.app_user_id, event.original_app_user_id,
      ...(Array.isArray(event.aliases) ? event.aliases : []),
      ...(Array.isArray(event.transferred_from) ? event.transferred_from : []),
      ...(Array.isArray(event.transferred_to) ? event.transferred_to : [])]
      .filter((id) => typeof id === 'string' && uuid.test(id)));
    if (unique.size > MAX_ALIASES) throw new RequestError(400, 'Too many RevenueCat aliases.');

    const deadline = Date.now() + requestBudget;
    const actors = [...unique];

    const reconcile = async (actor) => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new RequestError(502, 'RevenueCat subscriber lookup failed.');
      const timeoutMs = Math.max(1, Math.min(perAliasTimeout, remaining));
      let response;
      try {
        response = await withTimeout(fetcher('https://api.revenuecat.com/v1/subscribers/' + actor, {
          headers: { authorization: 'Bearer ' + apiKey, accept: 'application/json' },
          signal: AbortSignal.timeout(timeoutMs),
        }), timeoutMs);
      } catch {
        throw new RequestError(502, 'RevenueCat subscriber lookup failed.');
      }
      if (!response.ok) {
        try { await response.body?.cancel(); } catch { /* Nothing left to drain. */ }
        throw new RequestError(502, 'RevenueCat subscriber lookup failed.');
      }
      let snapshot;
      try {
        const jsonBudget = Math.max(1, Math.min(perAliasTimeout, deadline - Date.now()));
        snapshot = await withTimeout(response.json(), jsonBudget);
      } catch {
        throw new RequestError(502, 'RevenueCat subscriber snapshot is unavailable.');
      }
      const entitlements = snapshot?.subscriber?.entitlements;
      const observed = snapshot?.request_date;
      if (!entitlements || typeof entitlements !== 'object' || Array.isArray(entitlements) ||
          !Number.isFinite(Date.parse(observed ?? ''))) {
        throw new RequestError(502, 'RevenueCat subscriber snapshot is unavailable.');
      }

      const observedMs = Date.parse(observed);
      const plus = entitlement(snapshot.subscriber, plusId, sandbox, observedMs);
      const household = entitlement(snapshot.subscriber, householdId, sandbox, observedMs);
      await db.rpc('record_revenuecat_entitlements', {
        actor, has_plus: plus.active, plus_end: plus.until, has_household: household.active,
        household_end: household.until, observed,
      }, { service: true });
    };

    let next = 0;
    let failure = null;
    const workers = Array.from({ length: Math.min(maxConcurrency, actors.length) }, async () => {
      while (failure === null) {
        const index = next++;
        if (index >= actors.length) return;
        try {
          await reconcile(actors[index]);
        } catch (error) {
          if (failure === null) failure = error;
          return;
        }
      }
    });
    await Promise.all(workers);
    if (failure !== null) throw failure;
    return { updated: actors.length };
  });
}

