# Backend/data integration handoff

Base: Angelo's `integration/backend-consolidation` at
`6db606ff494ac42082f87a472865a466dc4efdd3`. This branch owns the app data
boundary, not the screens, package manifest, native configuration or deployment.
No database migration or production configuration was changed.

## Integration fixes

- `createDataService` restores the previously selected household only if it
  is still in the available membership list. An explicitly selected household
  takes precedence. Known-offline cold start uses the actor-scoped journal
  directly; if this device has never loaded a household it reports the existing
  "Open Butterthumb online once..." error rather than inventing a household.
- Services now end permanently when their authenticated actor changes, becomes
  null, or the caller disposes them. Cached reads, queue operations, subscriptions,
  and automatic 401 retries through the service are actor-guarded. Session refresh
  must return the original actor before any retry. Bootstrap is guarded too.
  Rebuild the service with a valid session after authentication or household
  changes. An in-flight network request cannot be unsent; the server still
  enforces membership/RLS and the client rejects a stale response.
- C5 imports forward the caller's optional UUID `mutationId` to
  `import-recipe`. A photo import uses that same UUID for the sanitized upload
  key; retry the same logical input with the same UUID. Look and proposal request
  UUIDs continue to use the pre-existing idempotency headers.
- All user-facing manual list adds use the C8 RPC. When the SQLite/offline
  runtime is configured, the manual-add intent is persisted before sending, with
  a stable UUID, actor and household. Replay is idempotent via the existing C8
  contribution ledger; no speculative client-side merging of amounts or names.
  Server acknowledgements replace provisional rows with the authoritative
  shopping item and revision in one journal write; recent acknowledgements
  are bounded to 100 per scope. List reads guard against a stale in-flight
  snapshot replacing a completed mutation.
- Rate-limit responses with PostgREST's `PT429` code (even if the SDK does not
  include an HTTP status) remain retryable in the offline outbox.
- Saved person allergy changes and accepted/restored recipe versions invalidate
  the prior cached Tonight recommendation; known person removal invalidates it
  as well. Remote changes on another device cannot be known offline: a cached
  pick is a last-saved suggestion, not a guarantee of allergy safety.

## Frontend contract

```ts
const mutationId = crypto.randomUUID(); // Expo Crypto or injected UUID generator
const id = await service.addListItem({ name: 'Milk', amount: '2 l', mutationId });
const rows = await service.api.list();
const pending = await service.pending();
const manualAdds = pending.filter(entry => entry.kind === 'add');
const unsubscribe = service.subscribeList(() => { /* reload list + pending */ });
```

The UI may also call `service.api.addListItem`, which now goes through the same
offline-aware route. With no offline runtime it is an ordinary online RPC.
With a runtime it returns the real server id if already acknowledged, otherwise
the provisional mutation UUID. Render the provisional row with pending status;
its aisle is temporarily Other and amount is the submitted display amount, not a
merged server total. An existing server item with the same name and a pending
addition may temporarily coexist; C8 merges the authoritative canonical row at
sync. Pending manual additions are intentionally not tickable until acknowledged.
Blocked additions remain in `pending()` until the UI displays/dismisses them;
`discardBlockedListAdd(id)` only discards a blocked intent, not a successful
server item. This is not a general undo, delete or clear-checked endpoint.

`subscribeList` fires for household Realtime notifications and local queue
updates/replay acknowledgements. Dispose its callback on unmount; refresh the
list and pending state together, and show a clear error for rejected/conflicting
writes. Reconnect/foreground integration must pass the online state and
subscription to `createDataService`. Clear account data/sign out through the
service before removing its provider; call `clearLocalData()` after a confirmed
completed account deletion even if Auth revoked the token first.

## Verification and limitations

- Node 24 local data suite (including real SQLite) and standalone strict
  TypeScript check for `app/src/data/*.ts` are the targeted checks; see PR for
  exact result. New backend-readiness regressions cover selected household
  restoration, sign-out/switch, refresh identity, bootstrap races, C5 forwarding,
  manual add reconstruction/replay/lost reply/actor isolation/notifications and
  PT429 retry, blocked-add dismissal, and Tonight cache invalidation.
- Extended `local-stack.test.mjs` asserts C5 replay and real C8 offline addition
  replay via Auth/PostgREST; this environment lacks a running Supabase stack,
  so these assertions require the repository's existing database CI or a local
  disposable stack. No hosted/provider/device verification is claimed.
- Native Expo dependencies, UI wiring, camera/Apple sign-in, RevenueCat,
  real-device offline/realtime tests and product acceptance remain separately
  owned. No new backend endpoint for dish deletion, clear-checked or scaled
  recipe add has been invented. Grocery catalogue, alias canonicalisation,
  category selection and quantity UX remain their own feature; C8 server
  categorisation and merger remain authoritative here.
