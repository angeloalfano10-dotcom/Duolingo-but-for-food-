# Production-readiness and performance pass (from consolidated PR #4 `a3919fd`)

Branch: `perf/production-readiness` in `angeloalfano10-dotcom/Duolingo-but-for-food-` (draft
PR against `integration/backend-consolidation`; PR #4 and all production configuration untouched).

## Scope and changes in this pass

This pass starts from the already-consolidated backend at `a3919fd` (C1–C12, QA, data integration,
PR #24 performance remediation, PR #25 food-safety remediation and PR #5 scale optimisation with
migrations through `20261226182000`) and implements the highest-value remaining production items
without changing food-safety rules, household isolation, privacy guarantees, financial caps or
offline semantics.

1. **Idempotent Look and proposal requests** (`20261226183000_ai_request_idempotency.sql`,
   `_shared/ai-idempotency.mjs`, `_shared/meter.mjs`, `look-handler.mjs`, `propose-handler.mjs`,
   app data client):
   - Optional stable UUID accepted as `Idempotency-Key` header or JSON `mutationId`; the compact
     binary Look request can send the header. `LookInput.mutationId` and
     `propose({ ..., mutationId })` are forwarded by the app data layer as the header.
   - First call reserves exactly one AI request via `begin_ai_request_idempotent`; completion
     (`complete_ai_request_idempotent`) records metering outcome/tokens and stores the bounded
     server-authored response atomically in one RPC. Retries return the stored response without
     reserving allowance, calling the provider or creating another pending proposal.
   - Concurrent duplicate claims return HTTP 429 `PT429` with `retry-after: 1` while the first is
     in flight; failed/stale claims (>4 min) can be retried. Rows cascade with user/household and
     are service-role-only; stored responses are only `LookAnswer` or proposal JSON.
2. **Safe, bounded database retention** (`20261226184000_retention_cleanup.sql`):
   - `run_retention_cleanup` (service-role only) deletes bounded per-table batches under an
     advisory lock: old shopping-list tick idempotency rows (90 d default), old expired/decided
     household invites (30 d default), abandoned incomplete photo uploads with no stored object
     (60 min grace), stale fixed-window rate-limit buckets (24 h), and old completed/stale AI
     idempotency rows (30 d).
   - `ai_requests` (counts lifetime free allowances) and `ai_spend_ledger` (anonymized financial
     history that survives account deletion) are intentionally not pruned automatically; their
     retention remains an explicit operator/product decision.
3. **Structured observability** (`_shared/observability.mjs`, `_shared/backend.mjs`,
   `import-recipe/index.ts`):
   - One JSON log line per Edge request with `ts`, `level`, `event`, `request_id`, `route`,
     `method`, `status`, `duration_ms`, optional `error_code`/`error_type`; no bodies, tokens,
     emails, photos or user/household identifiers. `x-request-id` is accepted (validated) and
     echoed on responses. Provider/meter failure logs are structured JSON.
4. **Bounded Auth verification cache** (`supabaseRequest` in `_shared/backend.mjs`):
   - 30 s TTL, 128-entry per-isolate cache of successful `/auth/v1/user` lookups keyed by bearer
     header; failures are not cached and database membership/RLS checks still run every request.
     Privacy-account endpoints (`photo-upload`, `account-export`, `account-delete`) bypass the
     cache so account deletion revocation is immediate (`401` on a deleted-account retry).
5. **Dependency pinning**:
   - Edge `import-recipe` imports exact `npm:@supabase/supabase-js@2.121.0` (latest registry
     release fetched at implementation time, supports Deno); workspace packages pin
     `typescript` `5.9.3` (matching the app lockfile and needed for `rewriteRelativeImportExtensions`)
     and `@types/node` `22.10.0` exactly. A lockfile is still required for
     fully reproducible `npm ci` builds (not generated in this environment; `package.json` exact
     pins prevent range drift for direct dependencies).
6. **Benchmark harness**:
   - `supabase/benchmarks/production-readiness.mjs` (Node: auth cache, Look/propose idempotency,
     structured logging overhead) and `supabase/benchmarks/production-readiness.sql` (PostgreSQL:
     legacy vs idempotent reservation counters, bounded retention cleanup at seeded scale) are run
     by `.github/workflows/perf-audit.yml` (existing Node/SQL/perf jobs, no extra workflow).

## Workload model across 100 / 1,000 / 10,000 simulated households

These are engineering estimates from the schema, query shapes, lock scopes and the measured
single-household scale benchmarks in `supabase/benchmarks/QUERY_SYNC_REPORT.md` and
`supabase/performance/README.md`; hosted load testing was not available in this environment.

| Active households | Typical activity assumption | Dominant work / lock scope | Expected pressure |
| ---: | --- | --- | --- |
| **100** | ~4 members, ~20 dishes/household, ~40 cooks/mo, ~150 list ticks/mo, ~60 AI requests/mo | Per-household queries (Tonight/search/list); per-user advisory lock for AI allowance; global advisory lock only during priced AI reservation | Small tables and low contention; auth round trips and provider latency dominate. Idempotency saves duplicate provider spend on retries. |
| **1,000** | Same per-household mix, ~1–3 concurrent requests/household peak | Per-household `shopping_lists` lock (set-based refresh in PR #5); global `butterthumb-ai-spend` lock serializes all priced AI reservations briefly; `ai_requests`/`ai_spend_ledger` grow; `shopping_list_tick_requests` grows fastest without cleanup | Tonight/search remain indexed/per-household; retention prevents tick/invite/rate/upload/idempotency metadata growth; global AI cap serialization and provider usage become the first shared bottleneck. |
| **10,000** | Same per-household mix, bursty meal-time peaks, ~100k+ dishes, ~1M+ cooks, many AI checks | Single-region Postgres CPU/connections; global AI spend-cap lock and ledger aggregate scans; Auth `/auth/v1/user` round trips per Edge request; unbounded `ai_requests`/`ai_spend_ledger`; log volume; revenuecat/webhook bursts; Storage/export operations | Retention keeps tick/invite/rate/upload/idempotency bounded; Auth cache removes repeat Auth round trips in warm isolates; idempotency removes retry provider/reservation storms; still requires hosted load test, AI ledger partition/summary or cap-bucket redesign, lockfile builds, observability sink/metrics and connection/proxy tuning. |

### Storage / growth estimates (assumptions stated; not hosted measurements)

- `shopping_list_tick_requests`: at 10 ticks/user/week, 1,000 households ≈ 520k rows/year; 10,000 ≈
  5.2M rows/year; 100k ≈ 52M rows/year. 90-day retention bounds the steady state to roughly 13% of
  annual growth, with bounded 5,000-row cleanup batches avoiding long locks.
- `ai_requests` + `ai_spend_ledger`: at 10 AI requests/user/month, 1,000 households ≈ 120k rows/year
  per table, 10,000 ≈ 1.2M rows/year per table, 100k ≈ 12M rows/year. Both are intentionally kept
  for lifetime allowance accounting / financial history; partitioning or an anonymized rollup is a
  future cost/retention decision.
- `ai_request_idempotency`: bounded by retry rate and 30-day retention; one completed row per
  unique Look/proposal retry key, cascading with user/household.
- Structured request logs: roughly 150–250 bytes/request; monitor log drain cost at high request
  volume.

## Baseline benchmarks already measured in the repository

From PR #24 (`supabase/performance/README.md`) and PR #5 (`supabase/benchmarks/QUERY_SYNC_REPORT.md`):
- Malformed HTML worst case 1,417.90 ms → 0.17 ms at 64k `<`; 2 MB bounded linear probe 6.76 ms.
- `cleanImportPhoto` 10 MB 1,493.41 ms / +250.4 MB RSS → 172.79 ms / +10.5 MB RSS.
- Account photo lookup 20k objects 639.62 ms → 12.17 ms; deletion 983.88 ms → 8.57 ms; export
  668.58 ms → 29.80 ms.
- SQL scale (50/500/2,500 dishes): Tonight medians 118.14 → 10.65 ms, 962.83 → 33.36 ms,
  5,231.19 → 143.38 ms; broad search 49.63 → 3.25 ms, 467.17 → 14.74 ms, 2,536.58 → 49.54 ms;
  list replay 107.79 → 25.98 ms, 131.92 → 27.61 ms, 132.21 → 25.91 ms; shared buffer hits at
  500 dishes 60,194 → 589 (Tonight) and 38,518 → 1,206 (search).
- SQLite offline save medians at 50/500/2,500 cached dishes 3.32 → 1.62 ms, 23.03 → 1.94 ms,
  125.43 → 6.39 ms; WAL bytes 460 MB → 1.12 MB at 2,500 dishes.
- Export signing at 5,000 photos 645.90 → 170.33 ms with max concurrency 4; binary Look request
  saves ~25% request bytes (1 MiB JPEG 1,398,197 → 1,048,620 bytes); proposal path 7 → 5 requests.

## New optimisations: before/after expectations and measurement method

`production-readiness.sql` runs inside one rolled-back transaction on a disposable local Supabase
PostgreSQL 17 container and prints `bench_metrics` JSON rows:
- **Idempotency before/after:** 20 legacy `reserve_ai_request`+`finish_ai_request` retries insert 20
  `ai_requests` rows and execute 40 RPCs; 20 idempotent retries execute 1 begin + 1 complete + 19
  replay begins, insert 1 row, and return the stored response (`replay` count 19). This isolates DB
  work and reservation growth; provider calls are reduced 20 → 1 in the handler benchmark.
- **Retention before/after:** seeds 20,000 old tick requests (+100 recent), 5,000 old invites (+50
  recent), 2,000 abandoned uploads (+20 recent), 5,000 stale rate buckets (+20 recent), 2,000 old
  idempotency rows (+20 recent); runs 5 bounded batches of 5,000 and reports deleted/remaining row
  counts, logical tick bytes and total cleanup time. Old tick logical bytes should drop ~99.5%
  while all recent rows remain.

`production-readiness.mjs` runs in Node 24 with fake providers/DBs and prints JSON rows:
- **Auth cache:** 500 requests same token: 500 Auth fetches → 1 fetch, with measurable elapsed
  time reduction.
- **Look idempotency:** 25 retries: provider calls 25 → 1, reservations 25 → 1, recipe reads 25 → 1.
- **Proposal idempotency:** 20 retries: pending proposals 20 → 1, reservations 20 → 1, context
  reads 20 → 1.
- **Observability overhead:** 2,000 handler requests with logging disabled vs enabled (console
  stubbed); reports microseconds per request so the structured logging cost can be judged against
  the request budget (~150–250 byte JSON line).

Raw measured outputs are captured in the PR's `perf-audit` job logs
(`node-benchmarks` job `161028168071`, `sql-benchmarks` job `161028167822`, run
[52078107352](https://github.com/angeloalfano10-dotcom/Duolingo-but-for-food-/actions/runs/52078107352)).
Measured results from that run:

| Benchmark (CI runner, not hosted production) | Before (legacy) | After (optimised) | Outcome |
| --- | --- | --- | --- |
| Auth cache, 500 same-token requests | 500 Auth round trips, 31.115 ms | 1 round trip, 0.632 ms | ~98% fewer Auth calls; ~49× faster in-process fake transport |
| Look retries, 25 same-mutation requests | 25 reservations, 25 provider calls, 25 recipe loads, 16.371 ms | 1 reservation, 1 provider call, 1 recipe load, 24 replays, 5.631 ms | ~96% fewer reservations/provider calls; ~2.9× faster |
| Proposal retries, 20 same-mutation requests | 20 reservations, 20 pending proposals, 20 context reads, 10.045 ms | 1 reservation, 1 proposal, 1 context read, 19 replays, 3.289 ms | 95% fewer writes/reservations/reads; ~3.1× faster |
| SQL idempotency, 20 retries | 20 `ai_requests` rows, 37.468 ms | 1 row, 19 replays, 4.572 ms | ~8.2× faster DB path and 20× fewer reservation rows |
| Retention, 5 × 5,000-row batches | 20,100 tick rows / 2,090,397 logical bytes; 5,050 invites; 2,020 uploads; 5,029 rate buckets; 2,021 idempotency rows | 100 tick rows / 10,397 logical bytes; 50 invites; 20 uploads; 29 rate buckets (pre-existing recent buckets preserved); 21 idempotency rows; 74.590 ms total | Deleted 20,000 old ticks (99.5% logical byte reduction), 5,000 old invites, 2,000 abandoned uploads, 5,000 stale buckets, 2,000 old idempotency rows; all recent/object-backed rows preserved |

Structured logging overhead is emitted as the final `observability_overhead` JSON line by
`production-readiness.mjs` in the same `node-benchmarks` job; it compares 2,000 handler requests
with logging disabled vs enabled (console stubbed) so JSON formatting/header copy cost is visible
in microseconds per request. Hosted Edge/Postgres concurrency and 10k-household load were not
executed in this environment.

## Correctness and safety verification added

- `supabase/tests/database/ai_request_idempotency.test.sql` (14 assertions): unknown/pending/
  completed replay, no duplicate reservation, household-scoped mutation keys, failed-claim retry,
  non-member refusal and service-role-only callers.
- `supabase/tests/database/retention_cleanup.test.sql` (15 assertions): batch limit, each retention
  category, recent rows/uploads-with-objects preserved, invalid bounds and service-role-only caller.
- `supabase/functions/tests/idempotency_observability.test.mjs`: mutation-header/body parsing,
  structured log fields/no body leakage, auth cache TTL, Look/proposal replay before expensive
  work, `trackAi` idempotent begin/complete/failure/pending paths, proposal meter/response storage.
- `app/src/data/tests/integration.test.mjs`: `LookInput.mutationId` and
  `propose({ mutationId })` forward `Idempotency-Key`, and malformed ids fail `invalid_input`.
- Existing food-safety, allergen dictionary sync, financial caps, privacy, shopping concurrency,
  local-stack and performance checks remain unchanged and are run by the existing PR workflows.

## Remaining bottlenecks and production-readiness assessment

**Ready for staging/independent QA after CI:** retention mechanism, request idempotency, structured
logging/correlation, bounded Auth cache and exact dependency pins are implemented with targeted
tests and rollback-safe benchmarks. They do not change existing RPC signatures or food-safety rules;
existing clients remain compatible (idempotency fields are optional).

**Remaining bottlenecks / follow-ups (not solved in this pass):**
1. **Global AI spend-cap lock and ledger scans:** `reserve_ai_request` serializes priced requests
   on one global advisory lock and sums the anonymized ledger for daily/monthly windows; at 10k
   households and high AI concurrency this is the main shared DB contention point. Partitioning /
   daily buckets or serializable counters would require careful financial-caps redesign.
2. **Unbounded `ai_requests` and `ai_spend_ledger`:** intentionally retained for lifetime free
   allowances and audit/caps; decide legal retention/archival/partitioning before high scale.
3. **Edge Auth round trip on cold isolates:** 30 s TTL cache helps within a warm isolate only;
   cross-isolate/cold-start Auth latency remains.
4. **Look/propose provider latency and cost:** idempotency prevents duplicate spend but cannot
   reduce first-call provider latency; C7 100-photo label evaluation and provider configuration
   remain human/operator gates.
5. **Search UI pagination:** server summaries paginate, but the current app API drains all pages
   for a full catalog; an incremental screen would reduce first-paint bytes/time.
6. **Lockfile/reproducible builds:** direct versions are pinned, but committed `package-lock.json` /
   `deno.lock` and `npm ci`/dependency-audit CI remain for hosted release reproducibility.
7. **Observability sink/alerting:** structured lines are emitted locally to Edge logs; wiring
   Sentry/metrics/alerts and retention for log drains is operator configuration.
8. **Hosted load/device checks:** 10k-household simulated load, max-size photo paths on hosted Edge
   limits, real provider latency/cost, RevenueCat sandbox and real iPhone offline/realtime checks
   are not provable here and remain human/operator gates.

**What could not be tested in this environment:** no local shell was available; the new
Node/SQL/pgTAP suites and benchmarks were run through GitHub Actions (or reported as blocked if the
account's Actions spending limit prevents job start). No hosted Supabase/OpenAI/RevenueCat/App Store
or real-device test was performed, and no production configuration was changed.
