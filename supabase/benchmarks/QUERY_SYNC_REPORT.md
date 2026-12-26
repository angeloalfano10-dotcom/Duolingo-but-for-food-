# Query, offline sync and transport performance

Baseline is the consolidated application at `f41de5b`, which already includes PR #24's HTML, photo CPU and lookup improvements. PR #4 subsequently advanced to `f5ace16` with workflow and probe changes only. Measurements below compare the same product baseline and seed with this branch. PostgreSQL 17 Alpine ran locally on Docker with disposable Auth and Storage schema fixtures, Node 24 used native SQLite in WAL/FULL mode, and all measurements ran in the same Cloud environment. These are synthetic engineering comparisons, not production latency or TestFlight results.

## PostgreSQL

Each household had 24 cooks per dish, seven steps per recipe, an eater with an allergy and multiple preferences, and 80 ingredients in recipes used for shopping-list writes. Each RPC ran 21 times per workload under an authenticated role. The first sample was discarded. Throughput is the reciprocal of the observed mean serial latency. Different-household concurrency and lock-wait duration were not measured. C8 keeps its current household lock and reduces work inside it.

| Household dishes | Operation | Median ms before → after | p95 ms before → after | Ops/s before → after |
| ---: | --- | ---: | ---: | ---: |
| 50 | tonight | 118.14 → 10.65 | 142.37 → 13.42 | 8.1 → 90.8 |
| 50 | search-all | 49.63 → 3.25 | 77.29 → 4.07 | 18.6 → 309.3 |
| 50 | search-selective | 2.64 → 1.35 | 3.67 → 2.06 | 343.5 → 690.9 |
| 50 | list-insert | 109.50 → 59.95 | 133.06 → 72.15 | 9.0 → 16.2 |
| 50 | list-replay | 107.79 → 25.98 | 208.52 → 29.53 | 7.9 → 38.2 |
| 500 | tonight | 962.83 → 33.36 | 1089.42 → 37.88 | 1.0 → 30.1 |
| 500 | search-all | 467.17 → 14.74 | 492.17 → 17.96 | 2.2 → 53.5 |
| 500 | search-selective | 13.97 → 1.63 | 16.57 → 2.46 | 70.3 → 576.5 |
| 500 | list-insert | 121.50 → 64.24 | 140.74 → 96.40 | 8.2 → 14.2 |
| 500 | list-replay | 131.92 → 27.61 | 152.58 → 30.26 | 7.4 → 36.2 |
| 2,500 | tonight | 5231.19 → 143.38 | 5729.64 → 171.77 | 0.2 → 7.0 |
| 2,500 | search-all | 2536.58 → 49.54 | 3231.20 → 61.85 | 0.4 → 19.6 |
| 2,500 | search-selective | 115.18 → 2.24 | 293.11 → 3.23 | 6.3 → 422.2 |
| 2,500 | list-insert | 143.41 → 62.43 | 506.46 → 118.85 | 4.5 → 14.4 |
| 2,500 | list-replay | 132.21 → 25.91 | 144.90 → 32.07 | 7.6 → 37.1 |

Separate warm `EXPLAIN (ANALYZE, BUFFERS)` samples at 500 dishes showed Tonight shared hits of **60,194 → 589** and full-search hits of **38,518 → 1,206**. At 2,500 dishes the corresponding hits were **300,757 → 2,331** and **192,555 → 2,113**. The final search uses a custom plan with grouped history. An early version saved buffers but regressed large broad searches under a generic nested-loop plan. The final benchmark includes the plan fix.

A first page at 2,500 dishes returned 200 summaries in 27.5 ms in a separate EXPLAIN sample. The page's JSON rows totalled 68,600 bytes including cursors, times and photo keys. The old RPC returned all 2,500 rows in one response. The existing app API still returns the full match set when requested, so it drains the bounded pages and signs the resulting photos. For a one-page catalog with photos, the transport uses one data RPC and one batched signing call, versus search, dish photo keys, version minutes and signing before. A future incremental screen can expose results before draining the whole catalog.

Tonight stores active-recipe lexemes derived from the same title, ingredients, step text, explanations, visual cues and safety notes. Rename, import, version acceptance and restore invalidate them in the database transaction. The fallback rereads source content if the facts row is absent. If the allergen lexeme implementation changes, refresh these facts in that migration. No additive GIN index was added for Tonight because the query is ranking a household and rejects, rather than selects, allergen overlap.

## SQLite offline cook save

Forty durable saves per seeded cache. WAL bytes are the size after resetting the checkpoint before measurement. Heap is the maximum sampled Node heap in the process, not iPhone RSS. Incremental SQLite writes keep the queue atomic with its existing compare-and-swap version. Legacy journals are migrated on open.

| Cached dishes | Median ms | p95 ms | Ops/s | WAL bytes | Sampled heap bytes |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 50 | 3.32 → 1.62 | 4.93 → 2.79 | 263.53 → 497.31 | 9,665,552 → 1,120,672 | 11,626,456 → 10,577,800 |
| 500 | 23.03 → 1.94 | 35.78 → 2.54 | 42.39 → 497.00 | 92,370,432 → 1,120,672 | 25,715,272 → 13,774,968 |
| 2,500 | 125.43 → 6.39 | 272.25 → 9.27 | 7.03 → 148.22 | 460,467,712 → 1,120,672 | 131,059,240 → 28,274,624 |

## Export and wire transport

Export used fixture data and an artificial 12 ms signing round trip. Signing still sends all required requests and preserves each key's order. At most four Storage requests are in flight. The response is serialized as chunks after signing completes, which preserves the existing error behavior if Storage returns a server failure. Postgres still builds the export JSON, and the endpoint retains the signed result until it can return a successful response. Sampled Node heap increased on the large export, so this is principally a latency improvement. Small exports are roughly unchanged in the median. The small-case p95 includes a first-request warm-up sample.

| Photo keys | Median ms | p95 ms | Ops/s | Signed requests | Max in flight | Response bytes | Sampled heap delta bytes |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 13.54 → 14.04 | 101.61 → 158.40 | 46.56 → 36.28 | 1 | 1 → 1 | 27,613 | 3,820,480 → 3,848,464 |
| 1,000 | 125.50 → 39.75 | 170.39 → 43.18 | 7.66 → 24.94 | 10 | 1 → 4 | 278,273 | 1,207,448 → 1,486,560 |
| 5,000 | 645.90 → 170.33 | 693.15 → 213.09 | 1.54 → 5.77 | 50 | 1 → 4 | 1,404,673 | 5,878,600 → 6,703,728 |

The proposal fixture at a simulated 5 ms per hop fell from **7 to 5 requests**, **37.30 → 26.73 ms** median and **39.43 → 30.03 ms** p95. Its downstream response bytes were **553 → 495**. The authenticated account lookup, accounting calls, and exact-version check at save remain in the same flow.

The new binary Look request transmits the exact same JPEG bytes. A 1 MiB JPEG uses **1,398,197 → 1,048,620 bytes** in the client-to-Edge request, about a 25% reduction. At 2.1 MB it uses **2,800,093 → 2,100,044 bytes**. The legacy JSON request still works. Both formats produce identical cleaned provider bytes, with the same consent, byte cap, visual prompt and metering. These checks do not claim agreement on the outstanding 100 labelled photos.

## Reproduce

From the optimized checkout, make a detached baseline worktree at `f41de5b`. Run the same benchmark scripts against each checkout:

```sh
node supabase/benchmarks/journal-scale.mjs /path/to/checkout
node --expose-gc supabase/benchmarks/export-scale.mjs /path/to/checkout
node supabase/benchmarks/wire-scale.mjs /path/to/checkout
```

On a disposable PostgreSQL database with the consolidated Supabase migrations, run `query-scale-seed.sql` once, clone the seeded database, and apply the two performance migrations only to the second database. Run the same harness from both databases for 50, 500 and 2,500:

```sh
psql "$DISPOSABLE_DB" -v scale=500 -f supabase/benchmarks/query-scale.sql
```

Check the new `query_scale` pgTAP suite together with the existing Tonight and shopping-list suites. Run the C9 data tests, strict typecheck, and the Edge and Look tests in CI. Deploy the SQL migrations before shipping an app version that calls the new summary and snapshot RPCs.
