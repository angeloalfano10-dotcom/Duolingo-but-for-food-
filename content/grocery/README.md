# Grocery catalogue

`app/src/data/grocery/catalogue-data.ts` is the single source of truth for the bundled grocery
catalogue. It is an original curated compilation; see [PROVENANCE.md](PROVENANCE.md) for sources,
licensing and update steps.

Quick validation:

```sh
node --test app/src/data/tests/grocery-catalogue.test.mjs
```

The catalogue is built deterministically at runtime from the structured source lists (no network,
no build step) and indexed lazily by `app/src/data/grocery/search.ts`.
