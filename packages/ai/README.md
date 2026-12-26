# @butterthumb/ai

Prompts and AI-facing code. Right now this package holds the recipe importer (task C5).

```
npm run build
npm test
```

## Recipe import

`src/import/parser.ts` turns recipe text into a draft that fits the shared `Version` shape:
`parseRecipeText(text, { sourceUrl?, photoUri? })`. It reads a title, servings, total time,
ingredients with units and amounts, steps with timers, and the source it came from. It is
deterministic and rule-based, so it needs no API key and runs in CI; the fixtures in
`fixtures/import/` are its specification (30 recipes: pasted text, link page text and photo
transcriptions).

- `parseRecipeTextDetailed(text, options)` also returns `meta.servingsStated` and
  `meta.minutesStated`, which say whether the numbers came from the source or are guesses.
- `ImportError` (`code: 'importUnreadable'`) is thrown when there is no recipe in the text;
  its message is `SAMPLE_ERRORS.importUnreadable`.
- `toCreateRecipeArgs(draft, photoKey?)` gives the arguments for C3's `create_recipe` RPC.

`src/import/web.ts` has `htmlToText` and `fetchPageText` for the link path. Fetching is
guarded against SSRF: http(s) only, no credentials in the URL, localhost and private or
link-local addresses refused as literals and after DNS resolution on every redirect,
IPv4-mapped, NAT64 and 6to4 addresses decoded before checking, the connection pinned to a
validated DNS answer, at most three redirects, a 2 MB cap enforced while reading the body and
a 15 second timeout. An unresolvable host fails closed. `src/import/ocr.ts` has
`transcribePhoto` and `transcribePhotoWithUsage`, which sends a recipe photo to an
OpenAI-compatible vision endpoint (`OPENAI_API_KEY`, optional `IMPORT_VISION_MODEL`) and
reports the model and token usage. Its request and response handling is tested with a fake
provider; a real provider run is pending credentials.

Saving goes through `supabase/functions/import-recipe`: the app posts text, a URL or a photo,
the function verifies the session, checks the caller belongs to the household, parses, and
calls `create_recipe` with the service role and the verified user id. An optional client
`mutationId` (UUID) makes a retry idempotent through `create_recipe_import`/`find_recipe_import`:
the same household, actor and mutation key returns the original `{ dishId, draft }` without
fetching, transcribing, reserving metering or creating a second dish. `create_recipe_import`
persists the key in the private schema only after saving the dish, so a rejected import does not
consume the key. Server-side photo
transcription is metered through C10's `reserve_ai_request` / `finish_ai_request` (`import`)
with the provider's usage recorded, and fails closed when the metering RPC is missing; a
pre-C10 local stack can opt into unmetered photo imports with `IMPORT_ALLOW_UNMETERED=true`.
The provider call uses a bounded 20 s timeout per attempt and retries only transient failures up
to the stored attempt limit; a finish failure is retried with the same request id and does not
discard a successful draft. Photo imports are sent as JPEG and pass through C11's
`stripJpegMetadata` before the provider call so EXIF/GPS/XMP metadata never leaves the server.
Pasted text and link parsing are deterministic and make no provider call.

The 9 photo fixtures in `fixtures/import/` are transcriptions fed to the parser. They test
parsing of photographed recipe text, not the vision provider or camera.

### What the fixtures check

All 30 cases in `fixtures/import/cases.json` are run against `parseRecipeText`; every draft is
also validated with the shared validators. Matching rules are in `fixtures/import/README.md`:
names by containment, amounts within 10%, `null` means no number, steps in order with timers
where given, source kept, and error cases rejecting with the right message.

Servings and total time are exact when the source states them. When it does not, the parser
guesses (4 servings; 10 minutes plus the timers, or 30, or 120 for "hours"), and the fixture
check accepts a guess in a sensible range instead of an exact number.
