# Butterthumb

Dinner gets better every time. A cooking app with living recipes: cook a dish, say what
happened, and get the next version of the recipe.

## Who owns what

See [TASKS.md](TASKS.md). This branch (`chatgpt/c5`) holds ChatGPT's work: `packages/shared/`,
`supabase/`, `packages/ai/`, `app/src/data/` and `content/`.

## Layout

| Path | What it is |
|---|---|
| `packages/shared/` | Data shapes, runtime checks and sample data (task C1) |
| `packages/ai/` | Prompts, tests for AI answers, and import fixtures (tasks C4, C5, C7) |
| `content/` | Starter dishes (task C12, on `chatgpt/c12`) |
| `TASKS.md` | Who builds what, the agreement, and the task list |

`CONCEPT.md` and `BRAND.md` are referenced by TASKS.md and are not in the repo yet.

## Checks

```
npm install
npm run build
npm test
```

CI runs the same three commands on every push.

## Status

- **C1** done (PR #1): types, runtime validation, sample data for every mockup screen,
  in-memory sample `Api` for the app to build against.
- **C5** fixtures written (this branch): 30 import test recipes in
  `packages/ai/fixtures/import/`. The importer itself follows once C3 is merged.
- **C12** written (PR #2): 20 original starter dishes in `content/`, waiting on Ben to cook
  and check each one.
