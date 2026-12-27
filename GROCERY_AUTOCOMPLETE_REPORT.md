# Smart grocery autocomplete — implementation and integration report

## Delivery

- **Repository / branch:** `angeloalfano10-dotcom/Duolingo-but-for-food-`, `feature/grocery-autocomplete`
- **Draft PR:** https://github.com/angeloalfano10-dotcom/Duolingo-but-for-food-/pull/10 (draft, targets `integration/backend-consolidation`, unmerged pending approval)
- **Starting commit:** `6db606ff494ac42082f87a472865a466dc4efdd3` (`angelo/integration/backend-consolidation`, verified unchanged when the branch was created)
- **Final implementation commit (CI-verified):** `0c9b340` — the final report-only documentation commit is the branch head on the PR (see the PR checks / final answer for its exact SHA).
- **Catalogue migration:** `supabase/migrations/20261226186000_grocery_autocomplete.sql` (additive after `20261226185000_ai_spend_counters.sql`)

## What was built

A complete local smart-grocery flow for the To Buy / Shopping screen:

- Locally bundled curated catalogue of **5,000+ genuinely distinct groceries and household items** with stable ids, canonical names, normalised names, aliases, singular/plural forms, regional variants, abbreviations, categories, subcategories, default units, popularity and cuisine metadata. Exact counts are printed below by the validation test.
- Deterministic local search/autocomplete with lazy index construction, zero AI calls, zero external search calls and no per-keystroke network requests.
- Natural quantity and unit parsing (`2kg potatoes`, `500g chicken breast`, `6 eggs`, `2 bottles of milk`, `1.5 litres water`, `250 ml cream`, `3 cans chopped tomatoes`, `half a kilo of onions`, `2 packs pasta`, `1 dozen eggs`, fractions, `2% milk` protection).
- Household-scoped bounded personalisation (frequently/recently purchased and repurchased items, staples fallback) applied only as a ranking boost on relevant matches.
- Immediate real shopping-list additions from the suggestion list, with keyboard kept open, field cleared, haptics, optimistic updates, duplicate merging and Undo that handles pending/offline and synced rows.
- Automatic aisle categorisation using Butterthumb's existing sections, plus custom-item keyword/remembered-category classification and a tappable section override for custom items.
- C8 backend extension (backward-compatible), C9 offline journal support and DataService/Realtime integration path.

## Files changed

Core feature modules:

- `app/src/data/grocery/types.ts`, `normalize.ts`, `catalogue-data.ts`, `catalogue.ts`, `search.ts`, `quantity.ts`, `aisles.ts`, `personalisation.ts`, `suggestions.ts`, `runtime-bridge.ts`, `index.ts`, `README.md`
- `content/grocery/PROVENANCE.md`, `content/grocery/README.md`
- `app/src/screens/list-table/GroceryAutocomplete.tsx`, `app/src/screens/ShoppingScreen.tsx`
- `app/src/core/types.ts`, `app/src/core/units.ts`, `app/src/core/store.tsx` (additive unit types/amount text, smart-add/undo actions)
- `app/src/data/supabase-api.ts`, `list-remote.ts`, `offline.ts`, `data-service.ts`, `index.ts` (transport + offline queue + port)
- `supabase/migrations/20261226186000_grocery_autocomplete.sql`, `supabase/README.md`
- `supabase/tests/database/grocery_autocomplete.test.sql`
- `app/src/data/tests/grocery-catalogue.test.mjs`, `grocery-search.test.mjs`, `grocery-quantity.test.mjs`, `grocery-shopping.test.mjs`
- `supabase/performance/grocery-autocomplete.mjs`, `.github/workflows/perf-audit.yml` (benchmark step)
- `GROCERY_AUTOCOMPLETE_REPORT.md` (this report)

## Database migration and RPC changes

`20261226186000_grocery_autocomplete.sql`:

1. **Practical units (additive):** extends the `shopping_list_contributions.unit` check with `bunch`, `can`, `tin`, `pack`, `packet`, `bottle`, `jar`, `bag`, `box`, `carton`, `punnet`, `loaf`, `head`, `dozen`, `roll`, `slice`, `sprig`. Existing recipe units and formatting behaviour are unchanged; `format_shopping_quantity` now pluralises the new units.
2. **`add_shopping_list_item`** (same function name; old 7-arg signature replaced by a 9-arg signature with optional trailing defaults, so existing named/positional calls keep working):
   - optional `item_aisle` validated against Butterthumb's allowed aisle labels and stored on new rows;
   - optional `match_names text[]` (bounded to 30 entries) normalised by C8's existing normaliser so regional aliases (aubergine/eggplant) merge atomically under the household list lock;
   - adding to a ticked item restores it to the active list;
   - item name length ≤ 120, quantity ≤ 1,000,000, same rate-limit bucket and error messages as before.
3. **`undo_shopping_list_add(household, item, mutation_id, restore_ticked default false)`:** removes the manual contribution created by one add mutation, deletes the item when no contributions remain, optionally restores a revived ticked state, replay-safe no-op, membership-checked, rate-limited.
4. **`set_shopping_list_item_amount(household, item, quantity, unit, estimated, mutation_id)`:** replaces only the manual portion of an amount (recipe contributions remain intact), idempotent by mutation id, 23505 on conflicting reuse, membership-checked, rate-limited.
5. All functions are `SECURITY DEFINER`, `set search_path = ''`, revoked from public/anon/service_role and granted to `authenticated`, with household membership assertions, bounded inputs and rate limiting. No new tables or cross-household exposure.

Existing C8/C6/C9/C10/C11 tests continue to pass; the new pgTAP suite covers units, aisle override, alias merging, distinct-product preservation, reviving ticked items, undo, amount edits, replay idempotency, bounds, outsider isolation and anon permissions.

## Catalogue

- **Distinct items / aliases / category breakdown:** produced by the validation test and benchmark output — see measured results below.
- **Source and licensing:** original curated editorial compilation (`app/src/data/grocery/catalogue-data.ts`), distributed with the repository. No proprietary supermarket database, branded near-duplicate catalogue or share-alike ODbL dataset is embedded. Details and update process: `content/grocery/PROVENANCE.md` and `content/grocery/README.md`.
- **Coverage:** all requested areas — produce (fruit, vegetables, fresh herbs), meat/poultry/game, seafood, dairy/eggs, bakery, rice/grains/pasta/noodles, beans/legumes/pulses, herbs/spices/seasonings, oils/vinegars/sauces/condiments, baking, nuts/seeds, breakfast, snacks/confectionery, canned/preserved, frozen, plant-based, drinks/teas/coffees, international/speciality foods (Mediterranean, Middle Eastern, African, Latin American, East/South-East Asian, South Asian, European/Eastern European), cleaning supplies, kitchen consumables, toiletries and household essentials.
- **Distinctions preserved:** whole milk vs oat milk, fresh tomato vs canned tomatoes, coriander vs ground coriander vs coriander seeds, chicken breast vs thigh, smoked vs unsmoked paprika, peanut vs almond, sesame vs sunflower seeds, wheat/wholemeal vs almond flour, regular vs gluten-free pasta, cream types, etc. Aliases/plurals/spellings are metadata, never counted as separate items.
- **Metadata:** stable `grocery:<slug>` ids derived from the canonical normalised name, canonical display name, normalised search name, aliases, singular/plural forms, regional variants, common abbreviations, category/subcategory, curated default unit, popularity 0–100 and optional cuisine tag.

## Search algorithm and ranking

- **Index:** built once lazily on first search (`warmGrocerySearchIndex` can force it). Sorted vocabulary for binary-search prefix ranges, token→item posting lists (canonical and alias forms), singular/plural token variants, length-bucketed vocabulary for bounded Damerau–Levenshtein fuzzy candidates, partial-word fallback and a 64-entry bounded query cache. No per-keystroke full-catalogue scan.
- **Matching:** accent/punctuation-normalised exact canonical/alias whole matches, token prefix matches, multi-word all-token matching, word-order tolerant phrase scoring, partial-word matches for ≥4 characters, and Damerau–Levenshtein fuzzy matching (distance 1 for 4 chars, up to 2 for ≥5) only when a term has no exact/prefix/partial match. Short queries (1–3 chars) avoid aggressive fuzzy matching.
- **Ranking (deterministic):** exact canonical > exact alias > token exact/prefix multi-word > partial > fuzzy, with phrase/word-order bonuses, a penalty for alias-only/long-name matches, then bounded personalisation boost (max 28 points), curated popularity (max ~12 points), normalised name and stable id as final tie-breakers. Personalisation is applied only to matched items, so an unrelated frequent item cannot outrank a clear match.
- **Quantity-aware results:** each suggestion carries the parsed quantity/unit/display and existing-list merge preview.

## UI and interaction

- `GroceryAutocomplete` sits in the existing add-item position of `ShoppingScreen` (same row height, plus-circle, Geist typography, tokens/theme colours, no cards/dividers).
- Before typing: a compact "Suggested for your kitchen" chip row from household history/staples; on focus/typing: a suggestion list directly beneath the field with primary item name (matched ranges highlighted), subtle aisle/list-merge secondary text, add/check indicators and a custom-item row when appropriate.
- Tapping a suggestion immediately adds/merges/restores on the real list (local store now, or DataService port when wired), clears the search field, refocuses the input to keep the keyboard open and shows the existing Undo bar with a specific message. Hardware-keyboard Arrow/Enter navigation, accessibility labels/hints/states, dynamic text scaling and 44pt+ touch targets are included.
- Custom items show lightweight classification with a tappable section chip to change and remember the category. Empty, no-result, loading (port mode), offline and error states are handled; no confirmation dialogs or full-screen modals.

## Personalisation, privacy and isolation

- Bounded store: max 120 history entries and 80 remembered categories per `(actorId, householdId)`; only catalogue id, name, counts and timestamps are stored; no personal information, analytics or cloud tracking.
- Key format `butterthumb_grocery_personal_v1:<actor>:<household>` isolates households and accounts. `recordAdd`, `recordChecked`, `boosts`, `historySuggestions`, `setCustomCategory`, `clear`, and `clearGroceryPersonalisationActor` are covered by tests. `DataService.signOut` and `DataService.deleteAccount` clear the actor's scopes; the C9 account clearing continues to remove journals/photos.
- Default storage uses `localStorage` when available with an in-memory fallback (matching `app/src/core/storage.ts`). Native persistence should inject an AsyncStorage-backed adapter (seam documented in `app/src/data/grocery/README.md`).
- Suggestions never assert allergy safety; food-safety screening stays with the existing C4/C6 allergen dictionary and reminders.

## Actual item addition, duplicate handling and synchronisation

- **Local store path (currently active in the app):** `addSmartShoppingItem` resolves the canonical catalogue item and existing list row by catalogue id, aliases and normalised name; merges compatible quantities into a contribution-style amount string (`combineAmountText`), revives checked rows, creates new rows in the correct aisle, returns a previous-row snapshot for exact undo, and updates the real `shoppingItems` state immediately. `setShoppingItemAmount` supports amount edits.
- **DataService path (production integration ready):** `createDataServiceGroceryPort(data)` / `setGroceryDataService(data)`; `ShoppingScreen` automatically uses `getGroceryListPort()` if present. It reads `data.api.list()`, subscribes to the existing single shared C8 Realtime channel through `data.subscribeList`, and calls `data.addGroceryItem`, `data.undoGroceryItemAdd`, `data.setGroceryItemAmount`, `data.api.tickItem`, `data.api.addDishToList`.
- **Offline/C9:** `offlineData` queues `list-add`, `list-undo` and `list-edit` entries in the same per-household SQLite journal with durable mutation IDs, retry/backoff, session/account guards and sparse section writes. `api.list()` overlays pending operations on the cached/fresh list; after a pending add syncs, queued ticks/undos/edits are remapped from the optimistic id to the real item id and revision. Fresh-tap and sync paths use the same idempotent RPCs; reconnect replays reuse the same mutation id and never double-add. Realtime continues to use the existing shared channel and coalescing, with no new polling or channels.
- **Duplicate prevention concurrency:** same canonical name merges via the household list lock + existing unique `(household_id, normalized_name)` constraint; alias/regional merges use the new atomic `match_names` lookup under the same lock. Undo removes exactly the contribution created by one mutation.

## Measured results (Node measurements)

> All figures below are in-process Node v24 measurements from GitHub Actions, not Hermes/iPhone device measurements. Real-device latency/memory checks remain a recommended acceptance test.

Measured by `supabase/performance/grocery-autocomplete.mjs` in the `node-benchmarks` job:

- **Distinct catalogue items:** 5,285
- **Alias entries (metadata, not items):** 4,656
- **Category breakdown:** produce 553, meat_poultry 164, seafood 241, dairy_eggs 559, bakery 279, grains_pasta 261, beans_legumes 100, herbs_spices 216, oils_sauces 280, baking 125, nuts_seeds 67, breakfast 85, snacks 243, canned 158, frozen 257, plant_based 116, drinks 319, international 494, cleaning 351, kitchen_consumables 73, toiletries_household 344.
- **Duplicates / near-duplicates:** 0 / 0 (after merging spelling variants and explicitly allowlisting genuinely distinct one-edit pairs: goat/oat yoghurt, Munster/Muenster, rapeseed/grapeseed oil, tortellini/tortelloni, vitamin C/D tablets, AA/AAA batteries).
- **Catalogue source size:** 114,707 bytes raw, 40,385 bytes gzip (the TS source including editorial comments and builder).
- **Index build (cold lazy init):** 223 ms on the final Node v24 CI runner (139 ms on the previous run); vocabulary 5,208 tokens, 15,897 item postings; measured heap delta after initialisation ~9.27 MB (in-process Node; no Hermes claim).
- **Warm search latency (ms, 1,500 representative queries):** p50 0.012, p95 0.040, p99 0.315; max 4.050.
  - Prefix queries: p50 0.012 / p95 0.045 / p99 2.192.
  - Alias queries: p50 0.008 / p95 0.034 / p99 0.207.
  - Partial-word queries: p50 0.012 / p95 0.023 / p99 0.347.
  - Fuzzy worst case (`chikn`, `avocdo`, `chickeen`, `tomatos`, `yogrt`, `xxxyyy`): p50 0.013 / p95 0.023 / p99 1.685.
  - Suggestion facade (search + existing match + personalisation): p50 0.029 / p95 0.069; personalised empty-query suggestions: p50 0.016 / p95 0.045.
  - Personalisation ranking overhead: +0.004 ms at p95.
  - Rapid typing sequence (300 keystrokes): 9.78 ms total, 0.033 ms average per keystroke.
  - Measured search throughput: ~98,000 queries/s in-process on that runner.
- **Target:** warm p95 < 10 ms — met (p95 0.040 ms). No AI or external search calls; no per-keystroke network requests.
- **Test-suite measurements (`grocery-search.test.mjs`):** p50 0.014 ms, p95 0.035 ms, p99 0.091 ms across 1,440 runs; index build 113 ms; heap delta ~3.63 MB in that process.

## Tests and CI

Final CI run on implementation commit `0c9b340` (GitHub Actions, draft PR #10):

- **Passed (9 checks):** `shared`, `app` (Expo TypeScript typecheck), `edge` (Deno checks/tests), `c4` (living-recipe evaluation), `handlers`, `tests` (C9 offline/data suite: **107 passed, 0 failed, 2 local-stack tests skipped without a stack**), `database` (clean migrations through `20261226186000_grocery_autocomplete.sql`, **all 24 pgTAP files / 712 assertions including the new 37-assertion grocery suite**, all HTTP/Edge integration checks, and real local-stack `local-stack.test.mjs` **2/2 passed**), the second `database` job (entitlements + production-hardening integration: 102 entitlements pgTAP assertions and all concurrency checks passed), and `node-benchmarks` (including the new grocery benchmark).
- **Infrastructure failure (not a code failure):** `sql-benchmarks` could not start its local Supabase stack on the runner because host port **54322 was already in use** (`failed to bind host port 0.0.0.0:54322/tcp: address already in use`); the migration from-scratch check passed in the two `database` jobs. No SQL benchmark result from that job is claimed here.
- **Local-stack coverage:** the database job ran the real local Supabase stack with the new migration applied cleanly and passed `local-stack.test.mjs` 2/2 (plus shopping-list/Tonight/privacy/import Edge checks).
- **Not available in this environment:** iOS simulator/device build, screenshots or recordings, Hermes performance measurements and VoiceOver/keyboard device checks. No claims are made for those.

Test coverage added:

- **Catalogue:** ≥5,000 distinct count, stable unique ids, deterministic rebuild, valid category/aisle/unit/popularity metadata, alias normalisation, zero duplicates/near-duplicates, regional alias canonicalisation, allergen/cooking distinction preservation, international cuisine coverage, provenance/licence checks, synthetic duplicate detection.
- **Search:** all required examples, exact/prefix/partial/multi-word/alias/regional/accent/abbreviation/plural/word-order/typo/transposition/missing-repeat character cases, short/empty/malformed inputs, deterministic ranking, personalisation boost behaviour, quantity-aware results, existing-list duplicate/merge detection, custom classification and category memory, warm-latency benchmark (p95 target < 10 ms), rapid typing, index/catalogue size reports.
- **Quantity:** metric/imperial/counts/packs/containers, decimals/fractions/mixed numbers, natural language (`half a kilo of onions`, `1 dozen eggs`, `half a dozen`), `2% milk`/`7-up`/`2-in-1`/`7 grain bread` product-number protection, invalid/negative/zero/excessive quantities, amount merging and incompatible units.
- **Shopping/offline:** offline add persists across reconstruction, retry reuses mutation id, undo pending and synced adds, revive + undo restoring ticked state, offline amount edits, ticking a pending addition after add sync, household/account isolation, blocked rejected mutation retention, `listRemote` RPC arguments/snapshots, DataService port mapping, aisle conventions.
- **Database:** new pgTAP suite for units, alias/aisle merging, revive, undo, amount edit, idempotency, bounds, isolation and permissions; all existing pgTAP suites and clean migrations still run.

## Remaining limitations and frontend integration dependencies

1. **Angelo's global DataService wiring is still pending.** The revamped app currently runs on `ButterthumbProvider`/local seed state with no Auth/DataService provider, no Supabase/SQLite/AsyncStorage packages in `app/package.json` and no sign-in screen. This feature works immediately against the local shopping list on device and exposes the production-compatible DataService port. To use the hosted C8 list, add the dependencies and `createDataService` per `app/src/data/README.md`, then call `setGroceryDataService(data)` after creation and `setGroceryDataService(null)` on dispose/sign-out. Pass actor/household ids to `ShoppingScreen` (or set them from the service) for personalisation scoping.
2. **Native persistence of personalisation** uses the same localStorage/memory fallback as the existing app storage; once AsyncStorage/Expo SQLite is wired, inject an adapter into `createPersonalisationStore` and call the clearing helpers on sign-out/deletion (or move the data into the C9 journal scope).
3. **Native UI verification** (iOS keyboard staying open across taps, haptics, Dynamic Type, VoiceOver, dark/light theme, performance on Hermes) has not been run on a simulator or device from this environment; no screenshots/recordings are available. Recommended real-device checks are listed below.
4. **C8 API expects migrations deployed before new clients.** Apply `20261226186000_grocery_autocomplete.sql` before building an app that sends `item_aisle`, `match_names`, undo or amount-edit RPCs. Older clients remain compatible.
5. **Existing C8 limitation:** there is no delete-list-item RPC; "clear ticked" in port mode remains a local visual hide (unchanged from before). Undo of an add is supported; undo of an arbitrary manual amount edit is implemented as a new edit (the UI currently exposes re-adding quantities, not an edit field).
6. **No AI spending, subscriptions, analytics or new infrastructure added.**

## Consolidation instructions

1. Review and approve the draft PR; do not merge without approval.
2. Apply migrations in lexical order through `20261226186000_grocery_autocomplete.sql` before deploying updated clients/Edge functions.
3. Keep the existing C8/C9 wiring; merge conflicts (if any) should preserve the new optional parameters and functions while keeping existing signatures/behaviour.
4. Have Angelo review the frontend changes in `app/src/core/*`, `app/src/screens/ShoppingScreen.tsx` and `app/src/screens/list-table/GroceryAutocomplete.tsx` (design-system consistency, native storage wiring, DataService provider).

## Recommended real-device acceptance tests

- iPhone build: open Shopping/To Buy, type partial terms and a quantity, confirm suggestions appear without network calls, tap several suggestions consecutively and verify the keyboard never dismisses, items land in the correct aisles, and Undo restores the exact previous state.
- Duplicate/merge: add aubergine then type eggplant; add 6 eggs then 6 more; tick an item then add it again; confirm single-row behaviour and Undo.
- Flight mode: search the full catalogue, add/edit/tick/undo groceries offline, kill and relaunch the app, confirm items persist, then reconnect and confirm sync with no duplicates and Realtime updates on a second phone.
- Household/account isolation: switch between two households and confirm personalised suggestions differ and do not leak; sign out and delete an account and confirm local personalisation/journals/photos clear.
- Hermes/device performance: measure cold index init, warm keystroke latency (p95 target < 10 ms), memory after first search and typing responsiveness on the oldest supported iPhone; verify catalogue bundle/startup impact.
- Accessibility: VoiceOver labels, Dynamic Type at largest sizes, 44pt touch targets, reduced motion and dark/light theme on the suggestion panel.
- Backend: verify new RPCs against hosted Supabase after applying migrations, including concurrent household additions and undo retries.
