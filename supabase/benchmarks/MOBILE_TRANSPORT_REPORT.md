# Mobile and transport performance pass

This branch starts from consolidated PR #4 (`integration/backend-consolidation` at `a3919fd`) and targets mobile data transport, caching, SQLite journaling and the local Tonight/allergen engine without touching Angelo's frontend screens or `perf/production-readiness`.

All numbers below are **measured in the GitHub Actions `perf-audit` `node-benchmarks` job** on the branch head against a detached worktree of the PR base (`a3919fd`), on Node v24.24.0 / Linux x64. They are in-process, deterministic benchmark results with simulated network delays where noted; they are **not** device, production, battery or hosted-network measurements. Mobile impact estimates are labelled as estimates.

## Measured before/after (PR base → branch)

The benchmark runs the same script against both checkouts and compares a parity hash for Tonight results. `MOBILE_BENCH_PARITY PASS` was reported on the run.

| Benchmark | Metric | Before | After | Change |
| --- | --- | ---: | ---: | ---: |
| Core Tonight engine (20 iterations) | `tonight_ms` | 182.358 | 13.769 | -92.4% |
| Core allergen matching (20 iterations) | `allergen_ms` | 83.611 | 2.156 | -97.4% |
| Core Tonight output | `tonight_hash` | `9b6761e9` | `9b6761e9` | identical |
| Photo upload (1 MiB JPEG) | request bytes | 1,397,986 | 1,048,477 | -25.0% |
| Photo upload server processing | `server_ms` | 12.762 | 7.328 | -42.6% |
| Photo import payload | total request bytes | 2,796,045 | 1,048,647 | -62.5% |
| Photo import payload | import-recipe bytes | 1,398,059 | 170 | -100.0% |
| Photo import payload | elapsed_ms | 5.448 | 3.913 | -28.2% |
| Signed photo URLs (3 reloads × 40 keys) | signing requests | 3 | 1 | -66.7% |
| Signed photo URLs | elapsed_ms | 13.119 | 3.753 | -71.4% |
| Supabase read path (3 sequential + 4 concurrent loads) | RPC calls | 7 | 2 | -71.4% |
| Supabase read path | elapsed_ms | 33.482 | 16.814 | -49.8% |
| Household bootstrap (two 15 ms queries) | elapsed_ms | 30.958 | 15.520 | -49.9% |
| Household bootstrap | peak parallel queries | 1 | 2 | +100% |
| Realtime (5 listeners, 50 events) | channels created | 5 | 1 | -80.0% |
| Realtime | listener notifications | 1,250 | 10 | -99.2% |
| Offline list (5 concurrent reads, 200 rows) | remote calls | 5 | 1 | -80.0% |
| Offline list | SQLite reads / writes | 10 / 5 | 6 / 1 | -40% / -80% |
| Offline list | elapsed_ms | 8.835 | 6.129 | -30.6% |
| Sparse journal writes (30 writes, 300 cached dishes) | writes_ms | 21.076 | 12.025 | -42.9% |
| Sparse journal writes | journal mode | delete | wal | WAL enabled |
| Cold-start data service (simulated 15 ms auth + 15 ms DB setup) | startup_ms | 33.118 | 17.583 | -46.9% |
| Cold-start data service | journal cache writes | 2 | 1 | -50.0% |

### What the benchmarks exercise

- `core_engine`: real `getTonightPicksFromState` and `detectAllergensForDish` imports with the seed catalog and a 100-ingredient synthetic recipe; parity hash confirms the same dishes, scores, missing items, reasons and allergen alerts.
- `photo_upload_transport`: real uploader request bytes and server `photoUploadHandler` invocation on a 1 MiB synthetic JPEG; cleaned bytes are identical (1,048,403 bytes).
- `photo_import_payload`: real `createSupabaseApi.importDish` photo path with a fake transport; total client-to-Edge bytes for the two calls.
- `signed_url_cache`: real `createPhotoService` with a fake delayed Storage client.
- `supabase_read_cache`: real `createSupabaseApi` with delayed fake RPC responses.
- `household_bootstrap`: real `createHouseholdService.list` with two 15 ms simulated queries.
- `realtime_subscriptions`: real `createSupabaseApi.subscribeList` with a fake channel recording listener notifications.
- `offline_list_concurrency`: real `offlineData` + `sqliteJournalStore` on Node SQLite with a delayed fake remote.
- `journal_sparse_writes`: real `sqliteJournalStore` on a temporary file database, baseline rollback journal vs branch WAL.
- `cold_start_service`: real `createDataService` with delayed auth and SQLite initialization.

Reproduce locally:

```sh
node --expose-gc supabase/benchmarks/mobile-transport.mjs .
node --expose-gc supabase/benchmarks/mobile-transport.mjs /tmp/butterthumb-mobile-baseline
node supabase/benchmarks/mobile-transport-compare.mjs /tmp/mobile-baseline.jsonl /tmp/mobile-current.jsonl
```

The `perf-audit` workflow creates the baseline worktree automatically on pull requests and runs both scripts in one job.

## Changes

### Client data and transport

- Added `app/src/data/request-cache.ts` with single-flight de-duplication, a bounded TTL cache with prefix invalidation, and bounded-concurrency mapping.
- `supabase-api.ts`: brief read-through cache for dish summaries, dish detail, versions, people and monthly cooks; single-flight for Tonight, plan, list and the cached reads; invalidation after import, cook, proposal acceptance/restore and person mutations. Realtime now opens one shared shopping-list channel per API instance, keeps it while listeners remain, and coalesces bursts into one trailing notification. Pre-created the cook transport instead of rebuilding it per save.
- `photos.ts`: signed URL cache with an expiry margin, coalesced batch signing, and fallback individual signing capped at four concurrent requests.
- `households.ts`: household and membership queries now run in parallel.
- `data-service.ts`: auth session verification now overlaps SQLite store initialization; photo uploader/photo-cache factories are awaited together; the household cache is written once with the selected household and unchanged cache writes are skipped.

### Offline and SQLite

- `offline.ts`: single-flight de-duplication for concurrent dish, catalog, Tonight, list, cook-history and version reads.
- Online list loads no longer re-read and parse the cached list; they write the fresh list and read only the queue to overlay pending ticks. Cook history writes similarly avoid re-reading the history section.
- Bounded cached dish entries (100), version histories (50) and history months (24) to stop unbounded local growth.
- `writeHouseholdCache` skips identical writes.
- SQLite journal opens in WAL mode with `synchronous=FULL` preserved; actor clearing uses one bulk delete; section reads use a simpler query path when no section filter is needed.

### Photos, image transport and imports

- Added `app/src/data/photo-wire.ts`: compact binary photo-upload bodies (`householdId\nuploadId\n` prelude + JPEG bytes) using native `Uint8Array.fromBase64` where available and an allocation-light fallback. Look requests reuse the same decoder.
- `photo-upload` and `PhotoService.uploadImage` send compact binary requests instead of base64 JSON; server `photoUploadHandler` accepts both `application/octet-stream` binary and legacy JSON while preserving metadata stripping, dimension checks, digests, rate limits, privacy and idempotent upload keys.
- `supabase-api.importDish` photo path uploads the JPEG once to `photo-upload` and sends only `{ householdId, photoKey, mediaType }` to `import-recipe`. `import-recipe` validates the household-scoped UUID object key, downloads the stored sanitized photo from the private bucket with the service client, re-strips metadata and transcribes it. Legacy `photoBase64` clients still work.

### Local Tonight and allergen engine

- `allergens.ts`: cached compiled term regexes and normalized alias lookup; cached ingredient→allergen detection; prepared per-person allergy terms before the ingredient loop. Allergen ordering, exclusions, aliases, custom text matching and display labels are preserved.
- `tonightEngine.ts`: indexes versions by id and dish, computes unchecked shopping names and lower-cased traits once, and reuses lower-cased ingredient names. Scoring arithmetic, tie ordering and reasons are unchanged (verified by the parity hash).

## Regression tests

- Core engine coverage is in `app/src/data/tests/core-performance.test.mjs`: allergen exclusions/aliases/custom terms, deterministic Tonight scoring/allergy ordering/missing items/version fallback, dishlist and allergen exclusions, seed stability and input immutability.
- `app/src/data/tests/mobile-transport.test.mjs`: binary wire formats, signed URL cache/coalescing/expiry/concurrency, parallel household bootstrap, Supabase cache/dedupe/invalidation, shared realtime channel/coalescing, offline list/cook read reduction, bounded caches, household cache skip, WAL and bulk actor delete.
- Updated `app/src/data/tests/integration.test.mjs` and `photo-upload.test.mjs` to assert compact binary upload bodies and single-upload photo imports.
- `supabase/functions/tests/photo-transport.test.mjs`: binary photo upload produces identical cleaned bytes/object key and rejects malformed preludes/non-JPEG payloads.
- `supabase/functions/import-recipe/photo.test.ts`: byte-cleaning parity and stored-photo scoped key/Blob/missing/foreign-key behavior.

Existing food-safety, privacy, offline durability, idempotency and billing logic was not weakened; the full existing pgTAP, handler, edge and app test suites are rerun in CI.

## Estimated mobile impact (not device measurements)

- **Tonight screen CPU/GC:** the Node/CI engine benchmark shows ~13× less Tonight work and ~39× less allergen-matching time with identical output. On a Hermes device this should reduce first-paint work and GC pressure, especially on low-end phones; the magnitude is an estimate, not a device profile.
- **Cold start:** parallel household queries and parallel auth/SQLite setup remove one sequential network RTT and overlap local setup with session verification. On a 100 ms RTT connection that is roughly a 100 ms estimated saving before the first cached screen; actual latency depends on network and SQLite cold open.
- **Photos and bandwidth:** a 1 MiB photo saves ~0.35 MB on the upload request and ~1.75 MB for a photo import (about 62.5% fewer bytes), reducing cellular transfer and radio wake time. Server processing is about 43% faster in the benchmark; device camera/HEIC conversion was not changed or measured.
- **Realtime/battery:** one WebSocket channel instead of one per listener and trailing coalescing cut listener callbacks from 1,250 to 10 in the 5-listener burst benchmark, reducing redundant list reloads and network wakes during multi-row updates.
- **Photo reloads:** signed URLs are reused until near expiry, so revisiting Cookbook/Dish/Cooks avoids repeated Storage signing calls and their latency.

## Remaining bottlenecks and follow-ups

1. **Frontend integration is still the largest real-device gap.** `app/src/core/store.tsx` and the screens still use local seed state; `createDataService`, image picking, HEIC/PNG conversion, resize/compression and thumbnail generation are not wired yet. Recommended follow-up: use `expo-image-manipulator` to bake orientation/resize before Look (≤2.8M base64) and upload, and cache thumbnails while preserving full-resolution bytes for vision accuracy.
2. **Device profiling not available here.** Flight-mode reconnect, Hermes CPU/memory, radio energy, iOS low-memory eviction and real Supabase latency need a TestFlight/device pass; CI numbers are synthetic Node measurements.
3. **Search pagination waterfall.** `loadDishSummaries` still drains cursor pages sequentially because the screen API requests the complete match set; exposing page-by-page results to Cookbook/search would remove that waterfall for large catalogs.
4. **Photo file eviction.** Journal cache sections are bounded, but on-disk photo files under `PhotoCache` are only cleared on sign-out/account clearing. A manifest-based cap should avoid evicting photos still referenced by queued cooks.
5. **Server-side import download trade-off.** Photo imports now download the sanitized object from Storage inside `import-recipe` instead of receiving a second client upload. This trades client bandwidth for a same-project Storage read; hosted latency and service-role egress should be measured before assuming the ratio holds in production.
6. **Realtime production behavior.** The single-channel ref-count and coalescing are covered by fake-channel tests; a real two-phone Realtime session should verify reconnect/resubscribe behavior.
7. **Bundle size and module initialization.** `lucide-react-native`, Google fonts, blur/linear-gradient and SVG remain as Angelo's screen dependencies; this pass deliberately did not modify `app/package.json`, screens or bundle composition. Splitting the local seed fixture and deferring icon/font module setup are future frontend-owned options.
8. **Remaining performance findings from earlier audits** (Look/propose idempotency keys, retention jobs, lockfile pinning, observability) are owned by `perf/production-readiness`; no overlap was merged here.

No production configuration or database schema changed on this branch.
