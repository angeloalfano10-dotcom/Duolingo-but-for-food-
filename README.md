# Butterthumb

Dinner gets better every time. A cooking app with living recipes: cook a dish, say what
happened, and get the next version of the recipe.

## Who owns what

See [TASKS.md](TASKS.md). Angelo's app shell, screens, UI, assets and configuration live in
`app/`, `design/`, `BRAND.md`, `CONCEPT.md` and `PLAN.md`. The backend work from
`thtsben2/butterthumb` is integrated on `integration/backend-consolidation`: shared contracts,
Supabase migrations/Edge Functions, AI packages, starter recipes, the app data layer and backend
CI. Exact source SHAs, conflict resolutions and outstanding gates are in
[BACKEND_INTEGRATION.md](BACKEND_INTEGRATION.md).

## Layout

| Path | What it is |
|---|---|
| `app/` | Angelo's Expo app (screens, UI, assets and app config) plus `app/src/data/` backend adapters and offline runtime |
| `packages/shared/` | Data shapes, runtime checks and sample data (C1) |
| `packages/ai/` | Import parser/fetch/vision adapter, living-recipe and Look evaluations (C4, C5, C7) |
| `supabase/` | Migrations, RLS/RPCs, Edge Functions, pgTAP and HTTP/Edge integration tests |
| `content/` | 20 original starter dishes (C12) |
| `.github/workflows/` | Shared, app typecheck, Edge, database, entitlements, privacy and offline CI |
| `BACKEND_STATUS.md` | Task-by-task backend status |
| `TASKS.md` | Who builds what, the agreement and the task list |

## Checks

```
npm install
npm run build
npm test
```

That runs the shared contracts and importer/evaluation tests. Backend database/Edge checks are in
`.github/workflows/` and run on pull requests. The app typecheck runs with `cd app && npm ci &&
npm run typecheck`.

## Status

- **C1–C3** are merged in source `main` and imported here: shared contracts, household/private
  photo isolation, immutable recipe versions and cook history.
- **C4–C12, backend QA and app data integration** are imported from their source branch heads;
  see [BACKEND_INTEGRATION.md](BACKEND_INTEGRATION.md) for exact SHAs, unresolved findings,
  operator configuration and human acceptance gates.
- Angelo's frontend is preserved; wiring `app/src/data/` into the screens and adding the app
  runtime packages remain frontend tasks documented in `app/src/data/README.md` and
  `app/src/data/INTEGRATION_AUDIT.md`.
