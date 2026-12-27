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
5. **Dependency pinning and lockfile**:
   - Edge `import-recipe` imports exact `npm:@supabase/supabase-js@2.121.0` (latest registry
     release fetched at implementation time, supports Deno); workspace packages pin
     `typescript` `5.9.3` (matching the app lockfile and needed for `rewriteRelativeImportExtensions`)
     and `@types/node` `22.10.0` exactly. A repository-root `package-lock.json` (lockfile v3,
     workspace links plus registry tarballs/integrities verified against the npm registry) is
     committed for reproducible installs; `app/package-lock.json` was already present. No
     `deno.lock` is generated (Edge Functions use explicit `npm:` specifiers).
6. **Transactional AI spending-cap counters** (`20261226185000_ai_spend_counters.sql`):
   - Replaces per-reservation `ai_spend_ledger` scans and the global `'butterthumb-ai-spend'`
     advisory lock with one transactional aggregate row `butterthumb_private.ai_spend_state`
     (open holds, current UTC day finished spend, current UTC month finished spend), maintained
     by an `ai_spend_ledger` row trigger for INSERT/UPDATE/DELETE (including account-deletion
     finishes and unknown-usage holds).
   - `reserve_ai_request` locks that row with `SELECT ... FOR UPDATE`, checks exact daily/monthly
     caps against `open_holds_usd + bucket_finished_usd`, and inserts the reservation in the same
     transaction. Unfinished holds count forever across day/month boundaries; finished cost is
     `coalesce(cost_usd, reserved_usd)` in the UTC bucket of `finished_at` (creation-window
     inclusion for same-day finishes is preserved under monotonic timestamps). `ai_spend_ledger`
     remains the anonymized financial history; `ai_requests` remains for lifetime allowances;
     `recompute_ai_spend_state(now)` rebuilds counters after drift or backwards-clock buckets;
     service-role `ai_spend_cap_usage()` exposes the live counters for operations/tests.
7. **Benchmark and stress harness**:
   - `supabase/benchmarks/production-readiness.mjs` (Node: auth cache, Look/propose idempotency,
     structured logging overhead) and `supabase/benchmarks/production-readiness.sql` (PostgreSQL:
     legacy vs idempotent reservation counters, bounded retention cleanup, 50k-row spend
     aggregation before/after) are run by `.github/workflows/perf-audit.yml` (existing
     Node/SQL/perf jobs, no extra workflow).
   - `supabase/tests/integration/production-hardening.mjs` runs against the disposable local
     Supabase stack in the existing `entitlements` workflow: 24-way concurrent duplicate claims
     and replays, household-scoped mutation reuse, failed-completion retry with conservative
     unknown-usage exposure, concurrent daily/monthly cap exactness across accounts with hold
     release, and an 8-worker × 12 reserve/finish HTTP load benchmark printing latency
     percentiles and counter state.

## Workload model across 100 / 1,000 / 10,000 simulated households

These are engineering estimates from the schema, query shapes, lock scopes and the measured
single-household scale benchmarks in `supabase/benchmarks/QUERY_SYNC_REPORT.md` and
`supabase/performance/README.md`; hosted load testing was not available in this environment.
All estimates assume **4 active members per household** (the shared-household model used by the
app), so per-member activity is multiplied by 4 before scaling households.

| Active households | Typical activity assumption (4 active members/household) | Dominant work / lock scope | Expected pressure |
| ---: | --- | --- | --- |
| **100** | ~20 dishes/household, ~40 cooks/mo, ~170 list ticks/mo (10/member/week), ~40 AI requests/mo (10/member/month) | Per-household queries (Tonight/search/list); per-user advisory lock for AI allowance; single `ai_spend_state` counter row locked during priced reservations/finishes | Small tables and low contention; auth round trips and provider latency dominate. Idempotency saves duplicate provider spend on retries. |
| **1,000** | Same per-member mix (~4 active members/household), ~1–3 concurrent requests/household peak | Per-household `shopping_lists` lock (set-based refresh in PR #5); the `ai_spend_state` row serializes all priced AI reservation/finish counter updates briefly; `ai_requests`/`ai_spend_ledger` grow; `shopping_list_tick_requests` grows fastest without cleanup | Tonight/search remain indexed/per-household; retention prevents tick/invite/rate/upload/idempotency metadata growth; global AI cap counter-row serialization and provider usage become the first shared bottleneck. |
| **10,000** | Same per-member mix (~4 active members/household), bursty meal-time peaks, ~200k dishes, ~1.4M cooks, many AI checks | Single-region Postgres CPU/connections; single-row AI spend-counter serialization (no historical ledger scan, but one global row lock per priced reserve/finish); Auth `/auth/v1/user` round trips per Edge request; unbounded `ai_requests`/`ai_spend_ledger`; log volume; revenuecat/webhook bursts; Storage/export operations | Retention keeps tick/invite/rate/upload/idempotency bounded; Auth cache removes repeat Auth round trips in warm isolates; idempotency removes retry provider/reservation storms; still requires hosted load test, AI ledger partitioning/rollup or sharded cap buckets, observability sink/metrics and connection/proxy tuning. |

### Storage / growth estimates (assumptions stated; not hosted measurements)

- `shopping_list_tick_requests`: at 10 ticks/user/week and 4 active members/household
  (= 40 ticks/household/week, ~2,080 rows/household/year), 100 households ≈ 208k rows/year,
  1,000 ≈ 2.08M, 10,000 ≈ 20.8M, 100k ≈ 208M rows/year (1 member/household would be 4× lower).
  90-day retention bounds the steady state to roughly 25% of annual growth (~51k / 514k / 5.1M /
  51M rows), with bounded 5,000-row cleanup batches avoiding long locks.
- `ai_requests` + `ai_spend_ledger`: at 10 AI requests/user/month and 4 active members/household
  (= 40 requests/household/month, ~480 rows/household/year per table), 100 households ≈ 48k
  rows/year per table, 1,000 ≈ 480k, 10,000 ≈ 4.8M, 100k ≈ 48M rows/year per table (1
  member/household would be 4× lower). Both are intentionally kept for lifetime allowance
  accounting / financial history; partitioning or an anonymized rollup is a future cost/retention
  decision.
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
- **Spend-cap aggregation before/after:** inserts 50,000 historical/current ledger rows
  (`model='bench-history'`), measures the legacy daily/monthly ledger-sum scan against the
  O(1) aggregate counter read (and asserts the values match), then measures 20 reserve+finish
  cycles with the 50k-row history present and reports open holds afterwards.

`production-readiness.mjs` runs in Node 24 with fake providers/DBs and prints JSON rows:
- **Auth cache:** 500 requests same token: 500 Auth fetches → 1 fetch, with measurable elapsed
  time reduction.
- **Look idempotency:** 25 retries: provider calls 25 → 1, reservations 25 → 1, recipe reads 25 → 1.
- **Proposal idempotency:** 20 retries: pending proposals 20 → 1, reservations 20 → 1, context
  reads 20 → 1.
- **Observability overhead:** 2,000 handler requests with logging disabled vs enabled (console
  stubbed); reports microseconds per request so the structured logging cost can be judged against
  the request budget (~150–250 byte JSON line).

Raw measured outputs from the verified commit `7ccf2c5` are captured in the PR's `perf-audit`
job logs (`node-benchmarks` job `161046375073`, `sql-benchmarks` job `161046374752`, run
[52083771802](https://github.com/angeloalfano10-dotcom/Duolingo-but-for-food-/actions/runs/52083771802)).
Measured results from that run (superseding the earlier run `52078581049`; same conclusions):

| Benchmark (CI runner, not hosted production) | Before (legacy) | After (optimised) | Outcome |
| --- | --- | --- | --- |
| Auth cache, 500 same-token requests | 500 Auth round trips, 30.844 ms | 1 round trip, 0.839 ms | ~99.8% fewer Auth calls; ~37× faster in-process fake transport |
| Look retries, 25 same-mutation requests | 25 reservations, 25 provider calls, 25 recipe loads, 17.505 ms | 1 reservation, 1 provider call, 1 recipe load, 24 replays, 5.036 ms | ~96% fewer reservations/provider calls; ~3.5× faster |
| Proposal retries, 20 same-mutation requests | 20 reservations, 20 pending proposals, 20 context reads, 8.862 ms | 1 reservation, 1 proposal, 1 context read, 19 replays, 2.626 ms | 95% fewer writes/reservations/reads; ~3.4× faster |
| SQL idempotency, 20 retries | 20 `ai_requests` rows, 17.580 ms | 1 row, 19 replays, 3.406 ms | ~5.2× faster DB path and 20× fewer reservation rows |
| Retention, 5 × 5,000-row batches | 20,100 tick rows / 2,090,397 logical bytes; 5,050 invites; 2,020 uploads; 5,029 rate buckets; 2,021 idempotency rows | 100 tick rows / 10,397 logical bytes; 50 invites; 20 uploads; 29 rate buckets; 21 idempotency rows; 68.745 ms total | Deleted 20,000 old ticks (99.5% logical byte reduction), 5,000 old invites, 2,000 abandoned uploads, 5,000 stale buckets, 2,000 old idempotency rows; all recent/object-backed rows preserved |
| Spend-cap aggregation, 50,021 ledger rows | legacy daily+monthly ledger sums: 15.831 ms per reservation check | aggregate counter read: 1.13870 ms per check; `matches_legacy=true` (daily/monthly 5.000294 USD) | ~14× faster cap reads with 50k history; counter is O(1) in ledger size |
| Reserve + finish with 50k ledger history | legacy path also re-scanned all ledger rows per reservation | 8.039 ms average per reserve+finish pair; 50,041 ledger rows at end, 0.00 open holds | Active reserve/finish path does not scan history; hold released correctly |
| Structured logging, 2,000 handler requests | logging off: 34.823 ms, 17.41 µs/request | logging on (console stubbed): 32.301 ms, 16.15 µs/request, 2,000 JSON lines | Difference −1.26 µs/request, within measurement noise: formatting/header overhead is negligible |

### Local-stack concurrency stress and load measurements

`supabase/tests/integration/production-hardening.mjs` ran against a disposable local Supabase
stack (real Auth/PostgREST/PostgreSQL) in the `entitlements` database job (`161046374518`, run
[52083771727](https://github.com/angeloalfano10-dotcom/Duolingo-but-for-food-/actions/runs/52083771727),
and the duplicate pull-request/push entitlements run also passed). All assertions passed:

- **Concurrent idempotent claims:** 24 parallel identical `begin_ai_request_idempotent` calls
  produced exactly 1 reservation winner and 23 pending claims; `ai_cost_summary` reported 1
  request. 24 parallel replays returned the stored answer identically; `lookup_ai_idempotency`
  returned the stored response and no extra request row was inserted. Reusing the mutation id in
  another household failed with SQLSTATE `22023`.
- **Failed completion / retry:** completing a claim as `failed` stored no replayable response,
  left conservative unknown-usage exposure (`held_usd >= 0.01`), and retrying the same mutation
  reserved a new request; summary ended at 3 requests / 1 failed / 2 answered.
- **Concurrent daily cap:** 64 parallel reservations across 8 accounts with a $0.13 daily cap
  produced exactly 12 successes and 52 daily-cap `PT402` denials; zero-cost finishes restored
  spent to the prior $0.01 and freed the hold for another reservation.
- **Concurrent monthly cap:** 20 parallel reservations with a $0.04 monthly cap produced exactly 3
  successes and 17 monthly-cap `PT402` denials; zero-cost finishes restored monthly spent.
- **Concurrent reserve/finish load:** 8 workers × 12 iterations = 96 reserve+finish pairs through
  the local HTTP stack in 207.43 ms (**462.81 pairs/s**); reserve median 7.41 ms / p95 18.16 ms;
  finish median 6.35 ms / p95 16.49 ms; final open holds 0, daily/monthly spent 0.01 USD.

Hosted (non-local) Edge/Postgres concurrency and 10k-household load were not executed in this
environment; the measurements above are from GitHub-hosted CI runners and a disposable local stack.

## Correctness and safety verification added

- `supabase/tests/database/ai_request_idempotency.test.sql` (20 assertions): unknown/pending/
  completed replay, no duplicate reservation, household-scoped mutation keys, failed-claim retry,
  non-member refusal, service-role-only callers, expired pending claim reclaim after the 4-minute
  lease with the interrupted hold retained in `ai_spend_state`, invalid metering outcome rollback
  leaving the claim pending, and successful completion retry after a metering failure.
- `supabase/tests/database/ai_spend_counters.test.sql` (21 assertions): aggregate counters match
  the legacy ledger window sums after reservation, priced completion, unknown-usage completion,
  stale unfinished holds, finish-after-midnight rows, direct ledger deletion, drift recompute, and
  a backwards-clock future-bucket rebuild through `reserve_ai_request`.
- `supabase/tests/database/retention_cleanup.test.sql` (17 assertions): batch limit, each retention
  category, recent rows/uploads-with-objects preserved, invalid bounds, service-role-only caller,
  and `ai_requests` / `ai_spend_ledger` never pruned by retention.
- `supabase/functions/tests/idempotency_observability.test.mjs`: mutation-header/body parsing,
  structured log fields/no body leakage, auth cache TTL and bounded eviction, privacy-endpoint
  cache bypass observing revocation immediately, Look/proposal replay before expensive work,
  `trackAi` idempotent begin/complete/failure/pending paths, proposal meter/response storage,
  proposal creation failure finishing as failed and remaining retryable, and fail-closed limits /
  completion-failure paths.
- `supabase/tests/integration/production-hardening.mjs`: real HTTP/PostgREST concurrency checks
  for 24 simultaneous duplicate idempotent claims (1 reservation, 23 pending), 24 replayed
  responses, cross-household mutation reuse (`22023`), failed completion retry with summary
  exposure, exact daily/monthly cap enforcement under concurrent multi-account races (12/64 daily
  and 3/20 monthly with zero-cost hold release), plus the measured concurrent load benchmark.
- `app/src/data/tests/integration.test.mjs`: `LookInput.mutationId` and
  `propose({ mutationId })` forward `Idempotency-Key`, and malformed ids fail `invalid_input`.
- Existing food-safety, allergen dictionary sync, financial caps, privacy, shopping concurrency,
  local-stack and performance checks remain unchanged and are run by the existing PR workflows.

## Remaining bottlenecks and production-readiness assessment

**Ready for staging/independent QA after CI verification:** retention mechanism, request
idempotency, structured logging/correlation, bounded Auth cache, transactional spend counters and
exact dependency pins are implemented with targeted tests and rollback-safe benchmarks. They do
not change existing RPC signatures or food-safety rules; existing clients remain compatible
(idempotency fields are optional). Verified code commit `7ccf2c5` passed all 14 reported checks on
the draft PR (shared, app, Edge bundle/type-check, living recipes, entitlements handlers and both
push/PR database runs including local-stack concurrency stress, full database pgTAP + HTTP/
integration suite, and perf-audit Node/SQL benchmarks); this report update is documentation-only.
No merge, no force-push, no production configuration change, and PR #4 remains untouched.

**Remaining bottlenecks / follow-ups (not solved in this pass):**
1. **Global AI spend-cap serialization point:** the transactional counter row removes historical
   `ai_spend_ledger` scans from `reserve_ai_request`, but the single `ai_spend_state` row still
   serializes every priced reservation and finish (and their ledger trigger updates) across all
   accounts; at high AI concurrency this row remains the shared DB contention point. Sharding
   caps into buckets would require a careful multi-row financial-cap redesign and was not attempted
   here. `ai_spend_state` is derived; run `butterthumb_private.recompute_ai_spend_state(now())`
   if drift is ever suspected.
2. **Unbounded `ai_requests` and `ai_spend_ledger`:** intentionally retained for lifetime free
   allowances and audit/caps; decide legal retention/archival/partitioning before high scale.
3. **Edge Auth round trip on cold isolates:** 30 s TTL cache helps within a warm isolate only;
   cross-isolate/cold-start Auth latency remains.
4. **Look/propose provider latency and cost:** idempotency prevents duplicate spend but cannot
   reduce first-call provider latency; C7 100-photo label evaluation and provider configuration
   remain human/operator gates.
5. **Search UI pagination:** server summaries paginate, but the current app API drains all pages
   for a full catalog; an incremental screen would reduce first-paint bytes/time.
6. **Lockfile/reproducible builds:** root `package-lock.json` is committed and pins exact
   workspace dependencies with registry integrities, but CI still runs `npm install` rather than
   `npm ci`, no `deno.lock` exists for Edge Functions, and dependency-audit automation is not
   configured.
7. **Observability sink/alerting:** structured lines are emitted locally to Edge logs; wiring
   Sentry/metrics/alerts and retention for log drains is operator configuration.
8. **Hosted load/device checks:** 10k-household simulated load, max-size photo paths on hosted Edge
   limits, real provider latency/cost, RevenueCat sandbox and real iPhone offline/realtime checks
   are not provable here and remain human/operator gates.
9. **In-flight idempotency edge cases:** a completion RPC failure after provider work leaves the
   claim pending until the 4-minute lease expires (conservative hold retained in the ledger until
   the reservation is finished or operator-reconciled); a late completion for a reclaimed claim
   fails atomically with `42501` and leaves the old hold counted rather than refunding it.

**What could not be tested in this environment:** no local shell was available; the new
Node/SQL/pgTAP suites, integration stress checks and benchmarks were run through GitHub Actions on
the verified commit `7ccf2c5` (all 14 reported checks passed). No hosted
Supabase/OpenAI/RevenueCat/App Store or real-device test was performed, and no production
configuration was changed. The committed root `package-lock.json` was accepted by the `npm install`
steps in CI with exact registry integrities, but no `npm ci` job or `deno.lock` was added.
