# Frontend integration — draft handoff

Base: integration/backend-consolidation 6db606ff494ac42082f87a472865a466dc4efdd3.
This branch replaces the production seed-store with a household-scoped DataService-backed
provider while retaining the existing Butterthumb design language and native screen components.
No schema, backend data adapter, production secrets, main, or PR #4 edits.

## Implemented

- Supabase PKCE client with AsyncStorage session persistence, anonymous/email/Apple auth,
  session and household gate, guest account linking, retry state, session-scoped service
  lifecycle, SQLite journal + native network/reconnect hooks, photo cache and JPEG conversion.
- Household switching, creation, invite generation and invite redemption in Settings, through the
  existing `data.households` service. The chosen household is restored per account on launch, a
  stale saved household falls back to the default instead of failing sign-in, and a household
  change rebuilds and disposes the data service (journals/photo cache are scoped per household).
- Household-bound loading/error states; independent catalog, people, shopping and recent
  cook reads, lazy dish/version reads, signed photo URLs, real C8 additions/ticks/undo and
  realtime updates, pending state, people CRUD, server Tonight selection and exclusions,
  recipe/version history and restore, cook journal writes, explicit server proposal review
  and acceptance, photo/link/text import (photo import offers both camera capture and library
  selection, converted to JPEG on device), real Look camera/library photo path with explicit
  consent and no synthetic verdicts.
- Cook mode logs the cook when the last step is finished (queued offline by the C9 runtime) and
  hands the real cook id to After Dinner, so skipping the feedback screen still records the cook
  and feedback no longer risks double-logging. Step, checked ingredients, appliance choices,
  timers and the focused timer are saved per account/household/dish and restored after the app
  is closed or terminated (24-hour expiry, version-checked); finishing or discarding clears it.
- Sign-out works offline (`{ local: true }` when disconnected, with a local fallback) and clears
  the actor's SQLite journals, photo cache, UI preferences and the shared native image cache.
  Account deletion keeps the C11 wording that shared households survive for others, and while
  deletion reports `processing` the screen explains that retrying confirms completion.
- Support screen reads the real server plan (`data.plan()`): current plan, supporter/household
  end dates, per-feature AI allowance usage (`look`, `living_recipe`, `import`) and the AI switch,
  with loading/offline/error states. When public RevenueCat keys are configured it loads the
  current offering, purchases a package, restores purchases, links a Household subscription via
  `linkHouseholdSubscription()` and refreshes the server plan; cancellation, pending payment,
  offline and failure states are distinct. Without keys the existing honest waitlist copy stays.
- Retain only local preferences (dishlists, kitchen profile, locally active eaters, cook session)
  in an actor/household-scoped AsyncStorage namespace; no fixture data silently migrated or
  uploaded. Guest account sign-out warns of possible loss of access, and sign-out/deletion clear
  scoped UI preferences and native image caches in addition to C9 clearing.
- Shopping display amounts and ticker names use C8 server metadata; quick-add clears only
  on successful/durable add. Blocked offline ticks (stale revision or rejected change) appear in
  a calm conflict banner with "Keep server version" and "Try my tick again", resolved through
  `data.resolveTick` and disabled for further toggles until decided. With backend integration
  readiness branch, queued manual additions are visible and cannot be ticked until acknowledged
  by the server.
- Exact native package pins checked against Expo 58 bundled versions and committed app lockfile.
  No service_role, AI provider, or RevenueCat secret in app.

## Added dependencies

- `react-native-purchases` 12.5.1 (RevenueCat; requires Expo SDK 58 / RN 0.88+, iOS SPM preview
  with iOS 16.4+, In-App Purchase capability and App Store products). Existing pins unchanged.

## Configuration (public build-time values only)

- `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`
- Optional RevenueCat: `EXPO_PUBLIC_REVENUECAT_IOS_API_KEY`, `EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY`,
  `EXPO_PUBLIC_REVENUECAT_PLUS_ENTITLEMENT` (default `plus`), `EXPO_PUBLIC_REVENUECAT_HOUSEHOLD_ENTITLEMENT`
  (default `household`). The RevenueCat webhook secrets stay on the backend; never ship a
  service-role, OpenAI or RevenueCat secret key in the app.

## Local checks

- `npm ci --ignore-scripts` in app with existing lockfile completed before dependency change.
- `cd app && npm run typecheck` clean before this pass; CI re-runs it on the branch.
- `node --test src/core/tests/*.test.mjs` covers connected mapping and cook-session restore
  (run in the `checks` app job with Node's TypeScript stripping).

## Deliberate limitations and release gates

This is a draft, not a device or hosted release certification. No hosted Supabase project
credentials, physical iPhone, camera/device, real Apple/email authentication, provider calls,
Realtime two-device test, physical cooking, RevenueCat sandbox, production deployment, or live
store configuration were used. Configure the Supabase env values, enable anonymous auth/manual
guest linking, register butterthumb://auth redirect and Apple entitlement in the hosted project.
iOS device/EAS build (including the RevenueCat native module and In-App Purchase capability)
and tests remain mandatory. Blank configuration shows an explicit setup blocker, not a
seed-data fallback.

Backend lacks clear-checked/remove-dish RPCs and scaled recipe-add semantics; those
destructive controls were removed or scaled adds explicitly refused, not simulated. A separate
backend readiness PR adds queued manual C8 writes; base alone keeps those online-only.
Backend-owned dispute/blocked-add recovery, RevenueCat sandbox verification, fully paginated
cookbook ingredient search/detail UX (server search matches dish names only; ingredient matches
require loaded versions), older-than-two-month cook history, native speech-to-text, true device
timers/Look return behavior, and on-device accessibility/performance require additional work or
validation. Auth/guest link, local preference, offline, food-safety and privacy edge cases still
need real multi-account tests. The catalog allergen filter is local advisory only and requires
loaded details; authoritative Tonight checks on the server. Cached offline Tonight is labeled as
stale and cannot check household changes.

No merge into main or PR #4. Independent combined verification with backend readiness branch
required before acceptance.
