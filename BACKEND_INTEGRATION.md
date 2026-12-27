# Backend integration record

This branch (`integration/backend-consolidation`) in
`angeloalfano10-dotcom/Duolingo-but-for-food-` consolidates the backend work from
`thtsben2/butterthumb` while preserving Angelo's frontend, assets, configuration and ongoing
work. No secrets or credentials were copied between repositories.

## Exact source commits imported

Fetched from `https://github.com/thtsben2/butterthumb.git` (`source` remote), plus the destination
PR #6 and PR #7 branches authored directly in this repository. Every imported branch tip is an
ancestor of this branch; its original commits are preserved.

| Component | Source branch | Imported commit | Notes |
| --- | --- | --- | --- |
| Baseline | `main` | `f2a82c8` | Includes C1, C2 and C3 merges |
| C1 | `chatgpt/c1` | `f999573` | Shared types, validation, fixture data (in `main`) |
| C2 | `chatgpt/c2` | `675121c` | Households, invites, private Storage isolation (in `main`) |
| C3 | `chatgpt/c3` | `a21dcb4` | Immutable versions, proposals, cooks (in `main`) |
| C4 | `chatgpt/c4` | `d3c8af5` | Living recipes, 50-case evaluation, safety timers |
| C5 | `chatgpt/c5` | `39c9c84` | Importer, Edge Function, metadata stripping, source URL validation, usage accounting, provider output/attempt bounds and timeouts, failed-import finish, idempotent retries and finish metering retries |
| C6 | `chatgpt/c6` | `8b593c5` | Allergy-first Tonight engine, seafood/shellfish aliases, shopping-list-derived `missing` ingredients and test UUID fixes |
| C7 | `chatgpt/c7` | `ed3a120` | Guarded Look handler, vision adapter, 100-photo harness |
| C8 | `chatgpt/c8` | `eef5617` | Household shopping list backend, Realtime, indistinguishable item-oracle refusal and shared ticker display name |
| C9 | `chatgpt/c9` | `a9de43b` | SQLite offline journal/replay, clearing, photo upload |
| C10 | `chatgpt/c10` | `746c961` | Entitlements, plan limits, bounded spending holds, anonymized AI spend ledger, provider-bound enforcement, fail-closed AI metering, RevenueCat webhook |
| C11 | `chatgpt/c11` | `4517ee1` | Account export/deletion, sanitized photo upload, privacy hardening |
| C12 | `chatgpt/c12` | `e44348e` | 20 original starter dishes |
| Backend QA | `chatgpt/backend-qa` | `86c52e9` | Shared Supabase database/Edge CI, QA pgTAP/HTTP checks, launch-readiness and food-safety records |
| Data integration | `chatgpt/data-integration` | `810a806` | Complete `app/src/data/` adapter, offline runtime, person removal RPC, guest linking, C8 ticker/C6 missing wiring, resilience/cache tests and integration wiring docs |
| Performance remediation | `chatgpt/perf-remediation` | `cf51340` | PR #24: linear HTML parsing, rate limiting (import, AI bursts and all client RPCs), query/index migration, indexed Storage/privacy lookups, base64 helpers, RevenueCat alias concurrency/timeout protection, dictionary-synced allergen migration, C5 import-request compatibility and `supabase/performance` benchmarks |
| Food-safety remediation | `chatgpt/food-safety-remediation` | `585c241` | PR #25: shared allergen dictionary and generated SQL migration, primary-timer parser and safety notes, Look safety context and thermometer downgrade, database safety-step guards, C12 cross-contamination/README fixes and food-safety audit probes |
| Production readiness | `perf/production-readiness` | `06bc6a6` (code `7ccf2c5`) | PR #6: Look/proposal request idempotency, bounded retention cleanup RPC, structured observability and `x-request-id`, bounded Auth verification cache with privacy bypass, exact dependency pins and root lockfile, transactional AI spend counters, stress/benchmark harness. Report: `PRODUCTION_READINESS_REPORT.md`; migrations `183000`–`185000` |
| Mobile and transport | `perf/mobile-and-transport` | `43ff560` (code `be3dca2`) | PR #7: bounded query/signed-URL/single-flight caches and disposal, SQLite journal/WAL improvements, bounded on-disk photo cache eviction, compact binary photo uploads and stored-photo imports, cached Tonight/allergen engine. Report: `supabase/benchmarks/MOBILE_TRANSPORT_REPORT.md`; no schema or frontend-screen changes |

### Destination main merged during integration

- `origin/main` at `a8a9736` (`feat: revamp Butterthumb + integrate Ben PR #4 backend & safety
  fixes`, Angelo) was merged into this branch after the backend import. It is preserved in full:
  `PRODUCT_RETHINK.md`, `README.md`, `BRAND.md`, the revamped app screens/core/UI, and its backend
  safety fixes. No force-push and no direct commit to `main`.

### Scale optimisation PR #5 included during integration

- PR #5 (`perf/query-and-sync-scale`, final head `02fdfd6`, code head `1133e4d`) is merged into
  this branch. It adds migrations `20261226180000_recipe_query_scale.sql` (precomputed Tonight
  lexemes/ingredient completeness and cursor-paginated recipe summaries with cook stats),
  `20261226181000_shopping_set_operations.sql` (set-based recipe list refresh and list item/version
  reads), and `20261226182000_tonight_and_shopping_scale_compatibility.sql` (restores C6 `missing`
  ingredients, allergen label reminder and rate limit, C8 `add_recipe_to_list` rate limit and
  `tickedByName` on the scaled snapshot RPC). It also adds SQLite journal sectioning, compact
  binary Look requests, bounded export signing concurrency/streaming, and scale benchmarks in
  `perf-audit`. The scale compatibility migration preserves the consolidated C6/C8 behavior while
  avoiding duplicate migration work.

### Production-readiness PR #6 included during integration

- PR #6 (`perf/production-readiness`, final head `06bc6a6`, code head `7ccf2c5`) is included on
  this branch (fast-forwarded from `a3919fd` to `06bc6a6`). It adds migrations
  `20261226183000_ai_request_idempotency.sql` (service-role idempotent Look/proposal claim/replay
  RPCs), `20261226184000_retention_cleanup.sql` (bounded, operator-triggered cleanup) and
  `20261226185000_ai_spend_counters.sql` (trigger-maintained transactional AI spend counters;
  explicit `BEGIN`/`COMMIT` required by the Supabase CLI because it takes `LOCK TABLE`).
- It adds structured JSON request logging and request-id echo, a bounded 30 s/128-entry per-isolate
  Auth verification cache with `{ bypassCache: true }` on `photo-upload`, `account-export` and
  `account-delete`, exact pins (`typescript` 5.9.3, `@types/node` 22.10.0,
  `npm:@supabase/supabase-js@2.121.0`) and root `package-lock.json`, and optional `mutationId`
  forwarding through shared types, app data calls and Edge Look/proposal handlers.
- It adds the Node/SQL `production-readiness` benchmarks and local-stack
  `production-hardening.mjs` stress/load checks to the existing `perf-audit` and `entitlements`
  workflows. `PRODUCTION_READINESS_REPORT.md` records the measurements and remaining limitations.

### Mobile and transport PR #7 included during integration

- PR #7 (`perf/mobile-and-transport`, final head `43ff560`, code head `be3dca2`) is merged into
  this branch at merge commit `7acf087` with no conflicts. It adds:
  - bounded query/single-flight/signed-URL caches with query/transport epochs, shared Realtime
    shopping-list channel, cache disposal on sign-out/account switch/account deletion, and
    parallel household/auth/SQLite bootstrap;
  - durable per-household LRU photo-cache eviction (defaults 200 files / 64 MiB) with protection
    for pending offline mutations, receipts/history and in-flight uploads;
  - compact binary photo-upload bodies (`photo-upload` binary/JSON dual support), binary Look
    decoding shared with photos, and stored-photo imports: `import-recipe` validates a supplied
    household-scoped `photoKey` before provider setup/storage download, then downloads and
    re-strips the sanitized object; legacy `photoBase64` remains supported;
  - bounded cached Tonight/allergen engine internals with the same output hash/order, plus
    `MOBILE_TRANSPORT_REPORT.md` and regression tests for caches, eviction, binary transport,
    stored-photo authorization and local-engine determinism.
- Combined PR #6/PR #7 compatibility is preserved: `invokeFunction` keeps its optional fourth
  `headers` argument; privacy handlers keep `{ bypassCache: true }`; Look/proposal `mutationId`
  forwarding coexists with query/transport epochs and `dispose()` cache cleanup; `import-recipe`
  keeps the early household key/membership/replay validation plus PR #6's `observe`, structured
  logs, CORS headers and pinned Supabase client; `perf-audit` keeps both PR #7's baseline mobile
  benchmark step and PR #6's production-readiness steps. PR #7 adds no migration, dependency or
  frontend-screen changes.

### Inspected branches not merged

| Branch | Commit | Why not merged |
| --- | --- | --- |
| `chatgpt/security-audit` | `6a503b6` | Isolated audit probes; still contains pre-fix assertions for some findings, which are covered by the destination QA and source probes. |
| `chatgpt/perf-audit` | `7f882dd` | Isolated benchmarks/report; confirmed findings are remediated by `chatgpt/perf-remediation` PR #24, with remaining follow-ups tracked below. |
| `chatgpt/food-safety-audit` | `a10f00d` | Original audit report/probes; all confirmed findings are fixed on `chatgpt/food-safety-remediation` PR #25 and imported through its remediation branch and probes. |
| Probe branches (`chatgpt/backend-qa-*`, `chatgpt/c5-qa-probe`) | various | Disposable verification probes; integrated results are covered by QA #13, the final source heads and CI. The C5 idempotency HTTP check from `chatgpt/backend-qa-c5-idempotency-probe` (`9eda37d`) is incorporated directly in `supabase/tests/integration/edge-import-recipe.mjs`. |

Source `swarm/s1-s14` (`efffc7e`) is not backend; Angelo's destination frontend is preserved.

## Integration decisions and conflict resolutions

- Imported the backend stack as merges of source branch tips rather than file copies, so the
  original Git history is preserved and no commits are duplicated.
- Merged destination `origin/main` (`a8a9736`) into this branch to resolve the backend integration
  PR conflicts while keeping Angelo's revamp. Conflicts in `parser.ts`, `living-recipe.mjs`,
  `look-handler.mjs`, `shopping_list.sql`, `safety_timers.sql`, `allergen_aliases.sql` and their
  tests were resolved in favour of main's newer safety fixes, combined with the integration
  branch's tests; `README.md` was taken from main with a backend integration link added.
  `app/src/data/` keeps the newer data-integration head while all other app files are main's revamp.
- `supabase/functions/_shared/jpeg.mjs`: kept C11's `jpegDimensions` export while merging C5's
  metadata-stripping branch.
- `supabase/functions/_shared/backend.mjs`: combined C10's `PT402`/`PT503`/`42501`/`PT429` and
  metering mapping with C11's duplicate Storage/upload conflict mapping.
- `supabase/functions/_shared/look-handler.mjs`: combined main's `safetyNote` forwarding with
  C10's stored output-token/attempt bounds and retry-usage accounting.
- `supabase/functions/import-recipe/`: combined C5's provider bounds/usage accounting with
  perf-remediation's rate limiting and large-text cap, and finishes the reservation as `failed`
  when stored request limits are unavailable.
- `supabase/README.md`, `BACKEND_STATUS.md`, `README.md`: consolidated docs across C4–C12, QA and
  performance work without dropping feature sections.
- `app/tsconfig.json` carries `"allowImportingTsExtensions": true` for the backend-owned
  `.ts`-specifier imports in `app/src/data/`; app package manifests, assets and UI are otherwise
  Angelo's.
- Integration-only CI changes: app typecheck, full Edge Function Deno checks, `local-stack.test.mjs`
  in `database.yml`, Supabase CLI `3.8.0` action pin, integration branch triggers and the
  `c9-offline` typecheck step.
- Added C6 seafood/shellfish HTTP alias regressions in `supabase/tests/integration/tonight.mjs`
  requested by QA.
- Fixed the `plan(11)`/10-assertion mismatch in `supabase/tests/database/people_removal.test.sql`
  (also fixed in source `cc52974`); the test now uses `plan(10)`.
- Source `86fdb8d` fixed the ordering in `local-stack.test.mjs` itself (Tonight assertions run
  before the second import), superseding the integration-branch workaround.
- Final remediation imports: merged `source/chatgpt/c8` `eef5617`, `source/chatgpt/c6` `8b593c5`,
  `source/chatgpt/data-integration` `810a806`, `source/chatgpt/perf-remediation` `cf51340`,
  `source/chatgpt/food-safety-remediation` `585c241` and `source/chatgpt/c5` `39c9c84` (each with
  its original commits preserved). The food-safety branch is authoritative for the shared allergen
  dictionary, parser, living-recipe edits, Look safety handling and C12 content; the performance
  branch is authoritative for the linear HTML parser, base64 helpers, indexes, Storage lookups,
  rate limits, AI bursts and RevenueCat concurrency/timeout protection; C5 adds optional
  `mutationId` idempotency, provider timeouts/retries and finish metering retry. `look-handler.mjs`
  combines C10's stored output-token/attempt bounds and retry-usage accounting with the food-safety
  `safetyNote` forwarding, thermometer/taste `ready` → `unclear` downgrade and shared base64
  helpers.
- Generated allergen migration checks: kept `20261226164000_allergen_dictionary.sql` generated
  blocks aligned with the authoritative `_shared/allergen-dictionary.mjs` singular terms
  (`couscous` with `cous_cous` compound token, `fromage frais`, `octopus`, `hummus`/`houmous`/
  `humus`) rather than the older perf-branch stemmer output that truncated words ending in `-us`
  or `-is`; the generator `--check` runs in `food-safety-audit`.
- Merged latest `chatgpt/c6` (`8b593c5`) and `chatgpt/c8` (`eef5617`) after the c8/c6 parity
  updates: C8 keeps one `List item unavailable.` refusal for outsiders/unknown items and adds
  `tickedByName`; C6 computes `missing` ingredients from the household shopping list. Merged
  `chatgpt/data-integration` (`c2068e7`/`810a806`) wiring the C8 ticker name and updated
  integration guide, and updated the shared types/validation tests for `tickedByName` and
  `missing`.
- Merged `chatgpt/food-safety-remediation` (`fd6bdd6`/`bb33f78`) after the other backend heads:
  kept C10's provider bounds/retry-usage accounting in `_shared/look-handler.mjs` together with
  the thermometer/tasting `unclear` downgrade and bounded `safetyNote`; adopted the shared
  `allergen-dictionary.mjs` for C4 living recipes (replacing C4's local allergen lists) and the
  parser's secondary-duration/safety-note logic; included the generated C6 dictionary migration,
  database safety-step guards, C12 cross-contamination/README fixes and the food-safety audit
  probes. Updated the `food-safety-audit` workflow to run on `integration/**` and `main`.
- Final migration ordering is `163000` performance indexes/rate limits → `164000` shared allergen
  dictionary → `165000` safety-step guards → `166000` C6 Tonight missing-ingredients RPC
  (supersedes the earlier `tonight_pick` definition while preserving the rate limit and allergen
  reminder) → `170000` person-removal RPC → `172000` RPC rate-limit coverage and RevenueCat
  concurrency/AI burst limits → `174000` C5 import idempotency (`find_recipe_import`,
  `create_recipe_import`, private `import_requests`) → `180000` recipe query scale → `181000`
  shopping set operations → `182000` Tonight/shopping scale compatibility (PR #5) → `183000`
  AI request idempotency → `184000` retention cleanup → `185000` transactional AI spend counters
  (PR #6). Deploy all migrations before Edge/app calls that depend on them.
- Latest performance remediation (`d7105fb` / `83598eb` / `cf51340`) adds bounded-concurrency/90 s-budget
  RevenueCat alias fetches, AI burst limits in the provider Edge handlers,
  `20261226172000_rpc_rate_limits.sql` covering every client-facing RPC (including `tonight_pick`
  volatility and account-deletion bucket cleanup), migration compatibility fixes including C5
  import-request column disambiguation, and updates the performance tests/docs. Conflicts with the
  food-safety Look handler were resolved preserving both the thermometer/tasting downgrade and C10
  retry/bound behavior.
- Integration fix found by the destination HTTP Tonight checks: `20261226166000_tonight_missing_ingredients.sql`
  declared `tonight_pick` as `STABLE` while it calls the rate limiter's `INSERT`; PostgREST ran it
  in a read-only transaction and returned `25006 cannot execute INSERT in a read-only transaction`.
  The final migration now leaves `tonight_pick` volatile (matching `163000_performance_indexes.sql`).
- The parser timer fix from `chatgpt/food-safety-remediation` selects the primary cooking duration
  and leaves ambiguous primary durations undefined (rest/stir/turn durations cannot replace the
  main timer); this superseded the integration-branch longest-duration workaround.
- Merged the destination integration branch's QA fixes (`f41de5b`, `f5ace16`: allergen alias
  migration double-regexp fix and halloumi addition, expanded `qa_remediation` probes and
  `quantity => 1000, unit => 'ml'`). Both sides had moved the performance benchmark directory;
  resolved to the final source path `supabase/performance/sql-benchmark.sql` and removed the
  duplicate `supabase/benchmarks/` and `supabase/tests/performance/` paths.
- Independent QA remediation coverage: `supabase/tests/database/qa_remediation.test.sql` (compound
  allergen aliases and Tonight exclusions, C8 oracle), `supabase/functions/tests/qa_remediation.test.mjs`
  (C4/C5/C7 food-safety remediation probes), plus in-tree food-safety probes (`packages/ai/tests/import-safety.test.ts`,
  `supabase/functions/tests/allergen-dictionary.test.mjs`, `supabase/tests/food-safety/food-safety.test.mjs`,
  `supabase/tests/database/food_safety_audit.test.sql` and `safety_step_guards.test.sql`).
- Fixed post-merge app type errors in `CookScreen`, `LookScreen`, `DishScreen` and
  `TonightScreen` without changing runtime behaviour.
- Fixed a destination integration regression: `tonight_pick` was declared `STABLE` while its
  rate-limit call inserts into `rate_limit_buckets`, so PostgREST RPC calls failed with
  `25006 cannot execute INSERT in a read-only transaction`. The latest C6/remediation migration
  definitions now use the default `VOLATILE` volatility; the C10/C5 provider-bound and
  thermometer-downgrade combination remains intact.

## How to incorporate subsequent source fixes (no duplicate commits)

Work in a clone of this destination repository with the source repository as a remote:

```sh
git remote add source https://github.com/thtsben2/butterthumb.git
git fetch source origin
git switch integration/backend-consolidation
git merge --no-ff source/chatgpt/<branch-name>
git merge --no-ff origin/main
# resolve conflicts: keep Angelo's frontend/docs from main, backend-owned paths within contract
git commit
git push origin integration/backend-consolidation
```

- Merge the source branch tip (same commit SHAs) rather than copying files or cherry-picking; Git
  brings only new commits and preserves history without duplicates.
- Keep stack order where branches depend on one another: C4 → C7 → C10 → C11; C5, C6, C8, C12,
  `chatgpt/backend-qa`, `chatgpt/data-integration`, `chatgpt/perf-remediation` and
  `chatgpt/food-safety-remediation` merge after their prerequisite branches, with the migration
  order recorded above preserved.
- Merge `origin/main` whenever Angelo pushes; keep his frontend, assets, config and docs and resolve
  backend conflicts toward the latest reviewed safety fixes.
- If a fix is made directly on the integration branch, keep it as its own commit and record it
  here; do not rewrite already-pushed integration commits (no force-push).
- Update the SHA table above with new source heads, push to the same branch, and the existing PR
  updates automatically with fresh checks. Keep the PR draft until QA sign-off and human gates.
  `perf/production-readiness` (`06bc6a6`) and `perf/mobile-and-transport` (`43ff560`) are already
  merged into this branch as intact histories; preserve both when merging later branches.
- No force-pushes, no direct merge into `main`, and no frontend edits without Angelo's review.

## Verification status

Source evidence confirmed in `thtsben2/butterthumb` before the final merges:
- **Food-safety remediation PR #25** (`chatgpt/food-safety-remediation`, final `585c241`; verified
  code head `fd6bdd6` / `bb33f78`): all 12 PR checks passed. The food-safety audit job
  [160728131009](https://github.com/thtsben2/butterthumb/actions/runs/51984430779/job/160728131009)
  passed the Node probes, allergen-dictionary generator sync, dictionary/C4 tests, clean
  migrations and all 13 pgTAP files (484 assertions); the PR `database`, `shared`, `c4`, `handlers`
  and `edge` checks also passed.
- **Performance remediation PR #24** (`chatgpt/perf-remediation`, final `cf51340`): builds on the
  verified remediation `b05845e` (all 14 PR checks passed) with AI burst limits, RevenueCat
  concurrency/timeout protection, full client-RPC rate coverage, migration ordering, compatibility
  fixes and the final dictionary-synced migration. Benchmark evidence in `supabase/performance/README.md` (Node job
  `160709181504`, SQL account-photo/export job `160714191969`, final index probes job `160715796580`)
  records the linear HTML parser, faster photo/base64 processing, indexed account export/deletion
  and rate limits.
- **C5 import idempotency** (`chatgpt/c5`, final `39c9c84`): adds optional `mutationId` replay,
  provider timeout/retry bounds and finish-metering retries; source pgTAP (`import_idempotency.test.sql`,
  18 assertions) and Deno `idempotency.test.ts`/`metering.test.ts` cover it, and destination
  `edge-import-recipe.mjs` exercises the real-stack retry path. The final source commit resolves
  `create_recipe_import` column/parameter name conflicts (`client_mutation_id`/`recipe_draft`) so
  migration `174000` applies cleanly.
- **Data integration PR #23** (`chatgpt/data-integration`, `c2068e7` / `810a806`): all 3 PR checks
  passed. The real local-stack probe run
  [51984565347](https://github.com/thtsben2/butterthumb/actions/runs/51984565347/job/160728560208)
  passed clean migrations, all pgTAP suites (including `shopping_list_security.test.sql` 19
  assertions and `tonight_missing.test.sql` 8 assertions), HTTP/Edge checks, the `import-recipe`
  Edge Runtime smoke test and `local-stack.test.mjs` 2/2, including a real tick returning
  `tickedByName` and C6 `missing` (`onion`, `salt`).
- **Scale optimisation PR #5** (`perf/query-and-sync-scale`, final `02fdfd6` / verified code
  `1133e4d`): all 12 triggered checks passed on `1133e4d`, including database pgTAP/local-stack,
  `tests`, `app`, `shared`, `c4`, `edge`, `handlers`, `node-benchmarks` and `sql-benchmarks`;
  local verification reported 156 pgTAP assertions, 115 shared/AI tests and 179 data/Edge/evaluator
  tests. Its migrations `180000`–`182000` and compatibility restoration of C6 `missing`, the
  allergen reminder/rate limit, C8 rate limit and `tickedByName` are included in the consolidated
  branch.
- **Production readiness PR #6** (`perf/production-readiness`, final `06bc6a6`, verified code
  `7ccf2c5`): code head passed all 14 reported source checks (including both push/PR entitlements
  runs) and final doc head passed 12/12. Its measured `perf-audit` run `52083771802` (Node job
  `161046375073`, SQL job `161046374752`) reported: Auth cache 500→1 round trips (30.844→0.839 ms);
  Look 25 retries 25→1 reservations/provider/recipe loads (17.505→5.036 ms); proposals 20 retries
  20→1 (8.862→2.626 ms); SQL idempotency 20→1 rows (17.580→3.406 ms); retention 5×5,000 batches
  68.745 ms deleting 20k old ticks/5k invites/2k uploads/5k buckets/2k idempotency rows with ticks
  2,090,397→10,397 bytes preserved; 50,021-row ledger cap aggregation 15.831→1.13870 ms per check
  (`matches_legacy=true`) and 8.039 ms average reserve+finish with 0 open holds; structured logging
  overhead within noise. Local-stack stress in entitlements job `161046374518` passed 24-way
  concurrent claims/replays (1/23), failed-completion retry, exact 12/64 daily and 3/20 monthly cap
  races and an 8×12 load run at 462.81 reserve+finish pairs/s (207.43 ms, reserve median/p95
  7.41/18.16 ms, finish 6.35/16.49 ms).
- **Mobile and transport PR #7** (`perf/mobile-and-transport`, final `43ff560`, verified code
  `be3dca2`): code head passed 12/12 checks (70/70 app/data tests with 2 local-stack skips) and
  final report head passed 10/10 triggered checks. Measured `perf-audit` comparisons on `be3dca2`
  (Node v24, in-process, not device measurements) reported: Tonight 219.565→19.162 ms and allergen
  matching 90.444→3.898 ms with identical output hash `9b6761e9`; photo upload request bytes
  1,397,986→1,048,477 (−25%) and server processing 12.011→8.862 ms; photo import total payload
  2,796,045→1,048,647 bytes (−62.5%, import call 1,398,059→170 bytes); signed URL requests 3→1;
  Supabase read path RPC calls 7→2 (33.305→16.700 ms); household bootstrap 30.895→15.586 ms;
  Realtime channels 5→1 and notifications 1,250→10; offline list remote calls 5→1 and SQLite
  reads/writes 10/5→6/1; cold start 33.408→17.983 ms; photo cache eviction 120→30 files and
  983,040→245,760 bytes with 3/3 protected files kept. Sparse journal writes measured 40.482→56.497
  ms on that runner (prior run 21.076→12.025 ms), recorded as CI variance for the unchanged WAL
  implementation.
- Shared/import/evaluation tests and Edge Deno checks pass on the individual branch heads; the
  earlier backend QA probes passed clean migrations, all pgTAP suites, HTTP checks, real Edge
  Runtime smoke tests, the Stage 2 import → cook → propose → accept-version-2 loop, C8 concurrency,
  C6 allergy-safety HTTP, C10 allowance/cap races, C11 privacy integration and the `app/src/data`
  local-stack flow on the combined source probe.

Destination PR #4 runs the combined workflows on GitHub Actions: `checks` (shared/app/edge), `living
recipes`, `look`, `entitlements`, `database` (including local-stack integration), `c9-offline`,
`c11-privacy`, `perf-audit` (Node and SQL benchmarks) and `food-safety-audit` (Node probes,
generator sync and pgTAP). The earlier consolidated head `2bc15c7` (including PR #5 head `02fdfd6`
and migrations `180000`–`182000`) passed all **28** GitHub Actions check jobs: `checks` (`shared`,
`app`, `edge`), `living recipes` (`c4`), `look`, `entitlements` (`handlers` + disposable-stack
`database`), `database` (clean migrations, all pgTAP suites including `qa_remediation.test.sql` and
`query_scale.test.sql`, HTTP/Edge checks and local-stack), `c9-offline`, `c11-privacy`, `perf-audit`
(`node-benchmarks`, `sql-benchmarks`, plus PR #5 `journal-scale`, `export-scale`, `wire-scale` and
`query-scale` at 50/500/2500 dishes) and `food-safety-audit` (generator sync, food-safety Node
probes and pgTAP). The branch now also includes PR #6 (`06bc6a6`, migrations `183000`–`185000`) and
PR #7 (`43ff560`); the combined verification for this integration head runs through the same PR #4
workflows, adding the local-stack `production-hardening.mjs` concurrency/cap/load checks and the
mobile-baseline comparison benchmark to the existing `entitlements` and `perf-audit` jobs. Results
are tracked in [BACKEND_STATUS.md](BACKEND_STATUS.md) and the PR #4 checks. No secrets are present
in the repo.

### Security and safety findings

Resolved across destination `main` `a8a9736` and the final remediation branches:
- **Shared allergen dictionary (food-safety H1/M5/L2, C4+C6):** one authoritative dictionary in
  `supabase/functions/_shared/allergen-dictionary.mjs`, generated into migration `164000`, is used
  by C4 serving-suggestion checks and C6 Tonight. It covers compound, derived and alternative
  names (orzo, soy sauce, stock/bouillon, pesto, hummus, satay, Worcestershire sauce, whey/casein,
  albumen, marzipan, malt, halloumi, sausages, dried fruit, etc.) and both paths remind the cook to
  check labels and avoid cross-contamination without claiming keyword matching guarantees safety.
- **C5 parser (H2/M1/M2):** `extractStepTimer` selects the primary cooking duration, leaves
  ambiguous primary durations undefined, preserves `Tip:`/`Note:` guidance in `safetyNote`/`why`,
  and derives `safetyNote` from temperature and food-safety cues.
- **C4 and database safety timers (L1/M2):** safety-sensitive steps (a `safetyNote` or a
  temperature/food-safety cue) cannot be shortened below their stored timer, and a safety-sensitive
  step without a stored timer asks for the cue/temperature instead of accepting an invented
  one-minute timer. Migration `165000_safety_step_guards.sql` enforces the same rule on proposal
  creation and acceptance.
- **C7 Look (M3):** sends a bounded `safetyNote` to the provider and handler context, states that
  a photo cannot establish safe internal cooking temperature, and downgrades `ready` to `unclear`
  when the step or safety note requires a thermometer, temperature check or tasting; server copy
  never claims food is safe.
- **C12 content (M4/L2):** every raw meat, fish, prawn and egg starter dish has cross-contamination
  guidance (wash hands, boards and knives; keep raw food away from cooked/ready-to-eat food; do not
  reuse raw marinade/utensils), and `content/README.md` documents allergens, hidden compounds,
  label checks and cross-contamination guidance.
- **C8/C6 contract gaps:** C8 `tick_shopping_item` returns one indistinguishable `List item
  unavailable.` error for outsiders and unknown/foreign items and shares `tickedByName`; C6
  `missing` ingredients come from the household shopping list via migration `166000` (which
  supersedes the earlier `tonight_pick` while preserving its rate limit and allergen reminder).
- **C5 import resilience and idempotency (PR #3 / `39c9c84`):** optional client `mutationId` with
  `find_recipe_import`/`create_recipe_import` returns the original `{ dishId, draft }` on retry
  without refetching or duplicating dishes; provider calls use a bounded timeout and transient
  retry within stored attempt bounds; finish-metering failures retry without discarding a
  successful draft. The HTTP idempotency check from QA probe `9eda37d` runs in
  `supabase/tests/integration/edge-import-recipe.mjs`.
- **Performance and privacy remediation (PR #24):** linear-time bounded HTML parsing, shared
  base64 helpers, 500,000-character imported-text cap, missing account-deletion/export/FK indexes,
  indexed Storage prefix and `photo_uploads` lookups, a Postgres fixed-window rate limiter
  (`PT429` + `Retry-After`) for every client-facing RPC plus import/photo/export/delete Edge
  limits, AI burst limits before provider work, and bounded-concurrency RevenueCat alias fetches
  with a 90 s budget. The security-audit C8 item oracle finding and earlier C5/Tip/Note/allergen
  fixes from `main` are preserved.
- **Production-readiness and mobile-transport hardening (PR #6 + PR #7):** idempotent Look/
  proposal claims are scoped by actor, feature, mutation id and household, service-role-only, and
  store only bounded server-authored responses; concurrent duplicates get 429 `PT429` with
  `retry-after: 1`, failed/stale claims can retry, and privacy account endpoints bypass the Auth
  cache so deletion revocation stays 401 immediately while other authenticated endpoints still
  enforce database membership/RLS. Retention cleanup is service-role-only, bounded and deletes
  only metadata categories that cannot affect caps, food-safety, privacy deletion or lifetime
  allowances. Stored-photo imports validate the household UUID object key before provider setup,
  storage download or mutation replay; binary photo uploads preserve metadata stripping,
  dimension checks, digests, rate limits, privacy and idempotent upload keys. On-device photo
  cache eviction protects pending offline mutations, receipts/history, protected URIs and active
  upload leases, and all query/signed-URL/photo caches are cleared or epoch-invalidated on
  sign-out, account switch, account deletion and disposal. Structured request logs contain only
  safe operational fields (no bodies, emails, tokens, photos or user/household identifiers).

Remaining follow-up (non-blocking for this consolidation):
1. **Remaining performance/reliability limits after PR #5/#6/#7:**
   - AI spending caps are now O(1) counter checks, but the single `ai_spend_state` row still
     serializes all priced reservations and finishes globally; `ai_spend_state` is derived (run
     `butterthumb_private.recompute_ai_spend_state(now())` if drift is suspected), and retention
     cleanup remains an operator-triggered RPC with no scheduler configured. `ai_requests` and
     `ai_spend_ledger` (and their legal retention/partitioning) remain deliberately unbounded;
     cleanup uses snapshot-selected `ctid` candidates and is not stress-tested concurrently with
     profile writes.
   - Idempotency claims use a 4-minute lease: an interrupted provider call leaves the claim and
     its hold counted until expiry; a late completion after reclaim fails atomically with `42501`
     and does not refund the old hold; failed completion stores no replayable response. The new
     idempotent RPCs are wired for Look/proposals; import-recipe retains its C5 `import_requests`
     idempotency, and other writes retain their existing C5/C8 mechanisms.
   - The Auth cache is per-isolate (30 s/128-entry), so non-privacy endpoints can accept a revoked
     token until TTL/DB check; privacy endpoints bypass it. Structured logs go only to console/
     log drains with no sink, metrics or alerts configured.
   - Root `package-lock.json` was validated through `npm install` jobs, not a dedicated `npm ci`
     job; no `deno.lock` exists for Edge Functions, and dependency-audit automation is not
     configured. Exact pins are `typescript` 5.9.3, `@types/node` 22.10.0 and
     `npm:@supabase/supabase-js@2.121.0` for import-recipe.
   - Search UI pagination still drains cursor pages sequentially; server-side photo import now
     downloads the sanitized object inside `import-recipe` (client bandwidth traded for hosted
     Storage egress/latency that needs measurement); photo-cache manifest writes occur on every
     persist/read-touch and `maxFiles`/`maxBytes` (defaults 200/64 MiB) must be tuned to device
     storage; SQLite WAL throughput and Realtime reconnect/coalescing still need device profiling.
   - `perf/mobile-and-transport` benchmark figures are in-process Node/CI measurements, not Hermes/
     device or hosted-network measurements; hosted Edge limits, provider latency/cost, RevenueCat
     sandbox and real iPhone checks remain human/operator gates. C6 lexeme precomputation, C8
     set-based refresh, C11 export signing concurrency/streaming and C9 journal sectioning came from
     PR #5.
2. **Audit branches remain isolated:** `chatgpt/security-audit` `6a503b6` and
   `chatgpt/food-safety-audit` `a10f00d` are audit histories, not feature branches; their findings
   are covered by the merged remediation branches and destination probes (`qa_remediation.test.sql`,
   `qa_remediation.test.mjs`, `food_safety_audit.test.sql`, `food-safety.test.mjs`).
3. **Product decisions before hosted launch:** sponsored-household access after sponsor deletion,
   RevenueCat subscriber deletion/cancel prompt, PostHog/Sentry retention, legal retention period
   for the anonymized AI spend ledger (it survives account deletion by design), and reprocessing
   pre-existing photos. Ben's C12 physical cook-through remains a human gate.
4. **Frontend and hosted gates:** C2 person-removal RPC, cookbook/Tonight/dish/list offline
   caches, C8 ticker display name, C6 `missing`, PR #6 idempotent Look/proposal clients and PR #7
   cache/photo transport are integrated on the backend/data side; first-ever launch, screen wiring
   and the app package wiring remain Angelo/frontend gates, and hosted/device verification remains
   below.

### Configuration and operator requirements

- **Supabase deployment:** apply all migrations from `supabase/migrations/` to the hosted project
  in lexical order through `20261226185000_ai_spend_counters.sql` (PR #6 adds `183000` AI request
  idempotency, `184000` retention cleanup and `185000` spend counters; `185000` uses explicit
  `BEGIN`/`COMMIT` because Supabase CLI 3.8 adds none and it takes an initial `LOCK TABLE` on
  `ai_spend_ledger`—apply in a low-traffic window). Apply migrations before deploying updated Edge
  Functions (`import-recipe`, `propose`, `look`, `photo-upload`, `account-export`, `account-delete`,
  `revenuecat-webhook`, webhook only with `--no-verify-jwt`) and before an app build forwarding
  Look/proposal `mutationId` headers. Verify `ai_spend_cap_usage()` matches ledger/cost totals;
  `recompute_ai_spend_state(now())` is the drift-recovery helper. Existing clients without
  mutation ids remain compatible.
- **Function secrets (never commit):** `OPENAI_API_KEY`, `BUTTERTHUMB_LOOK_MODEL`,
  `IMPORT_VISION_MODEL`, `REVENUECAT_WEBHOOK_AUTHORIZATION`, `REVENUECAT_SECRET_API_KEY`,
  `REVENUECAT_PLUS_ENTITLEMENT`, `REVENUECAT_HOUSEHOLD_ENTITLEMENT`, and
  `REVENUECAT_ACCEPT_SANDBOX=true` only in an isolated sandbox deployment. Supabase provides
  `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` to deployed functions.
- **Service-role operator RPCs:** run `set_ai_enabled(true)`, `set_ai_model_rate` for configured
  Look and import models, `set_ai_spend_caps(...)`, `set_ai_request_bounds(...)` with worst-case
  token/attempt ceilings (including image input and model output limits), choose
  `set_plan_limit(...)` values and verify `household_plan` / `ai_cost_summary` / `ai_spend_cap_usage`.
  AI ships disabled and unset rates/bounds fail closed (`PT503`). Schedule
  `run_retention_cleanup(...)` separately after choosing retention windows; it intentionally
  leaves `ai_requests` and `ai_spend_ledger` untouched.
- **RevenueCat/App Store:** configure entitlement IDs, App Store products/prices, webhook URL and
  Authorization header, and use the Supabase user UUID as the App User ID; verify sandbox
  purchase, renewal, cancellation, expiry, restore and one-household Household linking.
- **Hosted Auth:** enable Anonymous Sign-Ins and Manual Linking for guest-to-Apple/email upgrade
  (`supabase/config.toml` enables anonymous sign-ins for local stacks). Privacy endpoints
  (`photo-upload`, `account-export`, `account-delete`) bypass the Edge Auth cache for immediate
  deletion revocation; other endpoints use a 30 s/128-entry per-isolate cache.
- **App wiring (Angelo/frontend):** add `@supabase/supabase-js`,
  `@react-native-async-storage/async-storage`, `expo-image-picker` or `expo-camera`,
  `expo-image-manipulator`, `expo-file-system`, `expo-sqlite`, `expo-apple-authentication`, a
  reconnect source (`expo-network` or `@react-native-community/netinfo`),
  `react-native-purchases` and speech recognition to `app/package.json`; create the bearer client
  and `createDataService` per `app/src/data/README.md`; wire the screens, auth deep links, photo
  conversion/orientation, offline lifecycle and Settings deletion wording per
  `app/src/data/INTEGRATION_AUDIT.md`. Wire `createDataService` disposal/lifecycle on sign-out,
  account switch and account deletion, photo-cache `maxFiles`/`maxBytes` to device storage,
  binary photo upload/stored-photo import through the data layer, and optional stable `mutationId`
  per logical Look/proposal retry (reuse across retries, never regenerate per attempt). These
  remain frontend-owned changes; PR #7 did not edit screens or `app/package.json`, and the earlier
  four type-only screen edits remain pending Angelo's review.
- **QA:** independent QA (butterthumb 4) sign-off on this destination PR and verification of the
  final consolidated head remain a gate; the source probes and destination combined CI checks
  cover the integrated stack.

### Human acceptance gates (not provable by CI)

- **C4 / Stage 2:** the 10-person feedback study (at least 7 of 10 give unprompted feedback and at
  least 6 prefer version 3) and the real import → cook → feedback → version-2 loop.
- **C7:** 100 independently labelled photos, >=85% agreement, zero food-safety wording, and
  provider/model configuration.
- **C12:** Ben's physical cook-through of all 20 starter dishes.
- **C8/C9/C10/C11 hosted and device:** real iPhone flight-mode/termination/reconnect, two-phone
  Realtime, hosted Auth/Apple/email/anonymous flows, hosted Auth/Storage export/deletion, >100
  photo account, RevenueCat sandbox purchase/restore/cancel, real provider calls for Look/import,
  live URL import, and post-deletion external-store retention decisions (PostHog/Sentry/
  RevenueCat). Also verify on-device SQLite WAL write variance, bounded photo-cache eviction
  against the chosen storage budget, stable `mutationId` retries for interrupted Look/proposal
  calls, and hosted Storage latency/egress for server-side stored-photo import downloads.
- **Angelo:** cross-team review/approval and preservation of his frontend workflow.
