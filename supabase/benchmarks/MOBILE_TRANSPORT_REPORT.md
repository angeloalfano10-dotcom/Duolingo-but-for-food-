# Mobile and transport performance pass

This branch starts from consolidated PR #4 (`integration/backend-consolidation` at `a3919fd`) and targets mobile data transport, caching, SQLite journaling, on-disk photo caching and the local Tonight/allergen engine without touching Angelo's frontend screens or `perf/production-readiness`. A final correctness/audit pass added bounded photo eviction, cache lifetime/invalidation hardening and PR #6 compatibility checks.

All numbers below are **measured in the GitHub Actions `perf-audit` `node-benchmarks` job** on the final code commit `be3dca2` against a detached worktree of the PR base (`a3919fd`), on Node v24.24.0 / Linux x64. They are in-process, deterministic benchmark results with simulated network delays where noted; they are **not** device, production, battery or hosted-network measurements. Mobile impact estimates are labelled as estimates.

## Measured before/after (PR base → branch)

The benchmark runs the same script against both checkouts and compares a parity hash for Tonight results. `MOBILE_BENCH_PARITY PASS` was reported on the run.

| Benchmark | Metric | Before | After | Change |
| --- | --- | ---: | ---: | ---: |
| Core Tonight engine (20 iterations) | `tonight_ms` | 219.565 | 19.162 | -91.3% |
| Core allergen matching (20 iterations) | `allergen_ms` | 90.444 | 3.898 | -95.7% |
| Core Tonight output | `tonight_hash` | `9b6761e9` | `9b6761e9` | identical |
| Photo upload (1 MiB JPEG) | request bytes | 1,397,986 | 1,048,477 | -25.0% |
| Photo upload server processing | `server_ms` | 12.011 | 8.862 | -26.2% |
| Photo import payload | total request bytes | 2,796,045 | 1,048,647 | -62.5% |
| Photo import payload | import-recipe bytes | 1,398,059 | 170 | -100.0% |
| Photo import payload | elapsed_ms | 6.868 | 2.648 | -61.4% |
| Signed photo URLs (3 reloads × 40 keys) | signing requests | 3 | 1 | -66.7% |
| Signed photo URLs | elapsed_ms | 12.834 | 4.976 | -61.2% |
| Supabase read path (3 sequential + 4 concurrent loads) | RPC calls | 7 | 2 | -71.4% |
| Supabase read path | elapsed_ms | 33.305 | 16.700 | -49.9% |
| Household bootstrap (two 15 ms queries) | elapsed_ms | 30.895 | 15.586 | -49.6% |
| Household bootstrap | peak parallel queries | 1 | 2 | +100% |
| Realtime (5 listeners, 50 events) | channels created | 5 | 1 | -80.0% |
| Realtime | listener notifications | 1,250 | 10 | -99.2% |
| Offline list (5 concurrent reads, 200 rows) | remote calls | 5 | 1 | -80.0% |
| Offline list | SQLite reads / writes | 10 / 5 | 6 / 1 | -40% / -80% |
| Offline list | elapsed_ms | 9.568 | 6.436 | -32.7% |
| Sparse journal writes (30 writes, 300 cached dishes) | writes_ms | 40.482 | 56.497 | +39.6%* |
| Sparse journal writes | journal mode | delete | wal | WAL enabled |
| Cold-start data service (simulated 15 ms auth + 15 ms DB setup) | startup_ms | 33.408 | 17.983 | -46.2% |
| Cold-start data service | journal cache writes | 2 | 1 | -50.0% |
| Photo cache eviction (120 × 8 KiB persists, cap 30 files) | stored_files | 120 | 30 | -75.0% |
| Photo cache eviction | stored_bytes | 983,040 | 245,760 | -75.0% |
| Photo cache eviction | protected_files_kept | 3 | 3 | unchanged |
| Photo cache eviction | persist_ms | 0.836 | 15.966 | +1,809.8%* |
| Photo cache eviction | manifest_writes | 0 | 120 | bounded LRU cost |

\* **Run-to-run variance and trade-offs:** Shared GitHub runners vary significantly. An earlier `perf-audit` run at `ce0058e` measured Tonight `182.358 → 13.769 ms`, allergen `83.611 → 2.156 ms`, and sparse journal writes `21.076 → 12.025 ms`; this final run measured the values above, including a slower SQLite write result for the unchanged WAL journal implementation. WAL remains for read concurrency and avoiding rollback-journal rewrites, but its throughput advantage must be validated on device. The photo-cache benchmark shows the expected cost of durable LRU metadata on every persist (~0.13 ms per persist in Node here) in exchange for bounded disk use: 75% fewer stored files/bytes with all protected photos kept.

### What the benchmarks exercise

- `core_engine`: real `getTonightPicksFromState` and `detectAllergensForDish` imports with the seed catalog and a 100-ingredient synthetic recipe; parity hash confirms the same dishes, scores, missing items, reasons and allergen alerts.
- `photo_upload_transport`: real uploader request bytes and server `photoUploadHandler` invocation on a 1 MiB synthetic JPEG; cleaned bytes are identical (1,048,403 bytes).
- `photo_cache_eviction`: real `createPhotoCache.persist` with 120 synthetic 8 KiB photos, `maxFiles: 30`, three protected photos and an in-memory FileSystem adapter; baseline stores all 120 files, branch evicts LRU unprotected files to 30 while keeping the protected three and writing the durable manifest.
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

- Added `app/src/data/request-cache.ts` with single-flight de-duplication, a bounded TTL cache with prefix invalidation, and bounded-concurrency mapping. `BoundedCache` now normalizes non-finite/zero TTLs and limits, `SingleFlight.clear()` releases pending references on disposal, and `mapWithConcurrency` sanitizes non-finite limits.
- `supabase-api.ts`: brief read-through cache for dish summaries, dish detail, versions, people and monthly cooks; single-flight for Tonight, plan, list and cached reads. A query epoch prevents an in-flight read that started before a mutation from caching a stale response, and new callers after invalidation do not join that stale single-flight. Transport epoch keys apply the same rule to Tonight/list/plan. Invalidation runs after import, cook, proposal acceptance/restore and person mutations. Realtime opens one shared shopping-list channel per API instance, keeps it while listeners remain, coalesces bursts into one trailing notification, arms the timer before the leading notification (no overlapping timers), and ignores callbacks from replaced channels. `dispose()` clears read/signed URL caches, closes the channel and cancels timers; `data-service` calls it on sign-out, disposal, account switch and completed account deletion.
- `photos.ts`: signed URL cache with a sanitized expiry (invalid/zero/negative seconds fall back to 900 s), 20%/max-60 s safety margin, bounded entries, coalesced batch signing, and fallback individual signing capped at four concurrent requests. `clearCache()` increments a cache epoch so a signing request started before sign-out cannot repopulate the cache. `uploadUri` can retain the local photo for the full upload through `retainPhoto`.
- `photo-upload.ts`: compact binary upload body (`householdId\nuploadId\n` + JPEG bytes), optional `retain` lease held for the entire upload and released on success or failure.
- `households.ts`: household and membership queries run in parallel.
- `data-service.ts`: auth session verification overlaps SQLite store initialization; photo uploader/photo-cache factories are awaited together; the photo service retains local photos during uploads via the offline cache; the household cache is written once with the selected household and unchanged cache writes are skipped.

### Offline, SQLite and bounded photo cache

- `photo-cache.ts`: added a durable per-household LRU manifest and configurable `maxFiles` (default 200) / `maxBytes` (default 64 MiB) eviction. Limits are enforced after persist and on `prune()`. `readBase64`, re-persisting an already cached photo, and new photos refresh LRU order. Eviction **strictly protects**:
  - photos referenced by pending offline mutations and receipts/history, via `offlineData`'s live provider that reads the journal queue/receipts/history;
  - photos held by `retain()` leases, used by offline `saveCook` while the queue write is in progress, `PhotoService.uploadUri` during uploads, and `createPhotoUploader` when wired;
  - explicit `setProtectedUris()` entries.
  If the protection provider fails, eviction is skipped conservatively rather than deleting a possibly referenced photo. `expoPhotoFiles` implements optional `list`/`stat` through legacy `readDirectoryAsync`/`getInfoAsync`; adapters without them still enforce limits from the manifest, and a directory listing (when available) reconciles missing/stray files. Photos are stored only inside the actor/household scope; `clear()` removes one scope and `clearActor()` removes all households for one account without touching others.
- `offline.ts`: single-flight de-duplication for concurrent dish, catalog, Tonight, list, cook-history and version reads; the photo protection provider is registered per session and cleared on dispose; pending cook photos are retained around the queue write. Online list loads no longer re-read and parse the cached list; they write the fresh list and read only the queue to overlay pending ticks. Cook history writes similarly avoid re-reading the history section. Bounded cached dish entries (100), version histories (50) and history months (24). `writeHouseholdCache` skips identical writes. SQLite journal opens in WAL mode with `synchronous=FULL` preserved; actor clearing uses one bulk delete; section reads use a simpler query path when no section filter is needed.
- `runtime.ts` / `data-service.ts` sign-out and account deletion clear journals, photo scopes and caches; `SupabaseApi.dispose` closes the shared realtime channel.

### Photos, image transport and imports

- Added `app/src/data/photo-wire.ts`: compact binary photo-upload bodies using native `Uint8Array.fromBase64` where available and an allocation-light fallback; also a portable base64 encoder for the photo manifest. Look requests reuse the same decoder.
- `photo-upload` and `PhotoService.uploadImage` send compact binary requests instead of base64 JSON; server `photoUploadHandler` accepts both `application/octet-stream` binary and legacy JSON while preserving metadata stripping, dimension checks, digests, rate limits, privacy and idempotent upload keys. Privacy handlers pass `{ bypassCache: true }` to `db.authenticate`, matching PR #6.
- `supabase-api.importDish` photo path uploads the JPEG once to `photo-upload` and sends only `{ householdId, photoKey, mediaType }` to `import-recipe`. `import-recipe` validates that any supplied `photoKey` is a UUID-scoped object key in the authorized household before reading a source, provider setup or download; membership is still checked first and before mutation replay. It downloads the stored sanitized photo from the private bucket with the service client, re-strips metadata and transcribes it. Legacy `photoBase64` clients still work.

### Local Tonight and allergen engine

- `allergens.ts`: cached compiled term regexes and normalized alias lookup; cached ingredient→allergen detection; prepared per-person allergy terms before the ingredient loop. Both caches are capped at 4096 entries with oldest-entry eviction; allergen ordering, exclusions, aliases, custom text matching and display labels are preserved and covered by a cache-eviction regression test.
- `tonightEngine.ts`: indexes versions by id and dish, computes unchecked shopping names and lower-cased traits once, and reuses lower-cased ingredient names. Scoring arithmetic, tie ordering and reasons are unchanged (verified by the parity hash).

## Regression tests

- New `app/src/data/tests/photo-cache-eviction.test.mjs`: LRU eviction by file count and byte limit, manifest-backed LRU order across cache instances, protected photos kept while over limits, conservative no-eviction when the protection provider throws, minimal adapters without list/stat, pending offline cook/receipt protection, in-flight upload leases and release, scope isolation and actor clearing.
- `app/src/data/tests/mobile-transport.test.mjs`: binary wire formats, signed URL cache/coalescing/expiry/bounds/in-flight clear, parallel household bootstrap, Supabase cache/dedupe/invalidation, stale in-flight response after mutation invalidation, shared realtime channel/coalescing across timer boundaries and resubscription/stale callbacks, `SupabaseApi.dispose()`, offline list/cook read reduction, bounded caches, household cache skip, WAL and bulk actor delete.
- `app/src/data/tests/core-performance.test.mjs`: allergen exclusions/aliases/custom terms, deterministic Tonight scoring/allergy ordering/missing items/version fallback, seed stability, input immutability, and >4096-entry cache eviction preserving food-safety results.
- Updated `app/src/data/tests/integration.test.mjs`, `photo-upload.test.mjs` and `support.mjs` for compact binary uploads, uploader retain lease and photo adapter list/stat.
- `supabase/functions/tests/photo-transport.test.mjs`: binary photo upload parity/malformed payloads and source-order checks that stored-photo import verifies membership, replay, household-scoped key and provider order before storage download.
- `supabase/functions/import-recipe/photo.test.ts`: byte-cleaning parity, stored-photo scoped key/Blob/missing/foreign-key behavior and household-key validation.
- `supabase/tests/integration/edge-import-recipe.mjs`: local-stack checks for foreign/malformed photo keys and non-member rejection before download.

Existing food-safety, privacy, offline durability, idempotency and billing logic was not weakened; the full existing pgTAP, handler, edge and app test suites are rerun in CI. On commit `be3dca2` all 12 checks passed (including 70/70 app/data tests with 2 local-stack skips, edge Deno tests, handlers, app typecheck, shared tests, node/sql benchmarks and database suites).

## PR #6 compatibility and consolidation instructions

PR #6 (`perf/production-readiness` at `06bc6a6`) is **not merged** into this branch. A local trial merge of `origin/perf/production-readiness` into `perf/mobile-and-transport` at `be3dca2` completed with **no conflicts** (merge commit was discarded so this branch stays unmerged). Overlapping areas are coordinated as follows:

- **Shared transport:** `invokeFunction` accepts the optional fourth `headers` argument exactly as PR #6 expects and forwards it to `functions.invoke`; PR #6's `Idempotency-Key` calls for Look/propose continue to work after merge.
- **Authentication/privacy:** `photoUploadHandler`, `accountDeleteHandler` and `accountExportHandler` pass `{ bypassCache: true }` to `db.authenticate`, identical to PR #6, so those lines merge cleanly and preserve the bypass behavior.
- **Idempotency:** PR #6's `LookInput`/`propose` `mutationId` forwarding in `supabase-api.ts` and `offline.ts` `propose` change auto-merged without conflict. After consolidation, keep both: PR #6's `mutationId` forwarding and this branch's query/transport epochs, `photoKey` protection and `dispose()` cache cleanup.
- **Import Edge Function:** our stored-photo validation/reader changes sit before the metering/provider block and do not touch PR #6's `observe`/`logEvent`/CORS/npm-pin hunks; both apply together. Keep our early `isHouseholdPhotoKey` check before `OPENAI_API_KEY` and storage download, plus PR #6's observability wrapper and `idempotency-key, x-request-id` CORS headers.
- **CI workflow:** the mobile benchmark step now sits immediately after the build step in `node-benchmarks`, before PR #6's `production-readiness.mjs` step after `wire-scale.mjs` and its `sql-benchmarks` addition. Both changes insert in one job without sharing hunk lines.
- **Tests:** PR #6's `fake-supabase.mjs` header capture and `integration.test.mjs` mutationId tests are in separate regions from this branch's binary photo expectations and merge cleanly.

Consolidation order recommendation: merge PR #6 at `06bc6a6` (or its updated head) into `integration/backend-consolidation` (or merge both PRs in either order), then re-run the full checks; no conflict resolution should be required beyond re-running tests/benchmarks and checking the combined Edge Function bundle and local-stack `edge-import-recipe.mjs`.

## Estimated mobile impact (not device measurements)

- **Tonight screen CPU/GC:** the Node/CI engine benchmark shows ~11× less Tonight work and ~23× less allergen-matching time with identical output. On a Hermes device this should reduce first-paint work and GC pressure, especially on low-end phones; the magnitude is an estimate, not a device profile.
- **Cold start:** parallel household queries and parallel auth/SQLite setup remove one sequential network RTT and overlap local setup with session verification. On a 100 ms RTT connection that is roughly a 100 ms estimated saving before the first cached screen; actual latency depends on network and SQLite cold open.
- **Photos and bandwidth:** a 1 MiB photo saves ~0.35 MB on the upload request and ~1.75 MB for a photo import (about 62.5% fewer bytes), reducing cellular transfer and radio wake time. Server processing is about 26% faster in this benchmark run; device camera/HEIC conversion was not changed or measured.
- **Realtime/battery:** one WebSocket channel instead of one per listener and trailing coalescing cut listener callbacks from 1,250 to 10 in the 5-listener burst benchmark, reducing redundant list reloads and network wakes during multi-row updates.
- **Photo reloads and disk use:** signed URLs are reused until near expiry, so revisiting Cookbook/Dish/Cooks avoids repeated Storage signing calls and their latency. Bounded LRU eviction caps local photo storage (75% fewer files/bytes in the 120-photo benchmark) while protecting pending cooks, receipts and active uploads.
- **Storage isolation:** query caches, signed URL caches, realtime channels and photo manifests are per account/household and cleared on sign-out/account deletion, preventing stale cross-account data and unbounded memory/disk growth.

## Remaining bottlenecks and follow-ups

1. **Frontend integration is still the largest real-device gap.** `app/src/core/store.tsx` and the screens still use local seed state; `createDataService`, image picking, HEIC/PNG conversion, resize/compression and thumbnail generation are not wired yet. Recommended follow-up: use `expo-image-manipulator` to bake orientation/resize before Look (≤2.8M base64) and upload, and cache thumbnails while preserving full-resolution bytes for vision accuracy.
2. **Device profiling not available here.** Flight-mode reconnect, Hermes CPU/memory, radio energy, iOS low-memory eviction, SQLite WAL write variance and real Supabase latency need a TestFlight/device pass; CI numbers are synthetic Node measurements.
3. **Search pagination waterfall.** `loadDishSummaries` still drains cursor pages sequentially because the screen API requests the complete match set; exposing page-by-page results to Cookbook/search would remove that waterfall for large catalogs.
4. **Photo manifest write frequency.** Bounded eviction now works, but `PhotoCache` writes its manifest on every persist/read-touch. If device profiling shows this is significant for large photo batches, batch/throttle manifest flushes while preserving the journal-protection provider and LRU guarantees; also expose `maxFiles`/`maxBytes` in the app wiring to match the device's storage budget.
5. **Server-side import download trade-off.** Photo imports now download the sanitized object from Storage inside `import-recipe` instead of receiving a second client upload. This trades client bandwidth for a same-project Storage read; hosted latency and service-role egress should be measured before assuming the ratio holds in production.
6. **Realtime production behavior.** The single-channel ref-count, stale-channel guard and coalescing are covered by fake-channel tests; a real two-phone Realtime session should verify reconnect/resubscribe behavior.
7. **Bundle size and module initialization.** `lucide-react-native`, Google fonts, blur/linear-gradient and SVG remain as Angelo's screen dependencies; this pass deliberately did not modify `app/package.json`, screens or bundle composition. Splitting the local seed fixture and deferring icon/font module setup are future frontend-owned options.
8. **PR #6 remaining production items** (Look/propose idempotency, retention jobs, lockfile pinning, observability) are owned by `perf/production-readiness`; they are compatible and ready to consolidate as above.

No production configuration, database schema or frontend screens changed on this branch.
