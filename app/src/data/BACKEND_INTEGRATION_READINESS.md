# Backend integration readiness — delivery record

Branch: `feature/backend-integration-readiness` (PR #8, draft, base
`integration/backend-consolidation`).
Starting commit: `6db606ff494ac42082f87a472865a466dc4efdd3`.
Prior branch commit (data-boundary hardening and offline C8 replay):
`c9921ccda1294fab7097f1e7a4b622dfe5ece2e2`.
Exact final commit and CI run are recorded on the draft PR; this document describes the
contract, verification and remaining gates rather than duplicating a mutable SHA.

The branch owns `app/src/data`, shared/data contracts, Supabase RPC/Edge integration, offline
persistence/sync, backend integration tests and deployment documentation. Frontend screens, UI
components, navigation and `app/package.json` remain frontend-owned (coordination branch
`feature/frontend-integration`, PR #9). A grocery-autocomplete branch may extend C8; this branch
uses the existing `add_shopping_list_item` RPC/mutation ledger and does not add a competing
manual-add, quantity or duplicate-handling system.

## 1. Delivery summary

- **Contract matrix:** [FRONTEND_BACKEND_CONTRACT_MATRIX.md](./FRONTEND_BACKEND_CONTRACT_MATRIX.md)
  records every screen/interaction, data-service method, shared type, RPC/EF, auth/household
  requirement, offline behaviour, cache invalidation, errors, tests and remaining gap.
- **Operator guide:** [OPERATOR_SETUP_GUIDE.md](../../../supabase/OPERATOR_SETUP_GUIDE.md)
  covers migrations, Edge deployment, Auth/redirect/deep links, Storage, Realtime, AI model
  rates/bounds/caps, RevenueCat/App Store, retention, logging, environments and smoke checks.
- **Changed data-layer code:** auth/session/account lifecycle guards, C5 import mutation IDs,
  offline manual C8 additions, deterministic error normalisation, deletion retry completion and
  offline sign-out fallback.
- **Changed backend code:** machine-readable stable Edge error codes for Look, propose, photo
  upload, account export/delete and RevenueCat webhook handlers; no schema migration or RPC
  signature change was required. Existing migrations run through
  `20261226185000_ai_spend_counters.sql` unchanged and remain the deployment set.
- **Tests:** new/updated Node tests, Edge handler tests, and real disposable-Supabase
  local-stack journeys covering the seven requested user journeys.
- **Not claimed:** hosted configuration, live OpenAI/RevenueCat/App Store checks, physical
  iPhone behaviour or the C4 10-person/C12 cook-through human gates.

## 2. Integration defects discovered and resolved

1. **Stale-account data boundary and offline manual adds (prior commit `c9921cc`):**
   - `createDataService` now restores the previously selected household only while it remains a
     membership; offline cold start uses the actor-scoped journal and never invents a household.
   - A disposed/signed-out/switched service permanently ends; cached reads, queued writes,
     subscriptions, bootstrap and 401 retries are actor-guarded. A refresh that returns a
     different actor rejects the stale operation before retry/return.
   - `importDish` forwards a stable UUID `mutationId` (and uses it for stored-photo/photo-upload
     keys) so C5 retries replay the original dish.
   - Manual shopping-list additions use the existing C8 RPC with a stable UUID, SQLite
     provisional rows, bounded acknowledgements, idempotent replay, stale-snapshot protection and
     blocked-intent dismissal. Amounts/names/categories remain server-authoritative.
   - PostgREST `PT429` stays retryable in the offline outbox; accepted/restored recipe versions and
     saved/removed people invalidate cached Tonight picks.
2. **Edge functions returned prose-only errors to the app.** The shared `handler()` discarded
   `RequestError.code`, so Look/propose/photo/account endpoints only exposed HTTP status plus a
   human sentence; allowance exhaustion, disabled AI, invalid photos, unsafe URLs and retryable
   failures could not be distinguished reliably by screens. `handler()` now emits stable machine
   codes (`limit_reached`, `rate_limited`, `ai_unavailable`, `forbidden`, `conflict`,
   `bad_request`, `not_found`, `photo_unreadable`, `photo_too_large`, `consent_required`,
   `provider_failed`, `server_error`, etc.) alongside a public message; logs still keep the
   upstream code. Look/propose metering, consent and photo validation emit explicit codes, and
   `invokeFunction`/`fromRemoteError`/`photo-upload` normalise both new and legacy bodies.
3. **Account deletion retry after 202 left local data and the service alive.** C11 documents that
   after a `processing` response a retry may receive 401 because Auth was deleted last, and that
   401 means deletion completed. `DataService.deleteAccount()` now tracks the processing state,
   treats that retry 401 as `{status:'deleted'}`, clears actor journals/photos and permanently
   ends the service. First-call 401s still propagate as authentication failures.
4. **Offline sign-out cleared local data and then failed.** `DataService.signOut()` previously
   cleared local state and then failed if Supabase `signOut` could not reach the network, leaving
   a persisted session pointing at wiped data. It now falls back to
   `auth.signOut({local:true})` for unavailable/offline failures and still surfaces other errors.
5. **Stale documentation.** Previous docs said the revamped screens were still local-only and
   that C12 starter recipes had a backend seed path. The revamp is wired by frontend PR #9 (not
   this backend PR), and the repository has C12 content but **no server seeding endpoint** yet.
   This is corrected in the matrix, README and status notes.

No new database migration was needed: existing RPCs, RLS, rate limits, idempotency ledgers,
spending counters and privacy functions already support the frontend contracts. This avoids
creating a speculative migration for missing product features such as dish deletion or clear
checked, which are explicitly documented instead.

## 3. DataService and shared contract status

### DataService surface (all existing names preserved)

- Auth: `signInAnonymously`, `signInWithApple`, `sendEmailLink`, `completeEmailLink`,
  `linkWithApple`, `linkEmail`, `verifyEmailChange`, `completeEmailChange`, `refresh`,
  `signOut({local?})`, `current`, `require`, `onChange`.
- Households: `list`, `create`, `ensure`, `createInvite`, `acceptInvite`, `revokeInvite`.
- Shared `Api`: `importDish`, `getDish`, `searchDishes`, `tonight`, `look`, `saveCook`, `propose`,
  `acceptProposal`, `rejectProposal`, `cooks`, `people`, `savePerson`, `list`, `addDishToList`,
  `tickItem`.
- Extended operations: `dishes`, `versions`, `restoreVersion`, `removePerson`, `addListItem`,
  `discardBlockedListAdd`, `plan`, `linkHouseholdSubscription`, `exportAccount`, `deleteAccount`,
  `uploadPhoto`, `subscribeList`, `pending`, `resolveTick`, `flush`, `dispose`, `clearLocalData`,
  `runtime`.
- Error model: stable `DataError.code` plus upstream `remoteCode`/`status`; new mappings include
  `limit_reached` for HTTP 429/`limit_reached`/`rate_limited`/`PT402`/`PT429`, `ai_disabled` for
  `PT503`/`ai_unavailable`, `invalid_input` with `remoteCode` `unsafe_url`, `photo_unreadable`,
  `photo_too_large` or `bad_request`, and `unavailable` for retryable 5xx/network failures.
- Shared contracts: no breaking type change; optional `mutationId` fields already existed.
  Frontend-local models remain explicitly mapped in `app/src/core/connected-mapping.ts` rather
  than asserted into shared types.

## 4. End-to-end verification

Real disposable-Supabase local-stack tests (`app/src/data/tests/local-stack.test.mjs`) run in the
`database` GitHub Actions workflow with real Auth, PostgREST, Storage and Edge Functions. Provider
responses and RevenueCat snapshots are sandbox/fake inputs where noted; the database writes are
real. Unit tests run under `c9-offline`; Edge handler tests run in `database`/`entitlements`
workflows.

| Journey | Real local-stack evidence | Boundary |
|---|---|---|
| 1. New user | Anonymous guest creates household, saves preferences/person, imports text recipe, lists Cookbook, gets Tonight pick, links email in place and retains household/recipe/person | Supabase Auth is real; email confirmation delivery and Apple native sheet are hosted/device gates |
| 2. Recipe lifecycle | Import (C5 idempotent retry) → getDish/versions → save cook with photo/feedback → propose duplicate replay → accept version 2 preserving version 1 → restore version 3 → history `[1,2,3]` | Text import + local-rules proposal; live provider photo/URL imports are separate gates |
| 3. Shared household | Owner invites confirmed member; both read shared list, member tick returns ticker name; two offline actors race a tick → one wins, one blocked conflict → resolveTick; unrelated outsider cannot read dish or tick item and sees separate list | Real PostgREST locks/RLS; two-device Realtime presentation is device gate |
| 4. Offline recovery | Cached dish/people/Cookbook/Tonight/list; offline queued cook+photo, manual add and tick; data layer disposed/recreated against same SQLite; offline reads show cached+provisional state; reconnect flushes once; server photo URL signed; retry same add mutation returns same server id with no duplicates | Simulated network switch and in-memory SQLite; real Storage/Edge uploads and PostgREST writes |
| 5. AI financial protection | Free living-recipe allowance 3: idempotent proposal replay returns same proposal; three dishes succeed, fourth returns stable `limit_reached` (429); Look while AI unavailable returns `ai_disabled`/`ai_unavailable` (503) without consuming allowance; 10 concurrent priced reserves under 0.05 USD cap yield exactly 5 winners/5 PT402 denials, then finish releases holds | Look provider key absent (preflight/disabled path); provider failure/retry and multi-account cap races are also covered by `entitlements.mjs`, `production-hardening.mjs`, and handler tests |
| 6. Privacy | Member + owner shared household; member uploads photo, caches photo file/journal, exports account (includes household), deletes account; local journal/photos wiped, member cook/photo removed, owner keeps household/person/list/dish/cook and export still works | Real Auth/PostgREST/Storage/Edge; external PostHog/Sentry/RevenueCat deletion remains operator decision |
| 7. Subscription lifecycle | RevenueCat webhook handler writes real entitlement snapshots; active Household grants plan; owner links subscription and member receives plus; second household link conflicts; cancellation remains active, newer expiry returns free; Plus lifecycle + expiry; sponsor account deletion removes sponsored access while shared household survives | RevenueCat snapshot is sandbox/fake HTTP; no App Store purchase/restore or live RevenueCat account |

Existing automated coverage preserved and extended:
- `node --test app/src/data/tests/*.test.mjs` and strict `tsc` of `app/src/data/*.ts` in
  `c9-offline`.
- All pgTAP suites (C4–C12, security, food safety, query scale, entitlements, privacy).
- Local HTTP integration (`http`, `propose`, `loop`, `look`, `privacy`, `shopping-list`,
  `tonight`, `edge-import-recipe`, `entitlements`, `production-hardening`).
- Edge Deno checks/tests and shared/import/evaluation tests in `checks`/`look`/`living recipes`.
- Node/SQL performance benchmarks in `perf-audit`; food-safety generator sync/probes in
  `food-safety-audit`.

The prior branch head `c9921cc` passed all 8 triggered database/check jobs; the final head's
results are recorded in PR #8 checks. No test was weakened or skipped to obtain a pass; the two
local-stack tests still skip cleanly when `SUPABASE_STATUS_ENV` is absent (local unit runs).

## 5. Hosted configuration checklist

Complete details and SQL examples are in
[OPERATOR_SETUP_GUIDE.md](../../../supabase/OPERATOR_SETUP_GUIDE.md). Summary:

- [ ] Staging and production Supabase projects created and linked; backups/PITR confirmed.
- [ ] All migrations through `20261226185000_ai_spend_counters.sql` applied cleanly (185000 in a
      low-traffic window); RLS/publication/bucket checks verified.
- [ ] Edge Functions deployed (`import-recipe`, `propose`, `look`, `photo-upload`,
      `account-export`, `account-delete`, `revenuecat-webhook --no-verify-jwt`).
- [ ] Function secrets set: `OPENAI_API_KEY`, `BUTTERTHUMB_LOOK_MODEL`, `IMPORT_VISION_MODEL`,
      `REVENUECAT_WEBHOOK_AUTHORIZATION`, `REVENUECAT_SECRET_API_KEY`,
      `REVENUECAT_PLUS_ENTITLEMENT`, `REVENUECAT_HOUSEHOLD_ENTITLEMENT`; sandbox flag only in
      staging; no secrets in git or `EXPO_PUBLIC_*`.
- [ ] Hosted Auth: Anonymous Sign-Ins, Manual Linking, Apple and email providers, redirect URL
      `butterthumb://auth`, templates/OTP, rate limits; tested on a physical device.
- [ ] Storage bucket `household-photos` private, direct inserts disabled, sanitized-upload flow
      and signed URLs verified; >100-photo deletion tested.
- [ ] Realtime `supabase_realtime` publication contains `shopping_list_items` with replica
      identity full; two-phone reconnect verified.
- [ ] AI: model rates match the configured provider models; request bounds cover worst-case
      image+output+attempts; daily/monthly caps and minimum hold chosen; plan limits chosen;
      AI enabled only after all of the above; `ai_spend_cap_usage`/`ai_cost_summary` verified;
      drift recovery understood.
- [ ] RevenueCat/App Store: products/prices, entitlements, App User ID = Supabase UUID, webhook
      URL + exact Authorization header, sandbox purchase/renewal/cancel/expire/restore, Household
      linked to one household, deletion/cancellation wording decided.
- [ ] Retention `run_retention_cleanup(...)` scheduled and monitored; log drain/alerts configured;
      external-store privacy/retention decisions documented.

## 6. Real-device acceptance requirements

- Physical iPhone/TestFlight build with Expo prebuild/native modules (not Expo Go):
  - Anonymous, Apple, email magic-link sign-in and guest-to-Apple/email in-place upgrades;
  - `butterthumb://auth` deep-link confirmation, session restore, token refresh, account switch,
    offline sign-out and account deletion;
  - camera/photo library HEIC/PNG→JPEG conversion, orientation baking, EXIF/GPS stripping,
    max-size/photo-error UX;
  - airplane-mode cold start with cached Cookbook/Tonight/recipe/list, cook with photo, manual
    list add/tick, app termination/relaunch, reconnect and idempotent sync;
  - two-phone Realtime shopping-list updates, pending/conflict display and disposal;
  - Cook timers across lock/background, Look `unclear` retake and timer return, real provider
    Look/import behavior and food-safety wording;
  - Settings export/deletion wording that shared households survive; >100 private photos deleted;
  - Paywall purchase/restore once frontend RevenueCat wiring lands; sandbox cancellation/expiry.
- Human/product gates: C4 10-person feedback study (≥7/10 unprompted, ≥6 prefer v3), C7 100
  labelled photos (≥85% agreement, no food-safety certainty), C12 Ben's physical cook-through of
  all 20 starter dishes, and Angelo's cross-team approval.

## 7. Security and privacy verification

- All existing RLS policies, membership checks and security-definer boundaries are unchanged;
  no policy/table grants were weakened. New code adds no direct client table writes.
- Edge auth cache is bounded (30 s/128 entries); privacy endpoints bypass it and tests prove
  immediate revocation visibility. Account switch disposes query/signed-URL caches and the shared
  Realtime channel; stale in-flight responses cannot be returned by an ended service.
- Offline journals remain actor+household scoped, SQLite WAL/secure-delete and sectioned writes
  preserved, photo cache remains bounded with pending/receipts/upload protection; sign-out and
  deletion clear only the departing actor's scopes and photo directory.
- Account deletion remains resumable/idempotent, removes the departing user's private photos and
  authored cooks/proposals while preserving shared household data/ownership transfer; retry 401
  after processing is treated as completion. Export remains service-role mediated with short-lived
  signed photo URLs.
- Photos are sanitized server-side (metadata stripped, JPEG dimensions/bombs checked, household
  key authorization, digest idempotency, private bucket). Food-safety protections, allergen
  dictionary, safety-step guards and C7 safety downgrade are untouched. Financial caps/counters,
  lifetime allowances, anonymized ledger, provider bounds/timeouts and idempotency are untouched.
- Stable Edge error codes do not leak stack details; 500s return a generic message and logs keep
  request ids without bodies/tokens/photos/user identifiers.

## 8. Remaining release blockers (ranked)

1. **Hosted deployment/configuration (Blocker):** no hosted Supabase/Auth/Storage/Realtime/Edge
   setup, secrets or migrations applied yet; app cannot authenticate or serve data in production
   without the operator checklist above.
2. **Apple/email/anonymous hosted flows and deep links (Blocker):** Apple Developer/App Store
   Connect credentials and hosted Auth settings are human-access items; only mocks/local guest
   link are automated.
3. **RevenueCat/App Store purchase integration (Blocker for paid plans):** backend plan/link/
   webhook and tests are ready, but App Store products, RevenueCat project/secrets and frontend
   `react-native-purchases` purchase/restore UI are not configured/wired.
4. **AI provider and financial configuration (Blocker for AI features):** AI ships disabled;
   provider key, model IDs, rates, request bounds and launch caps must be chosen and set in each
   environment; no live Look/import provider call or 100-photo evaluation has run. Core app can
   ship with AI disabled, but release copy/plan must match.
5. **Real-device acceptance (Blocker):** airplane-mode kill/relaunch/reconnect, two-phone
   Realtime, hosted auth/deep links, camera/HEIC sanitization, large photo export/deletion and
   timers/Look behaviour need physical iPhone verification.
6. **Missing backend capabilities hidden by UI (Non-blocker/product):** recipe deletion,
   clear-checked list and scaled recipe add have no RPC; PR #9 removes/refuses them. If required
   for launch, add small migrations/RPCs and wire them rather than simulate.
7. **Frontend integration gaps (Non-blocker/product):** multi-household switcher/invite UI,
   older cook-history months, full recipe pagination UX, native speech-to-text, C12 starter
   seeding, and any remaining RevenueCat UI. C12 content exists only as static data today.
8. **Privacy/ops decisions (Non-blocker but launch policy):** PostHog/Sentry/RevenueCat deletion
   and retention wording, anonymized AI spend-ledger legal retention, pre-existing unsanitized
   photo reprocessing, hosted Edge limits/CPU/egress and log sink/alerts.
9. **Human recipe/feedback gates:** C4 10-person study and C12 Ben cook-through remain mandatory.

## 9. Consolidation instructions

1. Keep PR #8 draft until Angelo/QA approve. Do not merge into `main` or
   `integration/backend-consolidation` without approval.
2. Merge PR #8 into `feature/frontend-integration` on a temporary combined branch first to
   typecheck and test the two PRs together:

   ```sh
   git fetch origin
   git switch -c integration/frontend-backend-combined origin/feature/frontend-integration
   git merge --no-ff origin/feature/backend-integration-readiness
   cd app && npm ci && npm run typecheck
   node --test app/src/data/tests/*.test.mjs
   ```

   Resolve only integration conflicts (expected to be screens vs data layer; do not rewrite
   screens in the backend PR). Run the disposable stack checks for any migration/function changes.
3. Land order after approval: merge PR #8 into `integration/backend-consolidation`, then merge
   `feature/frontend-integration` (PR #9) into `integration/backend-consolidation`, or merge both
   approved PRs together if release management prefers one consolidation branch. Keep the
   grocery-autocomplete branch's C8 work coordinated: it should extend the existing
   `add_shopping_list_item`/contribution contract, not introduce a parallel manual-add path.
4. Re-run the full CI set on the final consolidated commit (`checks`, `c9-offline`, `database`,
   `entitlements`, `c11-privacy`, `look`, `living recipes`, `food-safety-audit`, `perf-audit`),
   then complete the hosted/device checklist. Update `BACKEND_INTEGRATION.md` with the merge
   commits and evidence when the consolidated PR is ready for approval.
