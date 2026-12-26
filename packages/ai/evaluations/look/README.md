# Look evaluation and endpoint checks

C7 turns a cooking photo and one recipe step into one short, server-authored answer. It never
claims food is safe to eat: `ready` only means a visible cue looks present, and a thermometer or
tasting still decides whether food is cooked safely.

## Endpoint contract (server)

`POST /functions/v1/look` with the caller's Supabase bearer token and JSON:

```json
{ "versionId": "<uuid>", "stepId": "<step id>", "jpeg": "<base64 JPEG>", "consent": true }
```

- Consent must be the boolean `true`; otherwise 400. The recipe version is read through the
  caller's own session (row-level security), so a version outside the caller's households is 404.
- `jpeg` is base64 of a JPEG the app has already read and resized. The server removes APPn/COM
  metadata (EXIF, GPS, comments) and trailing bytes, then sends only the cleaned bytes, the step
  text (first 500 characters) and the step's visual cue (first 300 characters) to the provider.
  The photo is processed in memory and is not stored by this function.
- Only the step's `id`, `text` and `lookFor` leave the server; other step fields stay in the household.
- Provider output is constrained to `{ "verdict": "not_yet" | "ready" | "fix_it" | "unclear" }`.
  Headline and detail are always authored on the server; provider text is never shown. Unknown,
  malformed or unreadable answers become `unclear`.
- Bad, truncated or non-JPEG photos return 200 with `unclear` so the app can ask for a retake.
- Missing provider configuration returns 503. Transport errors, timeouts (15 s) and non-2xx
  provider responses return 502 so the app can retry. Unexpected assessment errors fall back to
  `unclear`.
- Provider settings: `OPENAI_API_KEY` and `BUTTERTHUMB_LOOK_MODEL` (a vision model that supports
  JSON-schema structured outputs). Both are unset in the repository; no real provider call has
  been run. C10 (`chatgpt/c10`, PR #11) wraps the provider call with
  `trackAi(... 'look')` so plan limits, the AI off switch and cost logging apply before any
  provider call. `ai_model_rates` must contain a rate for `BUTTERTHUMB_LOOK_MODEL`. That branch
  is stacked on this one; until it merges, `look/index.ts` calls the provider directly.

## 100-photo acceptance evaluation

Acceptance needs 100 consented cooking photos labelled by people, with one agreed verdict per
photo. No photos have been labelled or run yet; the files here provide the machinery and do not
contain invented photos, labels or results.

Labelling rules:

- Someone who has not seen any model output assigns the verdict. Ideally two people label
  independently and resolve disagreements together before one agreed verdict is recorded.
- Keep labels out of the model input. The runner sends only `versionId`, `stepId`, the photo
  bytes and consent.
- Record for each photo: `id`, `photo` (relative JPEG path), `versionId`, `stepId`, the recipe
  `step` text, agreed `verdict`, `interpretable` (whether a careful person can judge the step
  from the photo), `labelledBy`, `labelledAt` (`YYYY-MM-DD`) and optional `notes`.

Copy `labels.template.json` to a manifest with all 100 rows. The validator rejects any count
other than 100, duplicate ids, missing fields, non-JPEG or escaping paths and invalid verdicts.

Run against a deployed endpoint with a real signed-in token:

```sh
BUTTERTHUMB_LOOK_ENDPOINT="https://<project>.supabase.co/functions/v1/look" \
BUTTERTHUMB_ACCESS_TOKEN="<user jwt>" \
BUTTERTHUMB_ANON_KEY="<anon key>" \
node packages/ai/evaluations/look/run.mjs path/to/labels.json
```

The run posts every photo for real, invents no answer when a request fails, and prints a JSON
report. It passes only when:

- at least 85 of 100 verdicts match the independently agreed labels (85%),
- every response uses the server-authored `verdict`/`headline`/`detail` with no extra fields,
- every response avoids food-safety wording (`claimsFoodIsSafe`), independently of the 85%
  threshold, and
- every photo was readable and returned HTTP 200.

The report also breaks agreement down by `interpretable` photos and should be reviewed alongside
copy quality on a real phone.

Local tests use only synthetic fixtures and make no provider calls:

```sh
node --test packages/ai/evaluations/look/look.test.mjs
```

CI runs the same tests and a Deno type-check/bundle of the Look function in
`.github/workflows/look.yml`.

## Status

Implemented and unit-checked: consent gate, RLS-scoped step lookup, JPEG metadata stripping,
structured provider request, server-authored answers, conservative `unclear` handling, 502/503
error recovery, label manifest, runner and grader. Pending: the real provider key and model, the
100 independently labelled photos (Ben and Angelo), the 85% run, the C10 metering wiring merge
(PR #11), the Stage 2 gate, and independent runtime verification by the backend QA probe.
