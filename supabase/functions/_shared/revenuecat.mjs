import { handler, input, RequestError, uuid } from './backend.mjs';

function equalHeader(value, expected) {
  if (!expected || value?.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= value.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

function entitlement(subscriber, id, sandbox) {
  const entry = subscriber.entitlements[id];
  if (!entry) return { active: false, until: null };
  const subscription = subscriber.subscriptions?.[entry.product_identifier];
  if (!subscription || subscription.is_sandbox !== sandbox) return { active: false, until: null };
  const until = entry.expires_date;
  if (until !== null && (typeof until !== 'string' || !Number.isFinite(Date.parse(until)))) {
    throw new RequestError(502, 'RevenueCat returned an invalid entitlement.');
  }
  return { active: true, until };
}

export function revenueCatHandler({ db, bearer, apiKey, plusId, householdId, sandbox = false, fetcher = fetch }) {
  return handler(async (request) => {
    if (!equalHeader(request.headers.get('authorization'), bearer)) throw new RequestError(401, 'Webhook authentication failed.');
    if (!apiKey || !plusId || !householdId) throw new RequestError(503, 'RevenueCat is not configured.');

    const { event } = await input(request, 96_000);
    if (!event || typeof event.type !== 'string') throw new RequestError(400, 'RevenueCat event required.');
    if (event.type === 'TEST') return { updated: 0 };

    const unique = new Set([event.app_user_id, event.original_app_user_id,
      ...(Array.isArray(event.aliases) ? event.aliases : []),
      ...(Array.isArray(event.transferred_from) ? event.transferred_from : []),
      ...(Array.isArray(event.transferred_to) ? event.transferred_to : [])]
      .filter((id) => typeof id === 'string' && uuid.test(id)));
    if (unique.size > 25) throw new RequestError(400, 'Too many RevenueCat aliases.');

    for (const actor of unique) {
      const response = await fetcher('https://api.revenuecat.com/v1/subscribers/' + actor, {
        headers: { authorization: 'Bearer ' + apiKey, accept: 'application/json' },
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) throw new RequestError(502, 'RevenueCat subscriber lookup failed.');
      const snapshot = await response.json();
      const entitlements = snapshot.subscriber?.entitlements;
      if (!entitlements || typeof entitlements !== 'object' || Array.isArray(entitlements) ||
          !Number.isFinite(Date.parse(snapshot.request_date ?? ''))) {
        throw new RequestError(502, 'RevenueCat subscriber snapshot is unavailable.');
      }

      const plus = entitlement(snapshot.subscriber, plusId, sandbox);
      const household = entitlement(snapshot.subscriber, householdId, sandbox);
      await db.rpc('record_revenuecat_entitlements', {
        actor, has_plus: plus.active, plus_end: plus.until, has_household: household.active,
        household_end: household.until, observed: snapshot.request_date,
      }, { service: true });
    }
    return { updated: unique.size };
  });
}
