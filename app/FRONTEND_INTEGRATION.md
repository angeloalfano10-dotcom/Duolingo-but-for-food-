# Frontend integration — draft handoff

Base: integration/backend-consolidation 6db606ff494ac42082f87a472865a466dc4efdd3.
This branch replaces the production seed-store with a household-scoped DataService-backed
provider while retaining the existing Butterthumb design language and native screen components.
No schema, backend data adapter, production secrets, main, or PR #4 edits.

## Implemented

- Supabase PKCE client with AsyncStorage session persistence, anonymous/email/Apple auth,
  session and household gate, guest account linking, retry state, session-scoped service
  lifecycle, SQLite journal + native network/reconnect hooks, photo cache and JPEG conversion.
- Household-bound loading/error states; independent catalog, people, shopping and recent
  cook reads, lazy dish/version reads, signed photo URLs, real C8 additions/ticks/undo and
  realtime updates, pending state, people CRUD, server Tonight selection and exclusions,
  recipe/version history and restore, cook journal writes, explicit server proposal review
  and acceptance, photo/link/text import, real Look camera/library photo path with explicit
  consent and no synthetic verdicts.
- Retain only local preferences (dishlists, kitchen profile, locally active eaters) in an
  actor/household-scoped AsyncStorage namespace; no fixture data silently migrated or uploaded.
  Guest account sign-out warns of possible loss of access, and sign-out/deletion clear scoped
  UI preferences and native image caches in addition to C9 clearing.
- Shopping display amounts and ticker names use C8 server metadata; quick-add clears only
  on successful/durable add. With backend integration readiness branch, queued manual
  additions are visible and cannot be ticked until acknowledged by the server.
- Exact native package pins checked against Expo 58 bundled versions and committed app lockfile.
  No service_role, AI provider, or RevenueCat secret in app.

## Local checks
- `npm ci --ignore-scripts` in app with existing lockfile completed before dependency change.
- Installed exact SDK-compatible dependencies + Supabase 2.121.0 and committed updated lock.
- `cd app && npm run typecheck` clean.
- `node --test app/src/core/tests/connected-mapping.test.mjs` 4/4 passing.

## Deliberate limitations and release gates

This is a draft, not a device or hosted release certification. No hosted Supabase project
credentials, physical iPhone, camera/device, real Apple/email authentication, provider calls,
Realtime two-device test, physical cooking, RevenueCat sandbox, production deployment, or live
store configuration were used. Configure EXPO_PUBLIC_SUPABASE_URL and
EXPO_PUBLIC_SUPABASE_ANON_KEY, enable anonymous auth/manual guest linking, register
butterthumb://auth redirect and Apple entitlement in the hosted project. iOS device/EAS
build and tests remain mandatory. Blank configuration shows an explicit setup blocker, not a
seed-data fallback.

Backend lacks clear-checked/remove-dish RPCs and scaled recipe-add semantics; those
destructive controls were removed or scaled adds explicitly refused, not simulated. A separate
backend readiness PR adds queued manual C8 writes; base alone keeps those online-only.
Backend-owned dispute/blocked-add recovery, switching among several households/invitations,
fully paginated cookbook ingredient search/detail UX, older-than-two-month cook history,
native speech-to-text, RevenueCat purchase/restore, true device timers/Look return behavior,
and on-device accessibility/performance require additional work or validation. Existing
supporter screen explicitly says billing is unavailable. Auth/guest link, local preference,
offline, food-safety and privacy edge cases still need real multi-account tests. The catalog
allergen filter is local advisory only and requires loaded details; authoritative Tonight checks
on the server. Cached offline Tonight is labeled as stale and cannot check household changes.

No merge into main or PR #4. Independent combined verification with backend readiness branch
required before acceptance.
