# Butterthumb backend launch-readiness checklist

> **Integration readiness addendum:** backend integration PR #8
> (`feature/backend-integration-readiness`, base `integration/backend-consolidation` at
> `6db606ff494ac42082f87a472865a466dc4efdd3`) hardens the app data boundary, adds stable Edge
> error codes, deletion/sign-out reliability and real local-stack journeys 1–7, and adds the
> complete screen-to-backend matrix and hosted operator setup guide. See
> [app/src/data/FRONTEND_BACKEND_CONTRACT_MATRIX.md](app/src/data/FRONTEND_BACKEND_CONTRACT_MATRIX.md),
> [app/src/data/BACKEND_INTEGRATION_READINESS.md](app/src/data/BACKEND_INTEGRATION_READINESS.md)
> and [supabase/OPERATOR_SETUP_GUIDE.md](supabase/OPERATOR_SETUP_GUIDE.md). The checklist below
> remains the consolidated backend (PR #4) record; the hosted/device gates in sections 4–5 are
> still open and AI still ships disabled until operator configuration.

Consolidated backend on `angeloalfano10-dotcom/Duolingo-but-for-food-` branch
`integration/backend-consolidation` (PR #4, draft; not merged). Exact imported source commits,
conflict resolutions and operator notes are in [BACKEND_INTEGRATION.md](BACKEND_INTEGRATION.md).
This checklist is the single launch-readiness record for Angelo's review. Approval gates and
human tests are not bypassed by any check below.

## 1. Automated verification

Source evidence (in `thtsben2/butterthumb`, verified before import):
- Shared/import/evaluation tests and Edge Deno checks pass on the individual branch heads.
- Backend QA probes passed clean migrations from scratch, all pgTAP suites, Auth/PostgREST/Storage
  HTTP checks, real Edge Runtime smoke tests, the Stage 2 import → cook → propose →
  accept-version-2 loop, C8 concurrency, C6 allergy-safety HTTP, C10 allowance/cap races, C11
  privacy integration and the `app/src/data` local-stack flow.

Destination PR #4 evidence (GitHub Actions on the integration branch):
- `checks` (`shared`, `app`, `edge`): shared contracts/importer/evaluation tests, `app`
  `npm run typecheck`, Deno type-check/bundle of all Edge Functions and Deno handler tests.
- `living recipes` (`c4`): C4 living-recipe handler/evaluation tests.
- `look`: C7 handler tests and 100-photo evaluation harness.
- `entitlements` (`handlers`, `database`): C10 handler tests and a disposable Supabase stack with
  all migrations, pgTAP (including the 102-assertion `entitlements.test.sql`), C10 HTTP races,
  ledger survival and stored provider bounds.
- `database`: disposable Supabase stack with migrations from scratch, all pgTAP suites, Auth/
  PostgREST/Storage HTTP checks, C4 proposal, Stage 2 loop, C7 Look, C11 privacy, C8 shopping-list
  concurrency, C6 Tonight allergy checks, `import-recipe` Edge Runtime smoke, and the real
  `app/src/data/tests/local-stack.test.mjs` flow.
- `c9-offline`: `node --test app/src/data/tests/*.test.mjs` and strict TypeScript check of
  `app/src/data/*.ts`.
- `c11-privacy`: C11 Auth/Storage/deletion/privacy checks.
- `perf-audit`: `node-benchmarks` and `sql-benchmarks` (the SQL benchmark runs the synthetic
  1k-user/5k-dish/20k-cook/50k-AI-request/20k-photo seed with `EXPLAIN ANALYZE`, rolled back).
- `food-safety-audit`: generated allergen-dictionary sync check, food-safety Node probes
  (C4/C5/C7/C12), shared dictionary and living-recipe tests, and the food-safety pgTAP probes
  against a disposable stack (`supabase/tests/database/food_safety_audit.test.sql` and
  `safety_step_guards.test.sql`).
- Earlier consolidated code/migration head `2bc15c7` (`integration/backend-consolidation`,
  including PR #5 head `02fdfd6` and migrations `180000`–`182000`) passed all **28** GitHub Actions
  check jobs on 2026-12-26 — `checks` (`shared`, `app`, `edge`), `living recipes` (`c4`), `look`,
  `entitlements` (`handlers` + disposable-stack `database`), `database` (clean migrations, all pgTAP
  suites incl. `qa_remediation.test.sql` and `query_scale.test.sql`, HTTP/Edge, local-stack),
  `c9-offline`, `c11-privacy`, `perf-audit` (`node-benchmarks`, `sql-benchmarks`, PR #5 scale
  benchmarks) and `food-safety-audit` (generator sync, food-safety probes, pgTAP). The branch now
  also integrates PR #6 (`perf/production-readiness`, final `06bc6a6`, code `7ccf2c5`, migrations
  `183000`–`185000`) and PR #7 (`perf/mobile-and-transport`, final `43ff560`, code `be3dca2`).
  Combined verification runs on the integration push/PR commit through the same workflows, now
  including the local-stack `production-hardening.mjs` concurrency/cap/load checks and the
  mobile-baseline comparison benchmark plus the production-readiness Node/SQL benchmarks; check
  results are recorded in PR #4 checks. No secrets are present in the repository.
- **Production-readiness PR #6 evidence:** code head `7ccf2c5` passed all 14 reported checks
  (including duplicate push/PR entitlements runs) and final report head `06bc6a6` passed 12/12.
  Measured in run `52083771802`: Auth cache 500→1 round trips (30.844→0.839 ms); Look 25 retries
  25→1 reservations/provider/recipe loads (17.505→5.036 ms); proposals 20→1 (8.862→2.626 ms); SQL
  idempotency 20→1 rows (17.580→3.406 ms); retention 5×5,000 batches 68.745 ms with 20k old ticks/
  5k invites/2k uploads/5k buckets/2k idempotency rows deleted (tick logical bytes 2,090,397→
  10,397); 50,021-row cap aggregation 15.831→1.13870 ms per check with `matches_legacy=true` and
  8.039 ms average reserve+finish/0 open holds; structured logging overhead within noise.
  Local-stack stress in job `161046374518` passed 24-way concurrent claims/replays (1 winner/23
  pending), failed-completion retry, exact 12/64 daily and 3/20 monthly cap races and 8×12 load at
  462.81 pairs/s (207.43 ms, reserve median/p95 7.41/18.16 ms, finish 6.35/16.49 ms).
- **Mobile and transport PR #7 evidence:** code head `be3dca2` passed 12/12 checks (70/70
  app/data tests with 2 local-stack skips) and final report head `43ff560` passed 10/10 triggered
  checks. Measured `perf-audit` comparisons (Node v24 in-process, not device measurements):
  Tonight 219.565→19.162 ms and allergen matching 90.444→3.898 ms with identical output hash
  `9b6761e9`; photo upload bytes 1,397,986→1,048,477 (−25%) and server processing 12.011→8.862 ms;
  photo import payload 2,796,045→1,048,647 bytes (−62.5%, import call 1,398,059→170 bytes); signed
  URL requests 3→1; Supabase read path RPC calls 7→2 (33.305→16.700 ms); household bootstrap
  30.895→15.586 ms; Realtime channels 5→1 and notifications 1,250→10; offline list remote calls
  5→1 and SQLite reads/writes 10/5→6/1; cold start 33.408→17.983 ms; photo cache eviction
  120→30 files and 983,040→245,760 bytes with 3/3 protected photos kept. Sparse journal writes
  measured 40.482→56.497 ms on that run (prior run 21.076→12.025 ms), recorded as CI runner
  variance for the unchanged WAL implementation.

Independent remediation probes in the destination repository (included in the workflows):
- `supabase/tests/database/qa_remediation.test.sql` (23 assertions): C6/C4 compound allergen aliases
  (orzo, soy sauce, vegetable stock, Worcestershire, hummus, pesto, satay, albumen, whey, casein,
  malt vinegar, tamari/vinegar controls), C6 `tonight_pick` exclusions for every hidden-allergen
  dish, and the C8 indistinguishable `List item unavailable.` oracle check for unknown vs foreign
  shopping items.
- `supabase/functions/tests/qa_remediation.test.mjs`: C4 serving-suggestion hidden allergens
  (parmesan, halloumi, orzo, bulgur, pesto, hummus, satay), C4+C5 74°C safety-note timer protection,
  C4 no invented timer on safety-note steps, C5 two-duration primary timer, C5 `Tip:`/`Note:`
  safety guidance preservation, and C7 `safetyNote` forwarding/downgrade.
- Food-safety remediation branch probes now in-tree: `packages/ai/tests/import-safety.test.ts`,
  `supabase/functions/tests/allergen-dictionary.test.mjs`,
  `supabase/tests/food-safety/food-safety.test.mjs`,
  `supabase/tests/database/food_safety_audit.test.sql` and `safety_step_guards.test.sql`.
- Existing suites cover C5 metadata stripping and source-URL validation (`http.mjs`, C5 tests,
  local-stack), C9/C11 local SQLite/photo wipe (`runtime.test.mjs`, `account-data.test.mjs`,
  `integration.test.mjs`), C10 every-attempt allowance/caps/ledger/provider bounds
  (`entitlements.test.sql`, `entitlements.mjs`), and performance remediation
  (`performance_remediation.test.sql`, C5/C11 handler tests).

Remediation verification against the original audits:
- Food-safety audit H1 (C6 compound allergens), H2 (C5 two-duration timer), M1 (Tip/Note), M2
  (imported 74°C safety note + C4 protection), M3 (C7 safetyNote forwarding/downgrade), M4
  (cross-contamination guidance + label reminder), M5 (alternative compound/derived allergen names)
  and L1 (C4 invented timer) are fixed and independently probed, with one shared allergen dictionary
  kept in sync with generated SQL.
- Security audit C5 metadata stripping, C5 source URL validation, C6 seafood/shellfish expansion,
  C10 every-attempt allowance, C8 error oracle and C9/C11 local account wipe are fixed and covered
  by the probes/tests above.
- Performance remediation linear HTML parser, base64 helpers, import/public-RPC/AI-burst rate
  limits, indexes, indexed C11 photo lookup/export and RevenueCat alias concurrency/timeout
  protection are merged and benchmarked by `perf-audit`. C5 import idempotency (`mutationId`,
  `find_recipe_import`/`create_recipe_import`), provider timeouts/retries and finish-metering
  retries are merged with pgTAP, Deno and real-stack HTTP checks.

## 2. Unresolved technical defects

1. **Remaining performance/reliability limits (after PR #5/#6/#7):**
   - AI caps use O(1) transactional counters, but the single `ai_spend_state` row still serializes
     all priced AI reservations and finishes globally; counters are derived from the ledger and
     can be rebuilt with `butterthumb_private.recompute_ai_spend_state(now())`. No scheduled drift
     check is configured.
   - Retention cleanup is a service-role RPC with no scheduler; operators must run it separately.
     `ai_requests` and the anonymized `ai_spend_ledger` remain intentionally unpruned, and cleanup
     candidate selection is snapshot/`ctid`-based (not stress-tested against concurrent profile
     writes).
   - Idempotent Look/proposal claims use a 4-minute lease: interrupted provider calls leave the
     claim and hold counted until expiry; late completion after reclaim fails atomically (`42501`)
     without refunding the old hold; failed completion stores no replayable response. Import keeps
     its separate C5 idempotency path; other writes keep existing C5/C8 mechanisms.
   - Auth cache is per-isolate (30 s/128 entries), so non-privacy endpoints can accept a revoked
     token until TTL/database check; privacy endpoints bypass it. Structured logs go to console/
     log drain only (no metrics/alerts sink configured). Root `package-lock.json` is validated via
     `npm install` jobs, not a dedicated `npm ci`; no `deno.lock` or dependency-audit automation.
   - Search UI pagination still drains cursor pages sequentially; `import-recipe` downloads stored
     photos internally (trades client bandwidth for hosted Storage read/egress that must be
     measured); photo-cache manifest writes occur on each persist/read-touch and storage limits
     (`maxFiles` default 200, `maxBytes` default 64 MiB) need device-budget tuning; SQLite WAL
     write variance and real two-phone Realtime reconnect need device profiling.
   - Hosted Edge limits, max-size photo paths, real provider latency/cost, RevenueCat sandbox and
     external retention remain unverified until hosted/device runs; photo/cache benchmark figures
     are in-process Node/CI measurements, not Hermes/device or hosted-network results.
2. **Audit branches:** `chatgpt/security-audit` (`6a503b6`) still retains pre-fix `CONFIRMED`
   assertions; the destination's independent probes above verify the fixed behaviour.
   `chatgpt/food-safety-audit` findings are now covered by the imported food-safety remediation
   branch and its in-tree probes.
3. **Hosted-only risks:** `storage.objects` index creation is best-effort in the performance
   migration (hosted migration ownership may skip it); real provider latency/usage, hosted Edge
   limits, RevenueCat alias timeouts and external retention remain unverified until hosted
   configuration and device/sandbox checks below. C12's physical cook-through is still a human gate
   even though the content and README findings are fixed.
4. **PR #5 scale optimisation (`perf/query-and-sync-scale` head `02fdfd6`) is included in the
   consolidated branch:** migrations `20261226180000_recipe_query_scale.sql`,
   `20261226181000_shopping_set_operations.sql` and
   `20261226182000_tonight_and_shopping_scale_compatibility.sql` are part of the migration set
   (through `182000`); they precompute Tonight facts, paginate recipe summaries, add set-based
   shopping refresh, section the offline journal and preserve C6 `missing`/allergen reminder and
   C8 `tickedByName`/rate limits. No duplicate migration work is needed.
5. **PR #6 production readiness (`06bc6a6`, code `7ccf2c5`) is included:** migrations `183000` AI
   request idempotency, `184000` retention cleanup and `185000` transactional spend counters are
   part of the migration set (through `185000`, after `182000`). Look/proposal clients may send
   optional `mutationId`/`Idempotency-Key`; privacy endpoints bypass the Auth cache; structured
   logs and `x-request-id` are enabled; dependencies are pinned with root lockfile. `185000` uses
   explicit `BEGIN`/`COMMIT` and a temporary ledger lock, so deploy in a low-traffic window after
   applying earlier migrations.
6. **PR #7 mobile and transport (`43ff560`, code `be3dca2`) is included:** bounded query/signed-URL
   caches with query/transport epochs and `dispose()` cleanup, durable per-household LRU photo cache
   eviction with pending-mutation/upload protection, compact binary photo upload and stored-photo
   import validation, cached Tonight/allergen internals, and no schema/dependency/frontend-screen
   changes. It is merged conflict-free with PR #6 at merge commit `7acf087`; its report is
   `supabase/benchmarks/MOBILE_TRANSPORT_REPORT.md`.

## 3. Frontend wiring

To add in `app/package.json` (Angelo/frontend owns the manifest): `@supabase/supabase-js`,
`@react-native-async-storage/async-storage`, `expo-image-picker` or `expo-camera`,
`expo-image-manipulator`, `expo-file-system` (legacy), `expo-sqlite`, `expo-apple-authentication`,
`expo-crypto` or UUID fallback, a reconnect source (`expo-network` or
`@react-native-community/netinfo`), `react-native-purchases` and speech recognition.

Wire `createDataService` per `app/src/data/README.md` and `app/src/data/INTEGRATION_AUDIT.md`:
- One bearer Supabase client (PKCE, persisted session, `detectSessionInUrl: false`), DataService
  provider/context, auth deep-link listener, guest-to-Apple/email in-place upgrade flows,
  `dispose`/`flush`/`clearLocalData`/`signOut`, and AppState/network reconnect lifecycle. Keep
  `createDataService` disposal/lifecycle on sign-out, account switch and account deletion so
  query/signed-URL/photo caches and the shared Realtime channel clear.
- PR #7's data layer now provides cached/single-flight reads, query/transport epoch invalidation,
  signed-URL caching, parallel household bootstrap, one shared shopping-list Realtime channel and
  bounded on-disk `PhotoCache` eviction (defaults 200 files / 64 MiB; wire `maxFiles`/`maxBytes`
  to device storage). Pending offline cooks, receipts/history, protected URIs and active uploads
  are retained during eviction; `prune()`/`clear()`/`clearActor()` and the `expoPhotoFiles`
  adapter list/stat hooks are documented in `app/src/data/README.md`.
- Photo uploads use the compact binary `photo-upload` body through the data layer; `importDish`
  uploads once to `photo-upload` and sends `{ householdId, photoKey, mediaType }` to
  `import-recipe` (legacy `photoBase64` still works). Keep photo conversion/orientation and
  resizing on-device before Look/upload; do not bypass the sanitized upload boundary or send
  foreign-household keys (server rejects them before provider/storage work).
- Look/proposal idempotency is optional: pass a stable `mutationId` generated once per logical
  request and reuse it across retries (binary Look carries it as `Idempotency-Key`; JSON body
  `mutationId` is also accepted for Look/proposal). Handlers replay completed responses and return
  429 `PT429` + `retry-after` for in-flight duplicates; treat 429 as retryable.
- Screens still using local mock/sample state: Onboarding, Tonight, Table (remove via
  `data.removePerson`), Dish/history, attempts comparison, AddDish/import, Cook, Look,
  AfterDinner, Cookbook, Shopping (Realtime, optimistic ticks, conflicts; use `tickedByName` when
  present, fall back to a generic line), Settings (export/delete/retry, deletion wording that
  shared households survive, invite UI), Paywall (RevenueCat purchase/restore +
  `data.plan()`/`linkHouseholdSubscription`), and photo conversion/orientation before `photo-upload`.
  C6 `missing` is now populated from the household shopping list when available; render it without
  implying allergen safety. PR #6/#7 did not edit screens or `app/package.json`; only the earlier
  four type-only screen edits remain for Angelo's review.
- Remote UX states: offline cold start, empty/error/loading, `no_pick`, `unclear` retake,
  `unsafe_url`/`photo_unreadable`, 429 allowance/rate-limit `Retry-After`, 503 AI disabled/misconfigured.
- Integration made four type-only edits to Angelo's screens for the merged typecheck
  (`CookScreen`, `LookScreen` status-state narrowing; `DishScreen`, `TonightScreen` allergen-label
  indexing). Runtime behaviour is unchanged; please review during frontend approval.

## 4. Hosted configuration

- **Supabase deployment:** apply all migrations in `supabase/migrations/` in lexical order through
  `20261226185000_ai_spend_counters.sql` (PR #6 adds `183000` AI request idempotency, `184000`
  retention cleanup and `185000` spend counters; `185000` needs its explicit `BEGIN`/`COMMIT` and
  briefly locks `ai_spend_ledger`, so apply in a low-traffic window), then deploy Edge Functions
  `import-recipe`, `propose`, `look`, `photo-upload`, `account-export`, `account-delete` and
  `revenuecat-webhook` (webhook only with `--no-verify-jwt`). Verify `ai_spend_cap_usage()` matches
  ledger/cost totals; `recompute_ai_spend_state(now())` is the drift-recovery helper.
- **Function secrets (never commit):** `OPENAI_API_KEY`, `BUTTERTHUMB_LOOK_MODEL`,
  `IMPORT_VISION_MODEL`, `REVENUECAT_WEBHOOK_AUTHORIZATION`, `REVENUECAT_SECRET_API_KEY`,
  `REVENUECAT_PLUS_ENTITLEMENT`, `REVENUECAT_HOUSEHOLD_ENTITLEMENT`; set
  `REVENUECAT_ACCEPT_SANDBOX=true` only in an isolated sandbox deployment. Supabase supplies
  `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
- **Auth:** enable Anonymous Sign-Ins and Manual Linking for the guest-to-Apple/email upgrade flow;
  configure Apple/email providers, redirect/deep-link URLs and hosted rate limits.
- **AI operator setup (service role only):** run `set_ai_enabled(true)`, `set_ai_model_rate` for the
  configured Look and import models, `set_ai_spend_caps` launch day/month USD caps and minimum hold,
  `set_ai_request_bounds` with worst-case input/output token ceilings including image input and
  model output plus provider attempt count, choose `set_plan_limit` values, and verify
  `household_plan`, `ai_request_limits`, `ai_cost_summary` and `ai_spend_cap_usage`. AI ships
  disabled and unset rates/bounds fail closed (`PT503`). Schedule
  `run_retention_cleanup(...)` separately after setting retention windows; it does not prune
  `ai_requests` or `ai_spend_ledger`.
- **Privacy/auth cache:** privacy account endpoints (`photo-upload`, `account-export`,
  `account-delete`) bypass the Edge Auth cache so deletion revocation is immediate; other
  endpoints use a bounded 30 s/128-entry per-isolate cache and still enforce membership/RLS.
- **RevenueCat/App Store:** configure entitlement IDs, App Store products/prices, webhook URL and
  exact Authorization header, and use the Supabase user UUID as App User ID; verify sandbox
  purchase, renewal, cancellation, expiry, restore and one-household Household linking.
- **Privacy/ops decisions:** define retention for the anonymized `ai_spend_ledger` (survives account
  deletion by design), PostHog/Sentry/RevenueCat deletion/retention handling, reprocessing any
  pre-existing unstripped photos, and hosted Storage bucket/index permissions. Verify hosted Edge
  CPU/memory/timeouts and max-size photo upload paths under real traffic.
- **CI/tooling:** workflows pin Supabase CLI `3.8.0`; no live provider or store verification is
  claimed by CI.

## 5. Human acceptance requirements

These cannot be proven by automated CI and must not be bypassed:
- **C4 / Stage 2:** 10-person feedback study (at least 7 of 10 give unprompted feedback and at least
  6 prefer version 3) and a real import → cook → feedback → version-2 loop.
- **C7:** 100 independently labelled photos, >=85% agreement, zero food-safety wording, provider/
  model configured and copy reviewed on a real phone.
- **C12:** Ben's physical cook-through of all 20 starter dishes, recording corrections and
  temperature checks; cross-contamination guidance and README allergen notes are now in place.
- **C8/C9/C10/C11 device and hosted acceptance:** real iPhone flight-mode/termination/reconnect,
  two-phone Realtime shopping list, hosted Auth/Apple/email/anonymous flows, hosted Storage/export/
  deletion with >100 photos, RevenueCat sandbox purchase/restore/cancel/expire, real provider calls
  for Look/import, live public URL import, and post-deletion external-store retention decisions.
  Also profile on-device SQLite WAL writes, bounded photo-cache eviction against the configured
  storage budget, stable `mutationId` retries through interrupted Look/proposal calls, and hosted
  Storage latency/egress for server-side stored-photo import downloads.
- **Angelo:** cross-team review and approval of the consolidated backend PR, frontend wiring plan
  and the four type-only screen edits; draft PR remains unmerged until sign-off.
