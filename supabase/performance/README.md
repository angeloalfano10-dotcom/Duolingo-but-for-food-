# Production reliability, scalability and performance audit (2026-12-26)

Independent audit of the integrated Butterthumb backend (`chatgpt/backend-qa-integration-probe` at `c85fc8e`, combining the latest C2–C12 backend PRs) plus the owning feature PRs. No feature branch was modified. Reproducible probes live on the isolated `chatgpt/perf-audit` branch (this directory + `.github/workflows/perf-audit.yml`).

## How to reproduce

```
# JS/TS benchmarks (Node 24; build workspace packages first)
npm install && npm run build
node supabase/performance/node-benchmarks.mjs

# SQL benchmark on a disposable local Supabase stack
supabase start -x studio,postgres-meta,vector,logflare
supabase db reset --no-seed
docker exec -i <supabase_db_*> psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
  < supabase/performance/sql-benchmark.sql
```

CI runs [51974318969](https://github.com/thtsben2/butterthumb/actions/runs/51974318969) and [51974993137](https://github.com/thtsben2/butterthumb/actions/runs/51974993137) ran both jobs green:
- `node-benchmarks` (jobs 160696107953 / 160698225431): GitHub Actions Ubuntu 26.04, Node 24.24.0, x64. `npm install` reported "audited 8 packages, found 0 vulnerabilities".
- `sql-benchmarks` (jobs 160696107518 / 160698225829): local Supabase CLI 3.8.0, Postgres 17.12 container, synthetic seed: 1,000 users/households, 5,495 dishes (+495 in household 1 for 500-dish tests), 20,000 cooks, 10,000 shopping items/contributions/tick requests, 50,000 AI requests, 20,000 private photos, 5,000 invites. All queries ran inside one transaction and rolled back.

**Measurement caveat:** Node timings are on a GitHub runner (not Supabase Edge Deno runtime or production hardware); SQL timings are a warm local container with no network latency or production concurrency. They establish algorithmic shape and relative weight, not production SLA. Estimates and extrapolations are marked **(est.)**. Supabase hosted Edge limits used below: 256 MB memory, 2 s CPU time per worker/request, 150 s (Free) / 400 s (Pro) wall clock, 150 s request idle timeout (https://supabase.com/docs/guides/functions/limits, fetched 2026-12-26).

## Findings, ranked by severity

### 1. HIGH — C11 account deletion and export scan every photo object in the bucket; deletion repeats it per batch
**Status: measured.** `butterthumb_private.account_photo_keys` and `export_account_data.photoKeys` filter `storage.objects` with `photo_household(name) = ANY(...)` or joins over `photo_uploads`; there is no index usable for the household-prefix/expression predicate, so each call scans the whole `household-photos` bucket. `account_delete` calls `account_deletion_photos` inside a loop of up to 10 batches, and each call re-runs the scan; `prepare_account_deletion` also scans all objects (`20261226143000_privacy_hardening.sql:6-25,111-118,286-291`; `_shared/privacy.mjs:118-129`).
Measured with 20,000 photo objects: `account_photo_keys` **639.6 ms**, `account_deletion_photos` **983.9 ms**, `export_account_data` **668.6 ms** (dominated by the photo scan). That is ~0.5–1 s per call at only 20k objects; linear extrapolation: 1,000,000 objects ≈ **32–49 s per call** and an account with >100 photos hitting 10 batches could spend minutes in DB/Storage calls (est.), risking the 150 s wall/idle timeout.
**PR:** #12 (C11). **Fix:** query photos through an indexed `photo_uploads(user_id, household_id)` / `(household_id, object_key)` path plus a prefix range on `storage.objects(bucket_id, name)` (`name >= household || '/' AND name < household || '0'`) using the existing `(bucket_id, name)` unique index; index `photo_uploads(user_id)` already exists; never rescan all storage objects per batch — return a stable cursor/page from one query; add an index for any expression predicate if storage schema changes are permitted.

### 2. HIGH — Missing indexes on account-deletion/export predicates and FK cascade columns
**Status: schema-confirmed; measured for the probes shown.**
Missing indexes:
- `public.cooks(cooked_by)` — used by `remove_account_data` delete and export (`privacy_hardening.sql:270`, `privacy.sql:192`).
- `public.household_invites(email)` — export and deletion (`privacy_hardening.sql:167-168,278`). Measured 5,000 invites: **0.51 ms Seq Scan** (67 buffers); millions of rows grow linearly.
- `shopping_list_contributions(created_by)` and `shopping_list_tick_requests(actor_id)` and `shopping_list_items(ticked_by)` — C11 clear/export scans (`privacy_hardening.sql:172-178,364,378`); `tick_requests` PK starts with `household_id`, so `actor_id` alone cannot use it.
- `butterthumb_private.photo_uploads(household_id)` — measured 20,000 rows: **2.46 ms Seq Scan** (541 buffers).
- `butterthumb_private.ai_requests(household_id)` — measured 50,000 rows: **3.74 ms Seq Scan** (962 buffers).
- `butterthumb_private.ai_requests(created_at)` — `ai_cost_summary` range scan has no usable index; measured 50,000 rows: **15.53 ms** full-result scan; linear at 12M rows ≈ 3.7 s (est.).
The SQL benchmark contains the corresponding `EXPLAIN ANALYZE` probes for all of these (first probes are in the same script; the displayed log tail showed the scans above).
**PRs:** #12 (C11), #8 (C8), #3/#5 (C3), #11 (C10). **Fix:** add btree indexes on these columns (`cooks(cooked_by)`, `household_invites(email)`, `shopping_list_contributions(created_by)`, `shopping_list_tick_requests(actor_id)`, `shopping_list_items(ticked_by)`, `photo_uploads(household_id)`, `ai_requests(household_id)`, `ai_requests(created_at)`); FK child indexes also prevent full scans on household/user cascades. Account deletion currently is O(total table size) per deletion (O(N²) over all accounts); indexes make it per-user.

### 3. HIGH — C5 URL importer htmlToText is super-linear on malformed HTML (CPU DoS)
**Status: measured scaling.** `htmlToText` applies `/<[^>]+>/g` and lazy script/style/noscript/comment regexes over up to 2 MB of attacker-supplied HTML (`packages/ai/src/import/web.ts:26-46`). Malformed `<` input triggers clearly super-linear scanning (latest measured run shown; first run was similar):
| input | measured (job 160698225431) |
|---|---|
| 2,000 `<` | 4.42 ms |
| 4,000 `<` | 12.72 ms |
| 8,000 `<` | 44.79 ms (3.52× previous) |
| 16,000 `<` | 144.82 ms (3.23×) |
| 32,000 `<` | 361.26 ms (2.49×) |
| 64,000 `<` | **1,417.90 ms** (3.92×) |

64 KB of `<` already spends ~1.42 s CPU, near Supabase's 2 s CPU limit; the allowed 2 MB page is ~32× larger and quadratically worse (est. minutes of CPU). A tiny attacker-controlled page can repeatedly stall an Edge worker and tie up an authenticated user's request until timeout. `fetchPageText` has a 15 s fetch timeout, but it aborts the fetch, not the synchronous regex CPU that follows.
**PR:** #3 (C5). **Fix:** replace repeated regex passes with a single linear tokenizer/scanner (`indexOf('<')`/`indexOf('>')` loop) or constrain (`<[^<>]*>`), cap HTML/tag count lower (e.g., 512 KB), and add a fuzz/timing regression test; add per-user URL-import rate limiting (finding 5).

### 4. HIGH — Max-size photo import/upload paths can exceed Edge CPU/memory budgets
**Status: measured in Node; Edge limits from Supabase docs; production impact estimated.**
- `cleanImportPhoto` (C5 photo import, base64 → decode → strip → re-encode): latest run 1 MB **104.0 ms** (RSS +52.7 MB); 5 MB **492.6 ms** (RSS +55.3 MB); 10 MB **1,493.4 ms** (RSS +250.4 MB, heap +285.8 MB). The earlier run measured 10 MB at 1,083.3 ms (RSS +136.5 MB, heap +147.7 MB) — runner/GC variance shows how close this is to the 256 MB/2 s platform limits.
- `decode_base64_9MB_jpeg` (plain `Uint8Array.from(atob(...))` pattern used by C5/C11): **901.8 ms** CPU in the latest run (665.5 ms earlier); `JSON.parse` of the same 14 MB body: 9.4 ms; C11 `stripJpegMetadata` alone is ~20–26 ms, `sha256` 6–7 ms.
- Edge limits: 2 s CPU, 256 MB memory, 150 s wall/idle. A 10 MiB cleaned JPEG (allowed by C11's `maxJpegBytes` and C5's 14 MB base64 body) consumes ~0.9–1.5 s of CPU in these pure-JS conversions on CI runners and creates multiple 14 MB strings/typed arrays; with Deno/HTTP overhead and concurrent work this can hit 546 resource limits or memory pressure on slower workers (est.). C5's photo import additionally sends the cleaned photo to the provider and then re-encodes base64.
**PRs:** #3 (C5), #12 (C11). **Fix:** lower server photo cap (e.g., 5 MiB cleaned) and resize client-side (C9's photo cache already runs image-manipulator; enforce for all callers); replace character-loop base64 decoding/encoding with chunked/native helpers; avoid extra copies (`stripJpegMetadata` currently copies chunks into a new array; can return slices or clean in place); add explicit CPU/memory benchmark gates and 413 limits aligned with the 2 s/256 MB platform limits.

### 5. HIGH — No API rate limiting on non-AI endpoints; AI quotas are not burst limits
**Status: confirmed by code/config.** There is no rate limiter in `supabase/functions` or in `supabase/config.toml` (only 7 lines; no function/auth rate config). Unthrottled authenticated operations include:
- C5 `import-recipe` text/photoText/url paths (unmetered, no quota; URL path fetches up to 2 MB/15 s each);
- C11 `photo-upload` (storage write per call), `account-export` (full export + signed URL batches), `account-delete` (global scans per call);
- C6 `tonight_pick` (CPU-heavy; finding 8), C3 `search_recipes`, C2 `create_household`/invites/people, C8 list RPCs, C10 `household_plan`.
- AI paths (`look`, `propose`, `import` photo) use DB allowance quotas, not request-rate limits: a new free account can burst 5 Look requests concurrently (the per-user advisory lock serializes reservations but does not slow the burst), and the security-audit finding that `unclear` outcomes do not consume allowance lets free accounts generate unlimited provider calls.
**PRs:** cross-cutting (#3, #8, #11, #12; shared CI/config #13). **Fix:** add a per-user (and per-IP for public endpoints) token bucket/rate limit at the Edge boundary or Postgres (e.g., 5–20 req/min for imports/exports, 30–60/min for read RPCs), per-household storage quotas/photo counts, concurrency caps for provider calls, and a per-user daily attempt cap separate from successful-check quota; add 429 responses with `Retry-After` and metrics.

### 6. HIGH — C10 RevenueCat webhook can exceed wall-clock/idle limits; partial alias handling
**Status: confirmed by code.** `revenuecat.mjs:38-57` loops sequentially over up to 25 UUID aliases; each `fetch` has `AbortSignal.timeout(12000)` (plus `record_revenuecat_entitlements` RPC), so worst-case is **25 × 12 s = 300 s** of provider waits plus DB calls. Supabase Free wall limit is 150 s (request idle timeout 150 s) and Pro is 400 s; a multi-alias transfer event can hit timeout/504, returning no summary after partially updating earlier aliases (retry re-fetches all aliases, wasting provider calls). No webhook rate limit/concurrency guard either.
**PR:** #11 (C10). **Fix:** bounded-parallel fetches (`Promise.all` with concurrency ≤5) under a total timeout budget (<100 s), batch/persist snapshots, cap aliases lower or process asynchronously with idempotent retry; return partial-progress status; monitor provider latency.

### 7. HIGH — C5 import reliability gaps: duplicate imports, no provider timeout, metering partial failures, duplicate AI cost
**Status: confirmed by code.**
- `import-recipe` has no idempotency/mutation key: a client retry after a lost response creates a duplicate dish/version 1 (`index.ts:229-244`).
- `transcribePhotoWithUsage` calls the vision provider without an `AbortSignal` timeout (`packages/ai/src/import/ocr.ts:69-84`), unlike Look's 15 s timeout; a stalled provider holds an Edge worker/request until platform timeouts (up to 150/400 s), leaving the `ai_requests` reservation unfinished and the client without feedback.
- If the provider succeeds but `finish_ai_request` fails, the endpoint returns an error without saving the draft (`index.ts:195-222`), and a retry reserves a fresh allowance and calls the provider again. Failed transcriptions discard provider usage when the 200 body had usage (`finishImportRequest(...'failed')` without usage), so `ai_cost_summary` under-reports cost (also in Look when JSON parse fails).
**PR:** #3 (C5) + #11 (C10 metering). **Fix:** client-generated import mutation ID stored with the dish/import request (return existing dish on retry); `AbortSignal.timeout(20-25s)` on provider calls; retry `finish_ai_request` and log/propagate cleanly; keep usage on failed outcomes; meter before provider as now.

### 8. MEDIUM-HIGH — C6 `tonight_pick` recomputes full-text lexemes for every dish on every request
**Status: measured.** With 500 dishes (5 ingredients + 5 steps each), one `tonight_pick` call took **63.4 ms** and 5,710 buffer hits (vs `search_recipes` 10.8 ms for all 500, `get_recipe` 1.17 ms). The query calls `food_lexemes(to_tsvector(...))` across dish name + every ingredient name + every step text/why/lookFor/safetyNote for all household dishes, and again per eater love/dislike in `trait_matches` (`20261226133000_tonight.sql:149-197,223-249`). Cost grows linearly with dish count and is paid on every Tonight tap; at 500 dishes and concurrent households this is a substantial DB CPU driver (est. 630 ms for 5,000 dishes/household). RLS-policy checks (`is_household_member`) add per-row function calls.
**PR:** #14 (C6). **Fix:** store the computed lexeme `tsvector`/`text[]` on `recipe_versions` (generated column or assigned on insert) and index with GIN; precompute each eater's love/dislike lexemes once per call; consider caching ranked picks per household/eater/mode with invalidation on recipe/cook changes; avoid repeated `to_tsvector` in `trait_matches`.

### 9. MEDIUM-HIGH — Unbounded database/storage growth with no retention or cleanup jobs
**Status: schema-confirmed; scale numbers are estimates.**
- `butterthumb_private.ai_requests` grows forever (every AI reservation); no retention/rollup. No `created_at` index for `ai_cost_summary`.
- `public.shopping_list_tick_requests` keeps one row per tick mutation forever; PK `(household_id, actor_id, mutation_id)` serves idempotency but grows quickly with offline/online ticks; never pruned.
- `butterthumb_private.photo_uploads` keeps one row per upload (including failed/abandoned uploads that never completed) until account deletion; `storage.objects` keeps every stored photo; no quota/lifecycle, no cleanup of orphaned objects/uploads.
- `public.household_invites` keeps expired/revoked invites; no cleanup.
- `public.recipe_versions` is intentionally append-only and copies full JSON per version (immutable history); `cooks` and JSONB recipe payloads grow with active usage.
- No scheduled retention jobs (`pg_cron`/Edge cron) or archival in the repo.
**Estimate examples (explicit assumptions, not measured on production):** at 100k active users with 10 AI requests/user/month → 12M `ai_requests` rows/year (~3–4 GB with indexes); 10 ticks/user/week → ~52M `shopping_list_tick_requests` rows/year (~10–20 GB); 1 uploaded photo/user/month at 1 MB → ~100 GB/month of Storage plus 100k `photo_uploads`/storage rows/month; recipe versions at 20 dishes/user × 1.5 versions × 2 KB ≈ 60 MB/1k users, 600 MB/10k, 6 GB/100k (plus JSONB TOAST/index overhead). At 100 users these are negligible; at 1k–10k small; at 100k they become dominant cost/backup/query concerns.
**PRs:** #11 (C10), #8 (C8), #12 (C11), #5 (C3). **Fix:** scheduled retention (delete/roll up `ai_requests` older than 90–180 days into cost aggregates; delete tick requests older than 30–90 days where safe/idempotency horizon; delete old invites; delete incomplete `photo_uploads` older than upload grace; verify no orphan storage objects), Storage lifecycle/quota policies; archive/partition large tables; add `created_at` index/daily summary table for `ai_cost_summary`.

### 10. MEDIUM — C11 account export memory/time and sequential signed-URL batches
**Status: measured DB + code-confirmed; Edge impact estimated.** `export_account_data` materializes the entire household JSONB in Postgres and returns it as one JSON document (measured **668.6 ms** at seed size with one household, 5 dishes/20 cooks/20 photos/small histories; `privacy_hardening.sql:214-380`). `accountExportHandler` then signs photo keys in **sequential** batches of 100 (`privacy.mjs:142-167`) — 1,000 photos = 10 Storage round trips, 10k = 100 — and builds the whole response string in memory with no pagination/size cap. Large household version histories or photo albums can make the Edge function approach the 2 s CPU/256 MB memory/150 s wall limits, and the response is unbounded (est. multi-MB+). No retry/export-job pattern.
**PR:** #12 (C11). **Fix:** page/stream export or generate it asynchronously into Storage with a signed download; sign URLs concurrently with bounded concurrency or fewer batched Storage calls; cap export size and document pagination; add an index-backed photo query (finding 1).

### 11. MEDIUM — Every Edge Function adds an external Auth round trip; propose handler does up to ~8 sequential round trips
**Status: confirmed by code; latency/load impact estimated.** All protected functions (`privacy.mjs`, `look-handler.mjs`, `propose-handler.mjs`, and C5's own `admin.auth.getUser`) call `db.authenticate` → `GET /auth/v1/user` with a 15 s timeout per request (`backend.mjs:94-108`), on top of gateway JWT verification. `proposeHandler` then sequentially calls: cook query, `get_recipe` RPC, people query, `reserve_ai_request`, `finish_ai_request`, `create_recipe_proposal` (`propose-handler.mjs:6-35`) — ~8 network/DB hops per proposal (plus `trackAi` provider/local work). At 10k–100k users this multiplies Auth/PostgREST load and adds ~100–300 ms latency per request (est.), increasing timeout failure surfaces.
**PRs:** #7 (C4/C7 shared handlers), #11 (C10), #12 (C11), #3 (C5). **Fix:** verify JWT locally with cached JWKS / trust gateway claims when possible (or cache user lookup briefly), combine cook + recipe + people into one RPC, combine reserve/finish/proposal persistence or accept a single DB transaction for the metered proposal path; add latency budgets and metrics.

### 12. MEDIUM — C8 add_recipe_to_list is per-ingredient row-by-row inside a household lock
**Status: measured.** A 30-ingredient recipe call took **17.7 ms** with **3,637 buffer hits** and 7 dirty buffers (`shopping_list.sql:458-535`); it performs select/insert/upsert per ingredient plus `refresh_shopping_item` per affected item (each recomputes aggregates), all while holding the `shopping_lists` row lock. A 100-ingredient recipe and busy household can hold the lock long enough to serialize ticks/adds from other devices (est.). `refresh_shopping_item` itself runs multiple aggregate/select queries per item (`shopping_list.sql:331-389`).
**PR:** #8 (C8). **Fix:** set-based insert of contributions, single aggregate refresh, validate inputs once, cap ingredient count; consider advisory/optimistic locking or recompute outside the long lock where possible.

### 13. MEDIUM — Concurrency/reliability: retries duplicate AI operations and some failures are not resumable
**Status: confirmed by code; no deadlock found.** Lock ordering is consistent in reviewed paths: C8 takes household `shopping_lists` lock then item `FOR UPDATE`; C11 `prepare_account_deletion` locks households in sorted order; C10 advisory lock is per actor and short-lived; existing C8 concurrency integration tests pass. No cross-transaction deadlock cycle was found in static review. Remaining reliability gaps:
- Look (`lookHandler`) and Propose have no idempotency token; client retry after a lost response reserves/charges AI allowance again (Look) or creates duplicate pending proposals (Propose).
- `trackAi` awaits `finish_ai_request` without retry; a transient finish failure fails the user request after provider success or leaves the reservation unfinished (released after 5 min; cost missing); C5 returns an error after provider success if finish fails.
- C11 `account-export` returns signed URL batches with 4xx tolerance but fails whole export on 5xx; read-only retry is safe.
- C9 offline outbox and C3/C8 mutation IDs are idempotent; C11 account deletion is resumable and photo uploads/stale uploads are handled.
**PRs:** #9/#11 (C7/C10), #7/#11 (C4/C10), #3 (C5). **Fix:** idempotency keys for look/propose/import, background retry/outbox for metering finish, return result with warning if metering persistence fails, document retry semantics; add structured error metrics.

### 14. MEDIUM — Search/dish listing scans all household dishes and runs per-dish count subqueries; no pagination
**Status: measured.** `search_recipes` uses `strpos(lower(d.name), ...)` (no index) and calls `dish_json` per result, which counts/sums cooks per dish (`recipes.sql:175-182,231-239`). Measured with 500 dishes: empty query (matches all) **10.8 ms**/2,681 buffers; single-dish match **4.15 ms**/1,520 buffers (still scanning all 500 dishes + RLS checks). No `LIMIT`/pagination: a household with thousands of dishes or broad queries returns/unserializes everything. Cooking history `recipe_cooks` is bounded by month/index (not measured as a problem). `get_shopping_list` 10 items = 1.2 ms, `get_recipe` = 1.17 ms, fine.
**PR:** #5 (C3). **Fix:** add `pg_trgm` GIN index on `lower(name)` (or prefix index), add `LIMIT`/cursor pagination and count summaries on `dishes` (maintained counters or a grouped aggregates query instead of per-row `dish_json`).

### 15. MEDIUM — Production configuration, dependencies, logging and observability gaps
**Status: confirmed by repo inspection; `npm install` measured 0 vulnerabilities in the 8-package workspace.**
- **No lockfiles** (`package-lock.json`/`deno.lock` absent), CI uses `npm install` (not `npm ci`); Edge function `import-recipe` imports unpinned `npm:@supabase/supabase-js@2` and workspace packages via relative TS source. Deployed bundles can drift; no reproducible dependency audit in CI. (Local `npm install` reported "audited 8 packages, found 0 vulnerabilities"; transitive Edge npm dependency is not covered.)
- **Minimal production config:** `supabase/config.toml` has only project/db/seed; no per-function JWT/verify settings, auth rate limits, function limits, CORS allowlists, or env validation. `revenuecat-webhook` deployment requires `--no-verify-jwt` (documented only in README); other functions rely on default gateway auth plus their own remote `/auth/v1/user`. C5 uses `Access-Control-Allow-Origin: *` with bearer auth. Missing env values fail at request time (e.g., `look/index.ts` passes undefined `BUTTERTHUMB_LOOK_MODEL` into RPC; `SUPABASE_URL` undefined).
- **Observability:** only a handful of `console.error` calls (`backend.mjs:19`, `look-handler.mjs:123`, `import-recipe/index.ts:214`); no structured logs/request IDs, latency/error metrics, tracing, Sentry/PostHog server hooks, health checks, alerting, or DB slow-query/lock dashboards. Swallowed errors (e.g., account-export 4xx signing catch; C5 fetch non-Unsafe errors become empty text/422) are hard to distinguish. Supabase log event threshold 100 events/10 s means noisy logging would also need curation.
**PRs:** #13 (QA/CI), #3 (C5), #11 (C10), #12 (C11). **Fix:** commit lockfiles and use `npm ci` + `deno.lock`/explicit supabase-js version; add dependency/audit CI and secret/env startup checks; add structured JSON logs with request/user/household/duration/outcome/cost and Sentry/metrics/alerts (5xx, 504/546, webhook 502, provider failures, slow imports, deletion failures); document per-function deployment config and rate limits.

### 16. LOW-MEDIUM — C9 offline journal rewrites full JSON per mutation; local caches grow unbounded
**Status: code-confirmed; local device impact estimated.** `offlineData.update` reads and rewrites the whole journal JSON (dishes, history, receipts, list, queue) on every save/tick (`app/src/data/offline.ts`), and cached dishes/history/receipts are never evicted except logout/account clear; a device with 500 cached dishes and months of history pays O(journal size) per mutation and stores everything in one SQLite row. Not a server bottleneck; affects offline responsiveness/storage. **PR:** #10 (C9). **Fix:** cap cached history/months, split tables or prune receipts/list snapshots, batch writes.

## Expected bottlenecks by active users (estimates)

Assumptions: 1 active household/user, typical recipe/cook/photo activity as above, Supabase single region Postgres + hosted Edge Functions, no new indexes/rate limits/retention.

| Scale | Expected behaviour | Dominant bottlenecks |
|---|---|---|
| **100 active users** | Smooth; tens of ms local queries; no visible limits. | Provider latency/cost (Look/import/RevenueCat); single request CPU spikes on malformed URL HTML or max-size photos; no rate limiting is not yet a practical problem. |
| **1,000 active users** | Usually fine; occasional slow account export/delete and Tonight calls; storage/DB still small. | ~5k–100k row tables: account export/deletion scans begin to cost hundreds of ms–seconds at the high end (measured 0.67–0.98 s per storage scan at only 20k photos); C6 500-dish Tonight 63 ms/call; edge 2 s CPU/256 MB on worst-case imports; provider/Edge timeouts. |
| **10,000 active users** | Noticeable database load and latency; abuse/cost exposure; retention matters. | Full scans on `storage.objects` (0.2–1M objects → seconds per export/delete batch), missing FK/one-off indexes on 100k–1M rows; `today_pick` CPU across concurrent households; sequential webhook/export/Edge round trips; unbounded `ai_requests`/tick/photo rows (millions/year); no rate limits lets single tokens monopolize workers; 2 s CPU/256 MB Edge limits. |
| **100,000 active users** | Requires indexes, retention, rate limits, partitioning/archival and streaming/async exports; without them DB/Storage cost and tail latency dominate. | O(N) storage/table scans per account delete/export turn into O(N²) lifecycle work (tens of seconds per call and lock/CPU contention); `ai_requests` tens of millions rows/year; tick requests tens–hundreds millions; Storage tens–hundreds GB/month with no lifecycle; Edge/Auth round-trip and provider concurrency; single-region Postgres vertical limits/backups; monitoring blind spots make incidents hard to diagnose. Exact thresholds need production load testing (not performed here). |

## Reviewed and found sound / no confirmed defect

- **SQL lock ordering and races:** C8 per-household list locks serialize concurrent ticks/adds correctly (existing HTTP concurrency tests pass); C11 deletion locks households in sorted order and C10 uses per-actor advisory locks; no deadlock cycle found in code review. C11 resumable deletion/photo idempotency and C3/C8 mutation-ID idempotency are sound.
- **Parser/propose CPU:** measured `parseRecipeText` on 2.5KB–26KB pasted recipes 5.8–15.2ms; 400KB pathological input 32.4ms; `proposeRecipeEdits` 0.11ms (20 items) to 0.79ms (400 items) per call. No parser/rule-engine performance defect confirmed at normal sizes; 15MB body acceptance remains a memory/CPU risk (finding 4).
- **C5 SSRF guards** (from security audit) remain in place; `fetchPageText` caps bytes/redirects/time and pins DNS.
- **C11 upload hardening** (dimension/format/stale-upload fix) present in probe; only resource-limit sizing concern remains (finding 4).
- **Dependency audit:** root workspace `npm install` reported 8 packages, 0 vulnerabilities; the risk is reproducibility/unpinned Edge dependency, not a known CVE in the repo packages.

## Not verified / limits of this audit

- No production/hosted Supabase load test, no real iPhone/App Store verification, no provider-live AI latency/cost tests (measurements are CI runner Node and local Postgres container).
- Production data distributions and traffic volumes are assumptions behind scale estimates; exact thresholds (e.g., 2 s CPU crossing) should be validated in a hosted Edge Function with representative payloads and load.
- Security-audit branch evidence (`6a503b6`) and C9/C11 PRs were left untouched; `butterthumb 4` was inspected read-only (QA integration probe `c85fc8e` is the audit base); `butterthumb 5` was not present on this device to inspect.



## Remediation results (`chatgpt/perf-remediation`, PR #24)

The confirmed audit findings were remediated on the isolated `chatgpt/perf-remediation` branch and the same benchmark scripts/workflow were rerun there. Node results below are from the remediation run (job `160709181504`, commit `fe413ba`, Ubuntu 26.04 / Node 24.24.0); SQL account-photo/export results are from job `160714191969`, and final post-fix index probes are from job `160715796580` (commit `b6ad779`; migration identical), on the same local Supabase 3.8.0 / Postgres 17 container. Baseline numbers are from audit run `51974318969` (SQL job `160696107518`) and `51974993137` (Node job `160698225431`); the audit report above cited the same measurements.

### Fixes applied

- **HTML parsing:** replaced the repeated regex passes in `htmlToText` with a single bounded linear scanner (2,000,000 character cap) including unclosed script/style/comment handling; kept entity and whitespace output semantics. Added malformed-markup and unclosed-tag regression tests.
- **Photo processing:** added `_shared/base64.mjs` (native `Uint8Array` base64 when available; tight `charCodeAt`/chunked fallback otherwise) and replaced per-byte callback decode/spread encode in C5 import photos, C11 upload/export-adjacent paths and Look. Kept the 14.1 MB request / 10 MiB cleaned JPEG limits and explicit pre-decode guards. Added a 500,000 character pasted/device-transcribed text cap in `import-recipe`.
- **Indexes:** added `cooks(cooked_by)`, `household_invites(email)`, `shopping_list_contributions(created_by)`, `shopping_list_tick_requests(actor_id)`, `shopping_list_items(ticked_by)`, `photo_uploads(household_id)`, `ai_requests(household_id)` and ensured `ai_requests(created_at desc)`. The optional `storage.objects(owner_id)` partial index is best-effort; the local migration role does not own `storage.objects`, so it is skipped with a notice and the legacy owner branch remains a bounded bucket scan.
- **C11 photo lookup/export:** `account_photo_keys`, `prepare_account_deletion` queueing and `export_account_data.photoKeys` now use the indexed `photo_uploads` ledger and `storage.objects` `(bucket_id, name COLLATE "C")` prefix ranges, avoiding whole-bucket scans while preserving queued/owner/ledger/retiring/late-upload semantics.
- **Abuse protection:** added a Postgres fixed-window limiter (`butterthumb_private.rate_limit_buckets`, `consume_rate_limit`, `enforce_rate_limit`) returning SQLSTATE `PT429` + `Retry-After`. Limits: `photo-upload` 30/min, account deletion preparation 10/min, `account-export` 10/min, `tonight_pick` 120/min, `search_recipes` 120/min, and `import-recipe` 20/min overall (10/min link fetch, 6/min photo). 429 remains retryable for the C9 offline outbox.

### Before/after measurements

| Probe | Before | After | Notes |
|---|---:|---:|---|
| `htmlToText` malformed `<` (2,000) | 4.42 ms | 2.01 ms | first-call warmup |
| `htmlToText` malformed `<` (8,000) | 44.79 ms | 0.04 ms | |
| `htmlToText` malformed `<` (64,000) | 1,417.90 ms | 0.17 ms | ~8,340× faster; scaling ratio 3.92 → 1.41 |
| `htmlToText` malformed `<` (2,000,000, new probe) | quadratic (est. minutes) | 6.76 ms | bounded linear path |
| `htmlToText` 1 MB valid page | 37.42 ms | 70.49 ms | still linear (~70 ms on the ~1.9 MB page, far below 2 s CPU) |
| `cleanImportPhoto` 1 MB | 104.01 ms, +52.7 MB RSS | 35.19 ms, +15.0 MB RSS | ~3.0× faster |
| `cleanImportPhoto` 5 MB | 492.62 ms, +55.3 MB RSS | 122.60 ms, +13.5 MB RSS | ~4.0× faster |
| `cleanImportPhoto` 10 MB | 1,493.41 ms, +250.4 MB RSS, +285.8 MB heap | 172.79 ms, +10.5 MB RSS, +19.7 MB heap | ~8.6× faster, much lower memory |
| `decode_base64_9MB_jpeg` legacy callback | 890.18 ms | 54.18 ms (helper) | ~16.4× faster; legacy probe retained for comparison |
| `encode_base64_9MB_jpeg` helper | not previously isolated | 81.64 ms | |
| `account_photo_keys` (20k objects) | 639.62 ms | 12.17 ms first call / 8.29 ms retiring-household case | direct prefix Index Only Scan 0.067 ms / 24 buffers |
| `account_deletion_photos` (20k objects) | 983.88 ms | 8.57 ms | ~115× faster |
| `export_account_data` (20k-object bucket) | 668.58 ms | 29.80 ms | ~22× faster |
| `cooks(cooked_by)` (20k rows) | Seq Scan (index missing) | 0.074 ms Bitmap Index Scan, 22 buffers | 20 matching rows |
| `shopping_list_contributions(created_by)` (10k rows) | Seq Scan (index missing) | 0.040 ms Bitmap Index Scan, 12 buffers | 10 matching rows |
| `shopping_list_tick_requests(actor_id)` (10k rows) | Seq Scan (index missing) | 0.046 ms Bitmap Index Scan, 12 buffers | 10 matching rows |
| `shopping_list_items(ticked_by)` (10k rows) | Seq Scan (index missing) | 0.072 ms Bitmap Index Scan, 12 buffers | 10 matching rows |
| `household_invites(email)` (5k rows) | 0.510 ms Seq Scan, 67 buffers | 0.034 ms Index Only Scan, 3 buffers | ~15× faster |
| `photo_uploads(household_id)` (20k rows) | 2.457 ms Seq Scan, 541 buffers | 0.127 ms Bitmap Index Scan, 22 buffers | ~19× faster |
| `ai_requests(household_id)` (50k rows) | 3.739 ms Seq Scan, 962 buffers | 0.106 ms Bitmap Index Scan, 52 buffers | ~35× faster |
| `storage.objects` household prefix range (20k objects) | 4.76 ms Seq Scan (pre-fix probe, job `160712269700`) | 0.060 ms Index Only Scan, 23 buffers | uses `idx_objects_bucket_id_name` with `COLLATE "C"` |

`parseRecipeText`, `proposeRecipeEdits`, `search_recipes`, `tonight_pick`, `get_shopping_list`, `get_recipe`, `ai_cost_summary` and `add_recipe_to_list` algorithms were not changed (except adding the rate-limit upsert to `search_recipes`/`tonight_pick`); CI runner variance was similar to the audit run. The audit's remaining items (C6 lexeme precomputation, C8 set-based refresh, export streaming/parallel signing, retention jobs, lockfiles/observability) remain coordination/follow-up work in their owning PRs.

## Launch-critical follow-up (RevenueCat, AI bursts and coverage)

- **RevenueCat webhook:** `_shared/revenuecat.mjs` now reconciles aliases with a bounded worker pool (default 5, clamp 1–10) instead of a sequential loop; each alias fetch and JSON read has a 12 s timeout (also aborted by the shared signal) and the whole request has a 90 s budget, so the worst case of 25 aliases × 12 s (~60 s provider time) stays inside the Edge idle/window limits. Failures still return 502 with the same retry semantics; duplicate retries stay idempotent. Added concurrency, per-alias timeout and total-budget tests.
- **AI burst limits:** Look enforces 4 requests/10 s per actor before reading or decoding the photo body, living-recipe drafts enforce 20/10 s per actor before input, and photo import enforces 4/10 s per actor before clean/provider work. These sit on top of C10's completed spend ledger, conservative holds and provider bounds; no C10 metering logic was duplicated.
- **Rate-limit coverage:** all seven Edge Functions (`account-delete`, `account-export`, `import-recipe`, `look`, `photo-upload`, `propose`, `revenuecat-webhook`) have a limiter path. `20261226172000_rpc_rate_limits.sql` extends per-user throttles to every remaining client-facing RPC (households/invites/people 20–60/min, recipe reads/writes 30–120/min, shopping reads/writes 60–120/min, proposals 60/min, `household_plan` 120/min, `link_household_subscription` 20/min), keeps the existing photo/export/delete/tonight/search limits, makes `tonight_pick` volatile so the guarded limiter write is valid, and adds an account-deletion trigger clearing `rpc:` and AI-burst buckets. `supabase/functions/tests/rate-limit-coverage.test.mjs` and `performance_remediation.test.sql` assert the coverage; 429 remains retryable in C9.
- **Consolidated verification:** the branch merges the latest consolidated feature lines (C10 spend ledger/provider bounds, C5 provider timeout/bounds/finish repair, C6 missing ingredients, C8 ticker/oracle, food-safety migration/parser/Look fixes and data-integration app layer) before running the full CI suite, so the remediation is verified against the current integrated backend rather than the stale audit base.

## Lower-priority scaling improvements (documented for future development, not built now)

These are intentionally deferred to avoid speculative infrastructure before launch:

1. **C6 Tonight lexeme caching:** precompute per-version `food_lexemes` in a stored column/GIN index and compute eater love/dislike lexemes once per query; current ~63–95 ms per 500-dish call is rate-limited at 120/min.
2. **C8 set-based list refresh:** replace per-ingredient loops/aggregate queries in `add_recipe_to_list` and `refresh_shopping_item` with set-based operations and a single aggregate refresh; cap ingredient count if menus grow.
3. **Account export streaming/async job:** page or stream large exports and sign photo URL batches with bounded concurrency (or an async Storage export); current 20k-object measurement improved from ~669 ms to ~30 ms and request throttled at 10/min.
4. **Retention/archival:** scheduled cleanup/rollup for `ai_requests`/`ai_spend_ledger`, old `shopping_list_tick_requests`, expired invites, incomplete `photo_uploads` and orphaned Storage objects; no cron/queue infrastructure added yet.
5. **Auth/DB round trips:** cache JWKS/JWT verification or combine the propose handler's sequential cook/recipe/people/meter/proposal round trips into fewer RPCs.
6. **Lockfiles/observability:** commit `package-lock.json`/`deno.lock`, pin the Edge `supabase-js` version, add structured logs/metrics/alerts for 5xx/504/provider failures/deletion and slow queries; left to CI/ops ownership.
7. **Scale-out data layout:** at 100k+ active users consider monthly partitioning/archival for append-only tables, per-household photo quotas/lifecycle, and IP-level limits on public endpoints; current per-user buckets and indexes are verified at the seeded 20k-photo/50k-AI-request scale.
8. **`storage.objects` owner index:** the legacy `owner_id` photo branch still scans the bucket (~2.7 ms at 20k objects) when the migration role cannot create the optional partial index; a hosted operator with Storage table ownership can add it without code changes.
