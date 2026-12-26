# Import fixtures (C5)

Thirty recipes to import, from pasted text (12), links (9) and photos (9), with what the
result should look like. They are the 30 test recipes in C5's "done when", written before the
importer so the importer has something to be measured against.

The importer itself (parsing, AI calls, saving) comes in task C5 once C3 is on `main`. This
folder is only the fixtures and a check that they are well formed.

## What a case is

```json
{
  "id": "text-01-clean-metric",
  "kind": "text" | "url" | "photo",
  "input": { "text": "…" } | { "url": "https://…" } | { "photoUri": "fixture://photos/…" },
  "scraped": "…",                 // url and photo only: the page text or the transcription the extractor gets
  "expectError": "importUnreadable", // error cases only: must reject with root cause.message === SAMPLE_ERRORS[key]
  "expected": {
    "name": "Chicken and tomato traybake",
    "servings": 4,
    "minutes": 45,
    "sourceUrl": "https://…",     // must equal the input URL exactly, tracking parameters included
    "photoUri": "fixture://…",    // must equal the input photo URI
    "ingredients": [{ "name": "Chicken thighs", "quantity": 1200, "unit": "g", "estimated": false }],
    "steps": [{ "text": "Roast", "timerSeconds": 2100 }],
    "stepsMin": 1,                // if present: at least this many steps, content not checked
    "note": "which rule this case pins down"
  }
}
```

`input` goes to `Api.importDish` unchanged. `scraped` is not an input to the app: it is what
a link reader or a photo transcription would hand the AI step, so the test never needs the
network and the expected answer is checked against fixed text.

## How a case is checked

- **Names**: case-insensitive; the expected name must be contained in (or equal to) the
  ingredient or step text. "Chicken thighs" matches "Chicken thighs, bone in". Extra
  ingredients are allowed only if the source text names them.
- **Amounts**: same unit as expected; number within `tolerance.quantityPct` percent.
  `quantity: null` means no number is allowed — an unknown amount must stay unknown and
  `estimated: true`.
- **Estimates**: `estimated: false` amounts must come straight from the source text.
  `estimated: true` is required wherever the amount was missing or converted from an
  approximate unit.
- **Steps**: in order, by containment; `timerSeconds` is checked when given. A single step
  may satisfy consecutive expected steps that all sit in its text in order.
- **Servings and total time**: exact when the source states them (`Serves 4`, `Takes 45
  minutes`, `Prep 10 mins / Cook 35 mins`). When it does not, the parser guesses (4 servings;
  10 minutes plus the step timers, or 30, or 120 for "hours") and the check accepts a guess
  within 50% (at least 10 minutes either way).
- **Errors**: `expectError` cases must reject, and the message is `SAMPLE_ERRORS[key]` from
  `packages/shared/src/sample.ts`. `expected` is `null` in those cases.
- **Source**: links keep `sourceUrl`, photos keep `photoUri`. Pasted text has neither unless
  the text itself carried a link.

## Rules the cases pin down

| Rule | Cases |
|---|---|
| Metric amounts straight through; kg to grams; minutes to seconds | text-01, text-05, url-01, photo-01 |
| Vague or missing amounts → `quantity: null`, `estimated: true` | text-02, text-03, url-04, url-05, photo-02, photo-05, photo-06 |
| Ranges take the lower number; "to taste" has no number and no estimate flag | text-03, photo-03 |
| US measures: 1 lb = 450 g, 1 oz = 28 g, 1 liquid cup = 240 ml, all `estimated: true`; cups of dry goods stay unnumbered | text-04, url-04 |
| Worded times and servings ("feeds 6", "an hour and a quarter") | text-05, photo-02, photo-04 |
| Repeated ingredients merge; sections (rub + glaze) come into one list | text-06, text-08 |
| Oven wording kept in step text, not turned into a timer | text-07, url-04 |
| Make-ahead notes and tips are not steps; page junk, comments, related-recipe cards are dropped | text-09, text-11, url-01, url-06, photo-03, photo-04 |
| Long recipes are not truncated or merged | text-10 |
| Source link or photo is kept exactly as given | url-01, url-03, photo-01 |
| No recipe in the text at all → `importUnreadable`, no half-made dish | text-12, url-07, photo-07 |
| Ingredients only, or caption only: allowed, a single placeholder step is acceptable | url-08, photo-06, photo-08 |
| Allergy and calorie lines are not ingredients | photo-08, photo-09 |
| Unreadable amounts stay unknown rather than a confident guess | photo-05 |

## Running the check

`npm test` at the repo root validates the fixture file itself (count, ids, shapes, the shared
`Unit` list) in `test/fixtures.test.mjs`. Comparing importer output against `expected` is
part of C5's implementation.
