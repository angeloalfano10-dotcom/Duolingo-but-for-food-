# Backend QA tests

Tests in this folder verify the Supabase backend against the real services, without needing a
local shell. They are split into two layers:

| Path | What runs | How CI runs it |
| --- | --- | --- |
| `database/*.test.sql` | pgTAP tests against the migrated PostgreSQL 17 database with the real `auth` and `storage` schemas | `supabase test db` |
| `integration/http.mjs` | Auth, PostgREST (RLS and RPCs) and private Storage checks through HTTP | `node supabase/tests/integration/http.mjs` |
| `integration/shopping-list.mjs` | Concurrent shopping-list updates, retry idempotency, optimistic conflicts and household isolation over HTTP | `node supabase/tests/integration/shopping-list.mjs` (when the C8 migration exists) |
| `integration/tonight.mjs` | Allergy-first Tonight safety, reasons and household isolation over HTTP | `node supabase/tests/integration/tonight.mjs` (when the C6 migration exists) |
| `integration/propose.mjs` | C4 propose Edge Function auth, RLS reads, grounded write, accept and stale-version checks | `node supabase/tests/integration/propose.mjs` (when the C4 function exists) |
| `integration/loop.mjs` | Stage 2 loop: C5 import → cook → C4 propose → accept version 2 with version 1 preserved | `node supabase/tests/integration/loop.mjs` (when both C5 and C4 functions exist) |
| `integration/look.mjs` | C7 Look Edge Function auth, consent, step access and server-authored copy checks | `node supabase/tests/integration/look.mjs` (when the C7 function exists) |
| `integration/privacy.mjs` | C11 export, sanitized upload, Storage cleanup and Auth deletion checks | `node supabase/tests/integration/privacy.mjs` (when the C11 function/tests exist) |
| `integration/edge-import-recipe.mjs` | Runtime smoke test for the `import-recipe` Edge Function | `node supabase/tests/integration/edge-import-recipe.mjs` (when the function exists) |

`.github/workflows/database.yml` starts the disposable local Supabase stack once, applies every
migration from scratch with `supabase db reset --no-seed`, runs the pgTAP suite, runs the Node
handler/evaluation suites, then runs the HTTP and Edge Runtime checks against the same stack.
Conditional steps run automatically when the related C4, C5, C6, C7, C8 or C11 feature exists on
the branch. It is path-filtered to `supabase/**`, `packages/ai/evaluations/**` and itself so routine
shared and frontend pull requests do not pay for the containers. Static Deno type-checking and
bundling of Edge Functions stays in the existing `edge` job in `.github/workflows/ci.yml`, so it is
not duplicated here.

## Local commands

```sh
supabase start -x studio,postgres-meta,vector,logflare
supabase db reset --no-seed
supabase test db
supabase status -o env > /tmp/supabase-status.env
SUPABASE_STATUS_ENV=/tmp/supabase-status.env node supabase/tests/integration/http.mjs
SUPABASE_STATUS_ENV=/tmp/supabase-status.env node supabase/tests/integration/propose.mjs
SUPABASE_STATUS_ENV=/tmp/supabase-status.env node supabase/tests/integration/look.mjs
SUPABASE_STATUS_ENV=/tmp/supabase-status.env node supabase/tests/integration/edge-import-recipe.mjs
```

## Conventions

- Wrap each pgTAP file in `begin; ... rollback;` and use a unique fixture UUID prefix.
- Use `select plan(n)` where `n` is exactly the number of assertions in the file.
- Exercise anonymous, authenticated, service-role and cross-household callers explicitly.
- Never edit the feature tests (`households.test.sql`, `recipes.test.sql`, `shopping_list.test.sql`,
  etc.) from QA work; add focused files with a `qa_` prefix instead.
- Integration scripts use only Node built-ins and read settings from `supabase status -o env`.
  Never print keys or invent results; a skipped check must say why.

## Coverage map

Feature tests cover the main C2/C3/C8 flows. The `qa_*` files add the edge cases below:

- `qa_households.test.sql`: updating an existing person, member (non-owner) writes, blank allergy
  values, outsider writes/updates, path traversal in photo keys, and Storage delete ownership
  (uploader, household owner, outsider).
- `qa_recipe_inputs.test.sql`: malformed importer payloads at the `create_recipe` boundary —
  wrong JSON types, unknown units, non-positive/non-numeric quantities, `to_taste` with a number,
  duplicate IDs, unexpected keys, missing flags, blank text, fractional/null timers, non-member
  actors, and missing or foreign photo keys.
- `qa_recipes_access.test.sql`: anonymous access denials, null-mutation retries, trimmed-title
  retry comparison, cross-household eaters/photos, per-author mutation scoping, low-confidence
  empty proposals, high-confidence empty proposals, duplicate/unsupported/stale edits,
  accept/reject idempotency, repeat restores preserving the original version, and outsider
  search/history/proposal/restore denial.
- `integration/http.mjs`: real Auth sign-in and admin user creation, household/person isolation
  through PostgREST, private bucket enforcement, upload/download/delete permissions, service-role
  recipe import, cook retry idempotency, proposal acceptance, and invite join through HTTP.
- `integration/shopping-list.mjs`: concurrent two-phone adds of one normalized item, concurrent
  mutation replay and conflicts, concurrent recipe adds, optimistic-version tick conflicts,
  concurrent tick replay, stale retry after a newer untick, concurrent mutation-free ticks,
  household isolation and RLS row hiding.
- `integration/tonight.mjs`: peanut/dairy/shellfish/sesame filtering from ingredient, dish name
  and step text; common-name expansion (peanuts to groundnut); empty ingredient data trusted
  only without allergies; unverifiable allergy returns no pick; combined eaters avoid every
  allergy; truthful reasons without safety claims; nonmember denial and invalid inputs.
- `integration/edge-import-recipe.mjs`: Edge Function auth, malformed input, unreadable input,
  non-member denial and a full import saved through `create_recipe`.
- `integration/propose.mjs`: C4 Edge Runtime loading, auth, caller-scoped cook/recipe reads,
  malformed input, non-member denial, grounded proposal persistence, acceptance preserving the
  previous version, and stale-cook conflict.
- `integration/loop.mjs`: the Stage 2 integrated path across C5 and C4 — authenticated Edge import
  creates a dish, a cook is saved, `propose` writes a grounded change, acceptance creates version
  2, and version 1 stays unchanged.
- `integration/look.mjs`: C7 Edge Runtime loading, auth, consent requirement, unknown step and
  outsider denial, and bad-photo retry copy that never claims food is safe to eat.
- `integration/privacy.mjs`: C11 Auth/PostgREST/Storage checks for export, sanitized photo upload,
  shared-household deletion and Auth deletion.

## Known gaps

- **C5 live provider/URL**: the combined probe passed the real Edge Runtime text-import smoke at
  `3b61ed7`; a live URL fetch and a real vision-provider transcription are still pending provider
  credentials and network access.
- **C5 malicious importer inputs**: database validation is covered in `qa_recipe_inputs.test.sql`
  and the Edge Function smoke covers malformed requests. Parser-level fuzz/oversize inputs
  (very long text, huge ingredient arrays, Unicode/control characters) still belong in
  `packages/ai/tests` or a future QA script, not in the pgTAP suite.
- **C7 acceptance**: the runtime smoke intentionally makes no live provider call; 100 labelled
  photos, 85% agreement and configured provider credentials remain human/operator gates.
- **C9 / C10 / C11 hosted integration**: C9 SQLite replay, C10 RevenueCat sandbox flows and C11
  hosted Auth/Storage/external-retention checks need device and hosted verification beyond the
  disposable Supabase stack.
- **Independent audit branches**: security probes live on `chatgpt/security-audit`, food-safety
  probes/report on `chatgpt/food-safety-audit` and performance probes/report on
  `chatgpt/perf-audit`; open findings are coordinated in `BACKEND_STATUS.md` and on the
  responsible pull requests.
