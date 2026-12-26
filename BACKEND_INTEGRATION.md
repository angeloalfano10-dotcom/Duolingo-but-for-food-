# Backend integration record

This branch (`integration/backend-consolidation`) in
`angeloalfano10-dotcom/Duolingo-but-for-food-` consolidates the backend work from
`thtsben2/butterthumb` while preserving Angelo's frontend, assets, configuration and ongoing
work. No secrets or credentials were copied between repositories.

## Exact source commits imported

Fetched from `https://github.com/thtsben2/butterthumb.git` (`source` remote). Every imported
branch tip is an ancestor of this branch; its original commits are preserved.

| Component | Source branch | Imported commit | Notes |
| --- | --- | --- | --- |
| Baseline | `main` | `f2a82c8` | Includes C1, C2 and C3 merges |
| C1 | `chatgpt/c1` | `f999573` | Shared types, validation, fixture data (in `main`) |
| C2 | `chatgpt/c2` | `675121c` | Households, invites, private Storage isolation (in `main`) |
| C3 | `chatgpt/c3` | `a21dcb4` | Immutable versions, proposals, cooks (in `main`) |
| C4 | `chatgpt/c4` | `d3c8af5` | Living recipes, 50-case evaluation, safety timers |
| C5 | `chatgpt/c5` | `8a35187` | Importer, Edge Function, metadata stripping, source URL validation, usage accounting, provider output/attempt bounds and failed-import finish |
| C6 | `chatgpt/c6` | `8b593c5` | Allergy-first Tonight engine, seafood/shellfish aliases and shopping-list-derived `missing` ingredients |
| C7 | `chatgpt/c7` | `ed3a120` | Guarded Look handler, vision adapter, 100-photo harness |
| C8 | `chatgpt/c8` | `eef5617` | Household shopping list backend, Realtime, indistinguishable item-oracle refusal and ticker display name |
| C9 | `chatgpt/c9` | `a9de43b` | SQLite offline journal/replay, clearing, photo upload |
| C10 | `chatgpt/c10` | `746c961` | Entitlements, plan limits, bounded spending holds, anonymized AI spend ledger, provider-bound enforcement, fail-closed AI metering, RevenueCat webhook |
| C11 | `chatgpt/c11` | `4517ee1` | Account export/deletion, sanitized photo upload, privacy hardening |
| C12 | `chatgpt/c12` | `e44348e` | 20 original starter dishes |
| Backend QA | `chatgpt/backend-qa` | `86c52e9` | Shared Supabase database/Edge CI, QA pgTAP/HTTP checks, launch-readiness and food-safety records |
| Data integration | `chatgpt/data-integration` | `c2068e7` | Complete `app/src/data/` adapter, offline runtime, person removal RPC, guest linking, C8 ticker/C6 missing wiring, resilience/cache tests and integration docs |
| Performance remediation | `chatgpt/perf-remediation` | `b05845e` | Linear-time HTML parsing, import/public-RPC rate limiting, query/index migration, indexed Storage/privacy lookups, base64 helpers and `supabase/performance` benchmarks |
| Food-safety remediation | `chatgpt/food-safety-remediation` | `fd6bdd6` | Shared allergen dictionary + generated SQL migration, parser timer/safety-note fixes, Look safety context and thermometer downgrade, database safety-step guards, C12 cross-contamination/README fixes, food-safety audit probes |

### Destination main merged during integration

- `origin/main` at `a8a9736` (`feat: revamp Butterthumb + integrate Ben PR #4 backend & safety
  fixes`, Angelo) was merged into this branch after the backend import. It is preserved in full:
  `PRODUCT_RETHINK.md`, `README.md`, `BRAND.md`, the revamped app screens/core/UI, and its backend
  safety fixes. No force-push and no direct commit to `main`.

### Inspected branches not merged

| Branch | Commit | Why not merged |
| --- | --- | --- |
| `chatgpt/security-audit` | `6a503b6` | Isolated audit probes; still contains pre-fix assertions for C10/C8/C5/C11 and needs a final re-run against the merged fixes. |
| `chatgpt/perf-audit` | `7f882dd` | Isolated benchmarks/report; findings are tracked in the checklist. |
| `chatgpt/food-safety-audit` | `a10f00d` | Original audit report/probes; its findings and remediation probes are imported through `chatgpt/food-safety-remediation`. |
| Probe branches (`chatgpt/backend-qa-*`, `chatgpt/c5-qa-probe`) | various | Disposable verification probes; integrated results are covered by QA #13 and CI. |

Source `swarm/s1-s14` (`efffc7e`) is not backend; Angelo's destination frontend is preserved.

## Integration decisions and conflict resolutions

- Imported the backend stack as merges of source branch tips rather than file copies, so the
  original Git history is preserved and no commits are duplicated.
- Merged destination `origin/main` (`a8a9736`) into this branch to resolve the backend integration
  PR conflicts while keeping Angelo's revamp. Conflicts in `parser.ts`, `living-recipe.mjs`,
  `look-handler.mjs`, `shopping_list.sql`, `safety_timers.sql`, `allergen_aliases.sql` and their
  tests were resolved in favour of main's newer safety fixes, combined with the integration
  branch's tests; `README.md` was taken from main with a backend integration link added.
  `app/src/data/` keeps the newer data-integration head while all other app files are main's revamp.
- `supabase/functions/_shared/jpeg.mjs`: kept C11's `jpegDimensions` export while merging C5's
  metadata-stripping branch.
- `supabase/functions/_shared/backend.mjs`: combined C10's `PT402`/`PT503`/`42501`/`PT429` and
  metering mapping with C11's duplicate Storage/upload conflict mapping.
- `supabase/functions/_shared/look-handler.mjs`: combined main's `safetyNote` forwarding with
  C10's stored output-token/attempt bounds and retry-usage accounting.
- `supabase/functions/import-recipe/`: combined C5's provider bounds/usage accounting with
  perf-remediation's rate limiting and large-text cap, and finishes the reservation as `failed`
  when stored request limits are unavailable.
- `supabase/README.md`, `BACKEND_STATUS.md`, `README.md`: consolidated docs across C4–C12, QA and
  performance work without dropping feature sections.
- `app/tsconfig.json` carries `"allowImportingTsExtensions": true` for the backend-owned
  `.ts`-specifier imports in `app/src/data/`; app package manifests, assets and UI are otherwise
  Angelo's.
- Integration-only CI changes: app typecheck, full Edge Function Deno checks, `local-stack.test.mjs`
  in `database.yml`, Supabase CLI `3.8.0` action pin, integration branch triggers and the
  `c9-offline` typecheck step.
- Added C6 seafood/shellfish HTTP alias regressions in `supabase/tests/integration/tonight.mjs`
  requested by QA.
- Fixed the `plan(11)`/10-assertion mismatch in `supabase/tests/database/people_removal.test.sql`
  (also fixed in source `cc52974`); the test now uses `plan(10)`.
- Source `86fdb8d` fixed the ordering in `local-stack.test.mjs` itself (Tonight assertions run
  before the second import), superseding the integration-branch workaround.
- Fixed the post-merge `shared` test regression by choosing the longest valid duration as a step's
  primary timer in `parser.ts` (covers the two-duration fixture and the "rest/stir" cue cases), and
  fixed post-merge app type errors in `CookScreen`, `LookScreen`, `DishScreen` and `TonightScreen`
  without changing runtime behaviour.
- Merged `source/chatgpt/perf-remediation` (`b05845e`) after C10/C5 and before main; conflicts in
  `.github/workflows/ci.yml`, `BACKEND_STATUS.md`, `supabase/README.md`, `_shared/backend.mjs` and
  the benchmark moves were resolved keeping both sides (rate-limit tests, C10 docs, combined HTTP
  error mapping, final `supabase/performance/` benchmark layout).
- Merged latest `chatgpt/c6` (`8b593c5`) and `chatgpt/c8` (`eef5617`) after the c8/c6 parity
  updates: C8 keeps one `List item unavailable.` refusal for outsiders/unknown items and adds
  `tickedByName`; C6 computes `missing` ingredients from the household shopping list.
- Merged `chatgpt/data-integration` (`c2068e7`) wiring the C8 ticker name and updated integration
  guide, and updated the shared types/validation tests for `tickedByName` and `missing`.
- Merged `chatgpt/food-safety-remediation` (`fd6bdd6`) after the other backend heads: kept C10's
  provider bounds/retry-usage accounting in `_shared/look-handler.mjs` together with the
  thermometer/tasting `unclear` downgrade and bounded `safetyNote`; adopted the shared
  `allergen-dictionary.mjs` for C4 living recipes (replacing C4's local allergen lists) and the
  parser's secondary-duration/safety-note logic; included the generated C6 dictionary migration,
  database safety-step guards, C12 cross-contamination/README fixes and the food-safety audit
  probes. Updated the `food-safety-audit` workflow to run on `integration/**` and `main`.
- Independent QA remediation coverage: `supabase/tests/database/qa_remediation.test.sql` (compound
  allergen aliases and Tonight exclusions, C8 oracle) and
  `supabase/functions/tests/qa_remediation.test.mjs` (C4/C5/C7 food-safety remediation probes).
- Fixed a destination integration regression: `tonight_pick` was declared `STABLE` while its
  rate-limit call inserts into `rate_limit_buckets`, so PostgREST RPC calls failed with
  `25006 cannot execute INSERT in a read-only transaction`. The latest C6/remdiation migration
  definitions now use the default `VOLATILE` volatility; the C10/C5 provider-bound and
  thermometer-downgrade combination remains intact.

## How to incorporate subsequent source fixes (no duplicate commits)

Work in a clone of this destination repository with the source repository as a remote:

```sh
git remote add source https://github.com/thtsben2/butterthumb.git
git fetch source origin
git switch integration/backend-consolidation
git merge --no-ff source/chatgpt/<branch-name>
git merge --no-ff origin/main
# resolve conflicts: keep Angelo's frontend/docs from main, backend-owned paths within contract
git commit
git push origin integration/backend-consolidation
```

- Merge the source branch tip (same commit SHAs) rather than copying files or cherry-picking; Git
  brings only new commits and preserves history without duplicates.
- Keep stack order where branches depend on one another: C4 → C7 → C10 → C11; C5, C6, C8, C12,
  `chatgpt/backend-qa` and `chatgpt/data-integration` can merge independently after C3.
- Merge `origin/main` whenever Angelo pushes; keep his frontend, assets, config and docs and resolve
  backend conflicts toward the latest reviewed safety fixes.
- If a fix is made directly on the integration branch, keep it as its own commit and record it
  here; do not rewrite already-pushed integration commits (no force-push).
- Update the SHA table above with new source heads, push to the same branch, and the existing PR
  updates automatically with fresh checks. Keep the PR draft until QA sign-off and human gates.
- No force-pushes, no direct merge into `main`, and no frontend edits without Angelo's review.

## Verification status

Source evidence confirmed in `thtsben2/butterthumb`:
- Shared/import/evaluation tests and Edge Deno checks pass on the individual branch heads.
- Backend QA probes passed clean migrations, all pgTAP suites, HTTP checks, real Edge Runtime
  smoke tests, the Stage 2 import → cook → propose → accept-version-2 loop, C8 concurrency, C6
  allergy-safety HTTP, C10 allowance/cap races, C11 privacy integration and the `app/src/data`
  local-stack flow on the combined source probe.

Destination PR #4 runs `checks` (shared/app/edge), `living recipes`, `look`, `entitlements`,
`database`, `c9-offline` and `c11-privacy` on GitHub Actions. The latest destination head after
merging `origin/main`, C5/C10 heads, data-integration and perf-remediation is verified by the PR's
checks; results and any remaining failures are tracked in [BACKEND_STATUS.md](BACKEND_STATUS.md).
No secrets are present in the repo.

### Security and safety findings

Fixed by destination `main` `a8a9736`, the imported feature heads and food-safety remediation:
- C8 `tick_shopping_item` returns one indistinguishable `List item unavailable.` error for
  outsiders and unknown/foreign items, and shopping items expose `tickedByName` for the app's
  "already got" line.
- C6/C4 compound allergen matching uses one shared dictionary (`_shared/allergen-dictionary.mjs`
  mirrored in the generated `20261226164000_allergen_dictionary.sql`): orzo/gluten, soy
  sauce/wheat+soy, stock/celery+gluten, Worcestershire/fish, hummus/sesame, pesto/tree nuts+dairy,
  satay/peanut, albumen/egg, whey/casein/dairy, malt vinegar/gluten, cheese names and more, with
  label/cross-contamination reminders and tamari kept gluten-free. C6 `missing` comes from the
  household shopping list.
- C5 two-duration steps keep the primary cook time and not a short rest/stir/turn cue; Tip/Note
  safety guidance is preserved, and temperature/safety cues become `safetyNote`.
- C4 safety-sensitive steps cannot be shortened silently or given a timer alone; the database
  safety-step guard applies on creation and acceptance edits.
- C7 Look forwards the bounded step `safetyNote` and downgrades `ready` to `unclear` when the
  step text or note calls for a thermometer, temperature check or tasting.
- C12 starter recipes carry cross-contamination guidance on every raw-protein/egg recipe and
  `content/README.md` documents hidden/compound allergens and label checks.

Unresolved or follow-up:
1. **Audit branches:** `chatgpt/security-audit` `6a503b6` still contains pre-fix assertions; the
   destination's independent probes (`qa_remediation.test.sql`, `qa_remediation.test.mjs`,
   `food_safety_audit.test.sql`, `food-safety.test.mjs`) verify the fixed behaviour. Re-run/sync
   the audit branch if it is kept.
2. **Performance/reliability residual findings (`chatgpt/perf-audit` `7f882dd`):** the high
   findings are remediated (linear HTML parser, base64 helpers, import/public-RPC rate limits,
   indexes, indexed C11 photo lookup/export, provider timeout/retry bounds). Remaining medium/low
   items: RevenueCat sequential alias fetches, sequential export signed-URL batches/in-memory
   export, Look/propose/import idempotency keys, tonight lexeme recomputation, retention/cleanup
   jobs, search pagination/pg_trgm, and lockfile-pinned Edge dependencies.
3. **Product decisions before hosted launch:** sponsored-household access after sponsor deletion,
   RevenueCat subscriber deletion/cancel prompt, PostHog/Sentry retention, legal retention period
   for the anonymized AI spend ledger (it survives account deletion by design), and reprocessing
   pre-existing photos. Ben's C12 physical cook-through remains a human gate.

### Configuration and operator requirements

- **Supabase deployment:** apply all migrations from `supabase/migrations/` to the hosted project;
  deploy Edge Functions `import-recipe`, `propose`, `look`, `photo-upload`, `account-export`,
  `account-delete`, and `revenuecat-webhook` (deploy only the webhook with `--no-verify-jwt`).
- **Function secrets (never commit):** `OPENAI_API_KEY`, `BUTTERTHUMB_LOOK_MODEL`,
  `IMPORT_VISION_MODEL`, `REVENUECAT_WEBHOOK_AUTHORIZATION`, `REVENUECAT_SECRET_API_KEY`,
  `REVENUECAT_PLUS_ENTITLEMENT`, `REVENUECAT_HOUSEHOLD_ENTITLEMENT`, and
  `REVENUECAT_ACCEPT_SANDBOX=true` only in an isolated sandbox deployment. Supabase provides
  `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` to deployed functions.
- **Service-role operator RPCs:** run `set_ai_enabled(true)`, `set_ai_model_rate` for configured
  Look and import models, `set_ai_spend_caps(...)`, `set_ai_request_bounds(...)` with worst-case
  token/attempt ceilings (including image input and model output limits), choose
  `set_plan_limit(...)` values and verify `household_plan` / `ai_cost_summary`. AI ships disabled
  and unset rates/bounds fail closed (`PT503`).
- **RevenueCat/App Store:** configure entitlement IDs, App Store products/prices, webhook URL and
  Authorization header, and use the Supabase user UUID as the App User ID; verify sandbox
  purchase, renewal, cancellation, expiry, restore and one-household Household linking.
- **Hosted Auth:** enable Anonymous Sign-Ins and Manual Linking for guest-to-Apple/email upgrade
  (`supabase/config.toml` enables anonymous sign-ins for local stacks).
- **App wiring (Angelo/frontend):** add `@supabase/supabase-js`,
  `@react-native-async-storage/async-storage`, `expo-image-picker` or `expo-camera`,
  `expo-image-manipulator`, `expo-file-system`, `expo-sqlite`, `expo-apple-authentication`, a
  reconnect source (`expo-network` or `@react-native-community/netinfo`),
  `react-native-purchases` and speech recognition to `app/package.json`; create the bearer client
  and `createDataService` per `app/src/data/README.md`; wire the screens, auth deep links, photo
  conversion/orientation, offline lifecycle and Settings deletion wording per
  `app/src/data/INTEGRATION_AUDIT.md`. These remain frontend-owned changes.
- **QA:** independent QA sign-off on this destination PR and verification of the latest heads
  remain a gate; the source probes cover the integrated stack.

### Human acceptance gates (not provable by CI)

- **C4 / Stage 2:** the 10-person feedback study (at least 7 of 10 give unprompted feedback and at
  least 6 prefer version 3) and the real import → cook → feedback → version-2 loop.
- **C7:** 100 independently labelled photos, >=85% agreement, zero food-safety wording, and
  provider/model configuration.
- **C12:** Ben's physical cook-through of all 20 starter dishes.
- **C8/C9/C10/C11 hosted and device:** real iPhone flight-mode/termination/reconnect, two-phone
  Realtime, hosted Auth/Apple/email/anonymous flows, hosted Auth/Storage export/deletion, >100
  photo account, RevenueCat sandbox purchase/restore/cancel, real provider calls for Look/import,
  live URL import, and post-deletion external-store retention decisions (PostHog/Sentry/
  RevenueCat).
- **Angelo:** cross-team review/approval and preservation of his frontend workflow.
