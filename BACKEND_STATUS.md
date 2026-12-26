# Butterthumb backend launch-readiness checklist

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
- Final consolidated head: `2bc15c7` (`integration/backend-consolidation`, including PR #5 head
  `02fdfd6` and migrations `180000`–`182000`) passed all **28** GitHub Actions check jobs on
  2026-12-26 — `checks` (`shared`, `app`, `edge`), `living recipes` (`c4`), `look`, `entitlements`
  (`handlers` + disposable-stack `database`), `database` (clean migrations, all pgTAP suites incl.
  `qa_remediation.test.sql` and `query_scale.test.sql`, HTTP/Edge, local-stack), `c9-offline`,
  `c11-privacy`, `perf-audit` (`node-benchmarks`, `sql-benchmarks`, PR #5 scale benchmarks) and
  `food-safety-audit` (generator sync, food-safety probes, pgTAP). Any later commit is
  documentation-only and does not change runtime code or migrations. No secrets are present in the
  repository.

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

1. **Performance residual findings (mostly medium/low, tracked from `chatgpt/perf-audit`):**
   account export still signs photo URLs in sequential batches of 100 and builds one in-memory
   document; Look/propose lack request idempotency keys; `tonight_pick` still recomputes
   lexemes per call; C8 `add_recipe_to_list` refreshes per ingredient; no retention/cleanup jobs for
   `ai_requests`, tick requests, photo uploads or invites; `search_recipes` has no pagination/
   `pg_trgm` index; max-size photo paths and Edge 2 s/256 MB limits have only been measured in
   Node/local containers, not hosted Edge; C9 whole-journal rewrite; root package/Edge npm
   dependencies are not lockfile-pinned and structured observability is minimal. The high-severity
   scan/index/HTML-CPU/rate-limit/photo-lookup findings, AI burst limits and RevenueCat
   concurrency/timeout protection are present.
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
   above (through `182000`); they precompute Tonight facts, paginate recipe summaries, add
   set-based shopping refresh, section the offline journal and preserve C6 `missing`/allergen
   reminder and C8 `tickedByName`/rate limits. No duplicate migration work is needed.

## 3. Frontend wiring

To add in `app/package.json` (Angelo/frontend owns the manifest): `@supabase/supabase-js`,
`@react-native-async-storage/async-storage`, `expo-image-picker` or `expo-camera`,
`expo-image-manipulator`, `expo-file-system` (legacy), `expo-sqlite`, `expo-apple-authentication`,
`expo-crypto` or UUID fallback, a reconnect source (`expo-network` or
`@react-native-community/netinfo`), `react-native-purchases` and speech recognition.

Wire `createDataService` per `app/src/data/README.md` and `app/src/data/INTEGRATION_AUDIT.md`:
- One bearer Supabase client (PKCE, persisted session, `detectSessionInUrl: false`), DataService
  provider/context, auth deep-link listener, guest-to-Apple/email in-place upgrade flows,
  `dispose`/`flush`/`clearLocalData`/`signOut`, and AppState/network reconnect lifecycle.
- Screens still using local mock/sample state: Onboarding, Tonight, Table (remove via
  `data.removePerson`), Dish/history, attempts comparison, AddDish/import, Cook, Look,
  AfterDinner, Cookbook, Shopping (Realtime, optimistic ticks, conflicts; use `tickedByName` when
  present, fall back to a generic line), Settings (export/delete/retry, deletion wording that
  shared households survive, invite UI), Paywall (RevenueCat purchase/restore +
  `data.plan()`/`linkHouseholdSubscription`), and photo conversion/orientation before `photo-upload`.
  C6 `missing` is now populated from the household shopping list when available; render it without
  implying allergen safety.
- Remote UX states: offline cold start, empty/error/loading, `no_pick`, `unclear` retake,
  `unsafe_url`/`photo_unreadable`, 429 allowance/rate-limit `Retry-After`, 503 AI disabled/misconfigured.
- Integration made four type-only edits to Angelo's screens for the merged typecheck
  (`CookScreen`, `LookScreen` status-state narrowing; `DishScreen`, `TonightScreen` allergen-label
  indexing). Runtime behaviour is unchanged; please review during frontend approval.

## 4. Hosted configuration

- **Supabase deployment:** apply all migrations in `supabase/migrations/` (through
  `20261226182000_tonight_and_shopping_scale_compatibility.sql`, including C10 ledger/bounds,
  perf indexes/rate limits, safety/allergen migrations, C5 import idempotency and PR #5 scale
  migrations), then deploy Edge Functions `import-recipe`, `propose`,
  `look`, `photo-upload`, `account-export`, `account-delete` and `revenuecat-webhook` (webhook only
  with `--no-verify-jwt`).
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
  `household_plan`, `ai_request_limits` and `ai_cost_summary`. AI ships disabled and unset
  rates/bounds fail closed (`PT503`).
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
- **Angelo:** cross-team review and approval of the consolidated backend PR, frontend wiring plan
  and the four type-only screen edits; draft PR remains unmerged until sign-off.
