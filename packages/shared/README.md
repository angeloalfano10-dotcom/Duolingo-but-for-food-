# @butterthumb/shared

The data shapes both sides build to (TASKS.md section 2), runtime checks on anything that
comes in, and sample data for every mockup screen.

```
npm run build
npm test
```

## What is in here

| File | What it is |
|---|---|
| `src/types.ts` | The agreement: `Ingredient`, `Step`, `Dish`, `Version`, `Change`, `Proposal`, `Cook`, `Person`, `TonightPick`, `LookAnswer`, `ListItem`, `Api` |
| `src/validate.ts` | `parseDish`, `parseVersion`, … — throw `ValidationError` with every problem found, or use `safeParse` to get `{ ok, value }` / `{ ok, problems }` |
| `src/sample.ts` | Sample data for `tonight.png`, `dish.png`, `cook.png`, `look.png`, `next.png`, `book.png`, `list.png`, `table.png`, `brand.png`, plus empty, long-text and error cases |
| `src/api.ts` | `createSampleApi()` — an in-memory `Api` over the samples, for screens to build against |

## Using it in the app

```ts
import { createSampleApi, parseApi, SCREEN_SAMPLES, SAMPLE_DISHES } from '@butterthumb/shared';

const api = parseApi(createSampleApi()); // every screen goes through this
```

`createSampleApi()` keeps versions honest (accepting a proposal adds a version, never edits
one) and checks allergies before it picks tonight's dinner. Everything else is a stand-in
for the real data layer in `app/src/data`, which replaces it in task C9.

To start from empty or long-text cases, pass state:

```ts
import { createSampleApi, emptyState } from '@butterthumb/shared';

const api = createSampleApi({ state: emptyState() });
```

## Notes for the screens

- Amounts are always `{ quantity, unit }`; `quantity: null` means the amount is unknown and
  `estimated` is `true` when it is a guess. `unit: 'to_taste'` carries no number.
- Grams only for weight (1600 g, not 1.6 kg), because `Unit` has no `kg`.
- Timers are whole seconds (`timerSeconds`). 26:40 on the mockup is 1600 seconds.
- A low-confidence proposal may carry no changes (`confidence: 'low'`, `changes: []`); a
  high-confidence one always has at least one.
