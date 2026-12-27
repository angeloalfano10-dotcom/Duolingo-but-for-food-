# Smart grocery autocomplete (`app/src/data/grocery`)

Local, deterministic grocery autocomplete, natural quantity parsing, household personalisation,
duplicate detection and optimistic shopping-list additions. Zero AI calls, zero external search
calls, no network request per keystroke.

## Modules

| File | Purpose |
|---|---|
| `catalogue-data.ts` | Curated source + deterministic builder for the bundled catalogue (5,000+ distinct items). Original editorial data; see `content/grocery/PROVENANCE.md`. |
| `catalogue.ts` | Lazy lookup maps, exact/alias/regional/plural resolution and validation (`validateCatalogue`). |
| `normalize.ts` | Accent/punctuation normalisation, singular/plural helpers, Damerau-Levenshtein distance, stable hashing. |
| `search.ts` | Lazy search index and deterministic ranking. Sorted vocabulary for binary-search prefix lookup, token→item postings, length-bucketed fuzzy candidates (Damerau-Levenshtein, bounded edit distance), partial-word fallback, bounded query cache. |
| `quantity.ts` | Natural quantity/unit parsing (`2kg potatoes`, `half a kilo of onions`, `1 dozen eggs`, `2 bottles of milk`), `2% milk` protection, formatting and amount merging for incompatible/compatible units. |
| `aisles.ts` | Butterthumb aisle mapping, legacy-server-aisle normalisation and keyword/remembered-category classifier for custom items. |
| `personalisation.ts` | Bounded (120 entries) household-scoped purchase history and boosts, keyed by `(actorId, householdId)`, with actor-clear helpers. No personal information is stored. |
| `suggestions.ts` | Facade: personalised suggestions before typing, quantity-aware search, existing-list matching, merge previews, custom item suggestion/classification. |
| `runtime-bridge.ts` | Narrow production integration with `DataService` (`createDataServiceGroceryPort`, `setGroceryDataService`, `getGroceryListPort`). |

## Search behaviour and ranking

1. Input is normalised (lowercase, diacritics stripped, punctuation collapsed) and any leading or
   trailing quantity is parsed out (`quantity.ts`). Product-name numbers (`2% milk`, `7-up`,
   `2-in-1`) are kept in the query.
2. Whole-query exact canonical matches outrank whole-query alias matches (`eggplant` →
   Aubergine), which outrank token matches.
3. Tokens are matched against a sorted vocabulary (binary-search prefix range) and an exact
   token posting list, with alias/plural/regional forms indexed as metadata on the same item.
   Multi-word queries require every word to match. Word order and contiguous phrase matches score
   higher; reordered words still match. Partial-word and typo (Damerau-Levenshtein) candidates are
   only used when no word starts with the typed text, keeping short prefixes fast and avoiding
   aggressive fuzzy noise.
4. Scores are deterministic: match tier and quality first, then a small personalisation boost
   (maximum 28 points, from household frequency/recency/repeat purchases), then curated grocery
   popularity, then alphabetical normalised name and stable id. A clear exact match cannot be
   displaced by an unrelated frequent item because personalisation is only applied to items that
   already matched the query.
5. Highlight ranges are computed for the canonical display name. Results come from a bounded
   64-query cache of base candidates; personalisation is applied on top per request.

Index construction is lazy (`getGrocerySearchIndex()` on the first search) and cached for the
process lifetime. No keystroke rebuilds or scans the full catalogue.

## Adding items to the real list

- **Current frontend state:** the revamped `ShoppingScreen` is wired to the local
  `ButterthumbProvider` store (`addSmartShoppingItem` / `undoSmartShoppingAdd` /
  `setShoppingItemAmount`), so tapping a suggestion immediately creates or updates the actual
  local shopping row, keeps the keyboard open, clears the search field, records bounded
  personalisation and shows an Undo bar.
- **Production backend path:** once the app creates a DataService (`app/src/data/README.md`), call
  `setGroceryDataService(data)` after `createDataService` (and on household/account changes; pass
  `null` on dispose/sign-out). `ShoppingScreen` automatically reads `getGroceryListPort()` (or
  accepts a `groceryPort` prop). The port reads `data.api.list()` (C8 snapshot with versions),
  subscribes to the existing shared Realtime channel via `data.subscribeList`, and sends smart
  adds/undos/edits through `data.addGroceryItem`, `data.undoGroceryItemAdd`,
  `data.setGroceryItemAmount`, `data.api.tickItem` and `data.api.addDishToList`.
- **Offline queue (C9 extension):** when an offline runtime exists, `offlineData` queues
  `list-add`, `list-undo` and `list-edit` entries in the same per-household SQLite journal with
  durable mutation IDs and retry/backoff. `api.list()` overlays pending list actions on the cached
  or fresh list; after a pending add syncs, queued ticks/undos/edits are remapped from the
  optimistic id to the real item id and revision. Adding offline revives checked rows
  optimistically; undo restores the previous row snapshot/checked state or removes a new row.
- **Backend migration `20261226186000_grocery_autocomplete.sql`:** additive practical units,
  optional `item_aisle` + `match_names` on `add_shopping_list_item`, automatic un-ticking when
  adding to a ticked item, `undo_shopping_list_add`, and `set_shopping_list_item_amount`.
  Existing clients and recipe RPCs are unchanged.

## Personalisation and privacy

- Records store only `{ itemId, name, count, lastAddedAt, lastTickedAt?, checkouts }` plus a
  bounded custom-category map (80 entries); at most 120 history entries per `(actor, household)`.
- Keys are `butterthumb_grocery_personal_v1:<actor>:<household>`, so switching households never
  shows another household's history. `clearGroceryPersonalisationActor` removes every scope for an
  actor and is called from `DataService.signOut` and `DataService.deleteAccount` (and can be
  called from any custom storage wiring).
- Default persistence uses synchronous `localStorage` when available with an in-memory fallback,
  matching `app/src/core/storage.ts`. Inject a `KeyValueLike` storage into
  `createPersonalisationStore` when wiring native persistence (for example an AsyncStorage-backed
  adapter) and call the clear helpers with the same adapter on sign-out/deletion.
- Suggestions never claim an ingredient is safe for a person with an allergy; allergen safety
  remains the existing C4/C6 food-safety system.

## Testing and benchmarks

```sh
node --test app/src/data/tests/grocery-*.test.mjs
node --test app/src/data/tests/*.test.mjs
node --expose-gc supabase/performance/grocery-autocomplete.mjs
```

The benchmark script reports Node measurements (clearly labelled as not Hermes/device results):
cold init, warm latency percentiles, prefix/alias/partial/fuzzy performance, rapid typing,
throughput, personalisation overhead, index metadata size, heap delta, catalogue raw/gzip size
and category breakdown.
