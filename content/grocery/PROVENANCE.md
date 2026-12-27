# Grocery catalogue provenance and licensing

The Butterthumb smart grocery catalogue is an original, curated compilation written for this
project. It is distributed under the same licence as the Butterthumb repository. No proprietary
supermarket catalogue, barcode database or commercial product API was copied, and no third-party
dataset with share-alike or attribution obligations is embedded.

## What was compiled

- **Editorial source:** `app/src/data/grocery/catalogue-data.ts` contains hand-curated lists of
  groceries and household products, plus deterministic expansion rules (for example, cuts per
  animal, ground/whole spice forms, surface-specific cleaning products, and fish fillets). The
  source lists were written from general culinary and household knowledge, not copied from a
  database.
- **Regional terminology and abbreviations:** `REGIONAL_ALIASES` in the same file records common
  British/American/regional names (aubergine/eggplant, courgette/zucchini, coriander/cilantro,
  rocket/arugula, spring onion/scallion, chickpea/garbanzo bean, minced/ground beef,
  prawn/shrimp, icing/powdered sugar, bicarbonate of soda/baking soda, and many more). These are
  stored as metadata on one canonical item and are never counted as separate items.
- **Plurals, singulars and spelling variants:** generated deterministically by
  `app/src/data/grocery/normalize.ts` and stored as alias metadata.
- **Popularity:** curated defaults plus a deterministic per-item jitter in the builder. Values
  represent relative general grocery popularity, not measured sales data.

## Why original data

Public food datasets were evaluated and rejected for the bundled catalogue because they either
carry share-alike/attribution obligations (for example ODbL databases), contain thousands of
branded or laboratory-analysis entries rather than shoppable groceries, or are not licensed for
redistribution in an app bundle. Keeping the catalogue original keeps the app's licensing simple
and lets aliases, default units and categories stay accurate for Butterthumb's list model.

## Categories and coverage

The 21 catalogue categories cover the assignment's 20 requested areas (with `produce` split into
fruit/vegetables/herbs internally and `international` holding speciality ingredients grouped by
cuisine). `international` items carry cuisine tags for Mediterranean, Middle Eastern, African,
Latin American, East and South East Asian, South Asian, and European/Eastern European cooking.
Every item has a stable `grocery:<slug>` id derived from its normalised canonical name.

## Updating the catalogue

1. Edit the curated lists in `app/src/data/grocery/catalogue-data.ts` (or add an alias pair to
   `REGIONAL_ALIASES`). Keep genuinely distinct products only: no package sizes, no branded
   near-duplicates and no scientific names for ordinary groceries.
2. Run the validation test. It rebuilds the catalogue deterministically and checks counts, ids,
   categories, aliases, duplicates, near-duplicates and representative international coverage:

   ```sh
   node --test app/src/data/tests/grocery-catalogue.test.mjs
   ```

3. Run the full app data suite to confirm search, quantity parsing and shopping-list behaviour:

   ```sh
   node --test app/src/data/tests/*.test.mjs
   ```

4. Optionally run the benchmark script and record the measurements in the delivery report:

   ```sh
   node supabase/performance/grocery-autocomplete.mjs
   ```

No network access is needed at build or runtime. The catalogue is bundled as source with the app
and initialised lazily on the first search.
