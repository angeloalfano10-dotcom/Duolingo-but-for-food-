# Backend integration record

This branch (`integration/backend-consolidation`) in
`angeloalfano10-dotcom/Duolingo-but-for-food-` consolidates the backend work from
`thtsben2/butterthumb` without changing Angelo's frontend, assets, config or docs ownership
boundaries. No secrets or credentials were copied between repositories.

## Exact source commits imported

Fetched from `https://github.com/thtsben2/butterthumb.git` (`source` remote) before creating the
PR. Every imported branch tip is an ancestor of this branch; its original commits are preserved.

| Component | Source branch | Imported commit | Notes |
| --- | --- | --- | --- |
| Baseline | `main` | `f2a82c8` | Includes C1, C2 and C3 merges |
| C1 | `chatgpt/c1` | `f999573` | Shared types, validation, fixture data (in `main`) |
| C2 | `chatgpt/c2` | `675121c` | Households, invites, private Storage isolation (in `main`) |
| C3 | `chatgpt/c3` | `a21dcb4` | Immutable versions, proposals, cooks (in `main`) |
| C4 | `chatgpt/c4` | `d3c8af5` | Living recipes, 50-case evaluation, safety timers |
| C5 | `chatgpt/c5` | `014769b` | Importer, Edge Function, metadata stripping, source URL validation, usage on empty transcription |
| C6 | `chatgpt/c6` | `8a1121d` | Allergy-first Tonight engine and seafood/shellfish aliases |
| C7 | `chatgpt/c7` | `ed3a120` | Guarded Look handler, vision adapter, 100-photo harness |
| C8 | `chatgpt/c8` | `7ebfbaf` | Household shopping list backend and Realtime |
| C9 | `chatgpt/c9` | `a9de43b` | SQLite offline journal/replay, clearing, photo upload |
| C10 | `chatgpt/c10` | `a8d98ce` | Entitlements, plan limits, bounded spending holds, fail-closed AI metering, RevenueCat webhook |
| C11 | `chatgpt/c11` | `4517ee1` | Account export/deletion, sanitized photo upload, privacy hardening |
| C12 | `chatgpt/c12` | `e44348e` | 20 original starter dishes |
| Backend QA | `chatgpt/backend-qa` | `86c52e9` | Shared Supabase database/Edge CI, QA pgTAP/HTTP checks, launch-readiness and food-safety records |
| Data integration | `chatgpt/data-integration` | `cc52974` | Complete `app/src/data/` adapter, offline runtime, person removal RPC, guest linking, resilience/cache tests and integration wiring docs |

### Inspected branches not merged

| Branch | Commit | Why not merged |
| --- | --- | --- |
| `chatgpt/security-audit` | `6a503b6` | Isolated audit probes; still contains pre-fix assertions for C10 (and needs re-check after latest C5/C11 fixes). Findings are tracked below. |
| `chatgpt/perf-audit` | `7f882dd` | Isolated benchmarks/report; findings are summarized below and remain follow-up work. |
| `chatgpt/food-safety-audit` | `a10f00d` | Isolated food-safety audit probes/report whose assertions deliberately reproduce unresolved unsafe behaviour; findings are listed below. |
| Probe branches (`chatgpt/backend-qa-*`, `chatgpt/c5-qa-probe`) | various | Disposable verification probes; integrated results are already covered by QA #13 and CI. |

Source `swarm/s1-s14` (`efffc7e`) is not backend; Angelo's destination frontend is preserved.

## Integration decisions and conflict resolutions

- Merged `source/main` into destination `main` first with `--allow-unrelated-histories` semantics
  via the merge tool. Conflicts in `.gitignore` and `TASKS.md` were resolved by keeping Angelo's
  frontend/documentation content and adding backend ignore rules.
- Imported the backend stack as merges of source branch tips rather than file copies, so the
  original Git history is preserved and no commits are duplicated.
- `supabase/functions/_shared/jpeg.mjs`: kept C11's `jpegDimensions` export while merging C5's
  metadata-stripping branch.
- `supabase/functions/_shared/backend.mjs`: combined C10's `PT402`/`PT503`/`42501` and
  metering mapping with C11's duplicate Storage/upload conflict mapping.
- `supabase/README.md`, `BACKEND_STATUS.md`, `README.md`: consolidated docs across C4–C12 and
  QA without dropping any feature section; README now describes the full repository.
- `app/`, `design/`, `BRAND.md`, `CONCEPT.md`, `PLAN.md`, `app/package.json`,
  `app/app.json`, `app/eas.json` and `app/package-lock.json` were left untouched by backend
  merges. `app/src/data/` is backend-owned and added as-is. `app/tsconfig.json` gained
  `"allowImportingTsExtensions": true` so the backend-owned `.ts`-specifier imports compile during
  the app typecheck; no other app config changed.
- Integration-only CI changes: added app typecheck and full Edge Function Deno checks, added the
  app `local-stack.test.mjs` flow to `database.yml`, pinned Supabase CLI `3.8.0` in the
  entitlements workflow, and widened branch triggers to `integration/**`.
- Exercised the QA request for C6 seafood/shellfish HTTP alias cases in
  `supabase/tests/integration/tonight.mjs`.
- Fixed the `plan(11)`/10-assertion mismatch in `supabase/tests/database/people_removal.test.sql`
  from the latest data-integration commits (also fixed in source `cc52974`); the assertion now
  uses `plan(10)` and passes on the integration stack.
- Fixed a nondeterministic `local-stack.test.mjs` assertion exposed by the destination database
  workflow: the new source-URL import creates a second dish, so the Tonight pick now asserts the
  selected dish is one of the two household dishes and excludes both for the `no_pick` check.

## How to incorporate subsequent source fixes (no duplicate commits)

Work in a clone of this destination repository with the source repository as a remote:

```sh
git remote add source https://github.com/thtsben2/butterthumb.git
git fetch source
git switch integration/backend-consolidation
git merge --no-ff source/chatgpt/<branch-name>
# resolve conflicts within backend-owned paths only
git commit
git push origin integration/backend-consolidation
```

- Merge the source branch tip (same commit SHAs) rather than copying files or cherry-picking; Git
  then brings only the new commits and preserves history without duplicates.
- Keep the stack order where branches depend on one another: C4 → C7 → C10 → C11; C5, C6, C8,
  C12, `chatgpt/backend-qa` and `chatgpt/data-integration` can be merged independently after C3.
- If a fix is made directly on the integration branch, keep it as its own commit and record the
  change here; do not rewrite already-pushed integration commits (no force-push).
- Update the SHA table above with the new source head, push to the same branch, and the existing
  pull request updates automatically with fresh checks. Keep the PR draft until QA sign-off and
  the human gates below.
- No force-pushes, no direct merge into `main`, and no edits to Angelo's frontend files without
  his review.

## Verification status

Source evidence confirmed in `thtsben2/butterthumb`:
- Shared/import/evaluation tests and Edge Deno checks pass on the individual branch heads.
- Backend QA probes passed: clean migrations from scratch, all pgTAP suites, HTTP checks, real
  Edge Runtime smoke tests, Stage 2 import → cook → propose → accept-version-2 loop, C8
  concurrency, C6 allergy-safety HTTP, C10 allowance/cap races, C11 privacy integration, and the
  `app/src/data` local-stack flow on the combined source probe.

Destination PR #4 checks are run by GitHub Actions on this branch (`checks`, `living recipes`,
`look`, `entitlements`, `database`, `c9-offline`, `c11-privacy`). On integration head `7810d6d`,
all 20 check jobs passed, including shared builds/tests, app typecheck, Edge Deno checks,
entitlements handlers and disposable-stack tests, full pgTAP + HTTP/Edge + `local-stack.test.mjs`
database checks, C9 offline tests and C11 privacy checks. The final head after merging the latest
data-integration delta is verified by the same checks. No secrets are present in the repo.

### Unresolved security and safety findings

1. **C8 (low, unresolved):** `tick_shopping_item` returns different errors for an existing foreign
   item (`42501 Household unavailable`) versus an unknown UUID (`List item unavailable`), exposing
   an item-existence oracle to outsiders. Fix belongs on `chatgpt/c8`.
2. **C6/C4 food safety (high, unresolved; `chatgpt/food-safety-audit` `a10f00d`):**
   - C6 allergen word expansion misses common compound food names: gluten→orzo, wheat→soy sauce,
     celery→vegetable stock, fish→Worcestershire sauce, sesame→hummus, tree nuts→pesto/marzipan,
     peanuts→satay sauce, egg→albumen, dairy→whey, gluten→malt vinegar. Unsafe Tonight picks are
     reproducible in `supabase/tests/database/food_safety_audit.test.sql`.
   - C4 serving suggestions can suggest ingredients whose hidden allergens are not matched
     (parmesan/dairy, orzo/gluten, pesto/tree nuts, hummus/sesame, satay/peanut).
   - C5 parser takes the last duration on a step with two durations (a 45-minute roast with a
     10-minute rest becomes a 10-minute timer; a 20-minute simmer with a 2-minute stir becomes
     2 minutes) and drops `Tip:`/`Note:` lines including safety guidance.
   - C4 allows a 1-minute timer on a safety-note step with no recorded timer; an imported 74°C
     instruction gets no `safetyNote`, so C4 can shorten its timer.
   - C7 Look does not send the step `safetyNote` to the provider or answer context (server copy
     still says to use a thermometer and never claims food is safe).
   - C12 only one raw-protein recipe has explicit cross-contamination guidance, and the content
     allergen note omits celery, mustard and compound ingredients (orzo, soy sauce, stock).
3. **C10/C11/C8/C5/C4/C9 performance and reliability findings (`chatgpt/perf-audit` `7f882dd`):**
   RevenueCat webhook can exceed Edge limits with sequential alias fetches; no API rate limiting;
   `ai_requests`/`shopping_list_tick_requests`/upload rows grow without retention/indexes; C11
   deletion/export scans `storage.objects` and repeats per batch; C5 `htmlToText` is super-linear
   on malformed HTML and large photo uploads approach Edge CPU/memory limits; C4 propose has no
   idempotency and makes sequential hops with the meter consumed before persistence; C6
   `tonight_pick` recomputes lexemes per call; C9 journal is rewritten per mutation.
4. **C8/C9/C11 frontend/backend gaps from `app/src/data/INTEGRATION_AUDIT.md`:** shopping-list
   ticker name, C6 `missing` linked to C8, and up-to-date Settings deletion wording. The C2
   person-removal RPC gap is resolved by the latest `chatgpt/data-integration` commits
   (`remove_household_person` migration/test and adapter); cookbook/Tonight/dish/list offline
   cold-start caches are now implemented in the data layer, while first-ever launch and
   server-only actions still require connectivity.

### Configuration and operator requirements

- **Supabase deployment:** apply all migrations from `supabase/migrations/` to the hosted project;
  deploy Edge Functions `import-recipe`, `propose`, `look`, `photo-upload`, `account-export`,
  `account-delete`, and `revenuecat-webhook` (deploy only the webhook with `--no-verify-jwt`).
- **Function secrets (never commit):** `OPENAI_API_KEY`, `BUTTERTHUMB_LOOK_MODEL`,
  `IMPORT_VISION_MODEL`, `REVENUECAT_WEBHOOK_AUTHORIZATION`, `REVENUECAT_SECRET_API_KEY`,
  `REVENUECAT_PLUS_ENTITLEMENT`, `REVENUECAT_HOUSEHOLD_ENTITLEMENT`, and
  `REVENUECAT_ACCEPT_SANDBOX=true` only in an isolated sandbox deployment. Supabase provides
  `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` to deployed functions.
- **Service-role operator RPCs:** run `set_ai_enabled(true)`, `set_ai_model_rate` for the
  configured Look and import models, `set_ai_spend_caps(...)`, `set_ai_request_bounds(...)` with
  worst-case token/attempt ceilings (including image input and model output limits), choose
  `set_plan_limit(...)` values and verify `household_plan` / `ai_cost_summary`. AI ships disabled
  and unset rates/bounds fail closed (`PT503`).
- **RevenueCat/App Store:** configure entitlement IDs, App Store products/prices, webhook URL and
  Authorization header, and use the Supabase user UUID as the App User ID; verify sandbox
  purchase, renewal, cancellation, expiry, restore and one-household Household linking.
- **Hosted Auth:** enable Anonymous Sign-Ins and Manual Linking for the guest-to-Apple/email
  upgrade flow (`supabase/config.toml` enables anonymous sign-ins for local stacks).
- **App wiring (Angelo/frontend):** add `@supabase/supabase-js`,
  `@react-native-async-storage/async-storage`, `expo-image-picker` or `expo-camera`,
  `expo-image-manipulator`, `expo-file-system`, `expo-sqlite`, `expo-apple-authentication`, a
  reconnect source (`expo-network` or `@react-native-community/netinfo`),
  `react-native-purchases` and speech recognition to `app/package.json`; create the bearer client
  and `createDataService` per `app/src/data/README.md`; wire the screens, auth deep links, photo
  conversion/orientation, offline lifecycle and Settings deletion wording per
  `app/src/data/INTEGRATION_AUDIT.md`. These are frontend-owned changes left for Angelo.
- **QA:** `butterthumb 4` QA sign-off on this destination PR and independent verification of the
  latest C5/C10/C11 heads remains a gate; the source probes already cover the integrated stack.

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
