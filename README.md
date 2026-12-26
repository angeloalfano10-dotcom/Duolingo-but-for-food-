# Butterthumb

Dinner gets better every time. A cooking app with living recipes: cook a dish, say what
happened, and get the next version of the recipe.

## Who owns what

See [TASKS.md](TASKS.md). This branch (`chatgpt/c1`) holds ChatGPT's work: `packages/shared/`,
`supabase/`, `packages/ai/`, `app/src/data/` and `content/`.

## Layout

| Path | What it is |
|---|---|
| `packages/shared/` | Data shapes, runtime checks and sample data (task C1) |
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

- **C1** done: types, runtime validation, sample data for every mockup screen, in-memory
  sample `Api` for the app to build against. Tests in `packages/shared/tests/`.
- C2 onwards: not started.
