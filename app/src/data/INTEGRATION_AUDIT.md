# Frontend-to-backend integration audit

Scope: Angelo's `swarm/s1-s14` (PR #6), `TASKS.md`, `packages/shared` and all open backend PRs
(C4 #7, C5 #3, C6 #14, C7 #9, C8 #8, C9 #10, C10 #11, C11 #12, C12 #2) plus backend QA PR #13.
This branch changes `app/src/data/` and backend-owned files only:
`supabase/migrations/20261226170000_remove_household_person.sql`,
`supabase/tests/database/people_removal.test.sql` and `supabase/config.toml` (anonymous sign-ins).
Angelo's `app/src/screens/`, `app/src/app/`, `app/src/ui/`, `app/tsconfig.json` and
`app/package.json` were not edited; the exact changes requested from Angelo are below and in
[README.md](./README.md).

## What this branch adds in `app/src/data`

| Module | Purpose |
|---|---|
| `data-service.ts` | `createDataService`: verifies session, resolves/creates the active household, **caches household selection for offline cold start**, builds the online Supabase `Api` through a 401-refresh retry client, wires C9's `createOfflineRuntime` when offline options are supplied, resolves `{actor, household, currentActor}` factories for photo cache/uploader, wires AppState to Supabase auto-refresh, guards account switches and exposes lifecycle/sign-out/clear/sync helpers (`dispose`, `runtime`, `resolveTick`) |
| `auth.ts` | Supabase Auth: Apple identity token, email magic link + code/session completion, anonymous "try it first", **in-place guest upgrade (`linkWithApple`, `linkEmail`, `completeEmailChange`, `verifyEmailChange`)**, conflict mapping (`email_exists`, `identity_already_exists`), coalesced `refresh()`, sign-out (`{local:true}` for offline), lifecycle event listener; Hermes-safe deep-link parsing without `URL`/`URLSearchParams` |
| `households.ts` | RLS household list (with journal-backed cached fallback), first-run `create_household`, invite create/accept/revoke RPCs |
| `photos.ts` | C11 `photo-upload` (sanitized JPEG, retry-safe upload ID; prefers C9's `photoUploader`), private bucket signed URL resolution, required-JPEG validation, 401 → unauthenticated mapping |
| `ids.ts` | Hermes-safe v4 UUID fallback (`crypto.randomUUID`/`getRandomValues`, then `Math.random`); pass `expo-crypto`'s `randomUUID` as `newId` when available |
| `photo-cache.ts` (C9) | User-scoped `<documents>/butterthumb/<actor>/<household>/` JPEG cache; `toJpeg` converts HEIC/PNG and bakes orientation before persistence |
| `photo-upload.ts` (C9) | `createPhotoUploader`: posts persisted JPEG to C11 `photo-upload` with durable mutation/upload ID, account-switch guard, `SyncFailure` mapping (401 stays retryable for the outbox, carries status for UI mapping) |
| `runtime.ts` (C9) | `createOfflineRuntime`/`lifecycleWaker`: starts `offlineData` with AppState/reconnect wakeups, exposes `flush`/`pending`/`resolveTick`/`dispose`, and clears all actor journals/photos on `signOut`/`accountDeleted` |
| `supabase-api.ts` | Complete shared `Api` (all 15 methods) plus `dishes`, `versions`, `restoreVersion`, `removePerson` (now calls C2 `remove_household_person`), `addListItem`, `plan`, `linkHouseholdSubscription`, `exportAccount`, `deleteAccount`, `uploadPhoto`, `subscribeList`; 401 on cook/photo maps to `unauthenticated` |
| `mapping.ts` | Strict payload trimming/validation: snake_case table rows and camelCase RPC/Edge JSON mapped to shared types; malformed replies throw `invalid_response` |
| `errors.ts` | One `DataError` model with codes (`unauthenticated`, `forbidden`, `conflict`, `limit_reached`, `ai_disabled`, `no_pick`, `consent_required`, `photo_required`, `unavailable`, `invalid_response`…) |
| `supabase-client.ts` | Structural client boundary; `withSessionRefresh` replays queries/RPCs/Edge Functions/signed URLs once after a single coalesced refresh on HTTP 401; no keys or SDK copy inside data layer |
| `offline.ts` (C9 extension) | Reused C9 journal/outbox plus **offline cold-start caches**: household list/selection (reserved actor scope), Cookbook summaries/search, people, last 20 Tonight picks per input, dish bundles, version history, month cooks and shopping list; secure-delete/account clearing guarantees preserved |
| `tests/` | 48-test Node 24 suite (46 unit/integration passed, 2 real-stack tests skipped without `SUPABASE_STATUS_ENV`) covering every adapter, mapping/error, guest linking, session refresh/account-switch races, AppState, offline cold start, C8/C9/C10/C11 flows and an Expo/Hermes Node-API guard; plus `local-stack.test.mjs` real-Supabase flow |

## Backend contract findings and changes

Working backend contracts (verified by reading the open PRs, local tests and QA integration probes):

- C2/C3 RPCs: `create_household`, `create_household_invite`/`accept`/`revoke`,
  `save_household_person`, `get_recipe`, `search_recipes`, `restore_recipe_version`,
  `save_recipe_cook`, `recipe_cooks`, `accept_recipe_proposal`, `reject_recipe_proposal`,
  `create_recipe`. All require the signed-in bearer session; household membership is checked
  server-side.
- **C2 follow-up in this branch:** `remove_household_person(household uuid, person uuid)` is a
  member-checked SECURITY DEFINER RPC (direct table DELETE stays denied), removes only a person
  in the caller's household, returns 42501 for missing/foreign ids, and is granted to
  `authenticated`. pgTAP `people_removal.test.sql` (10 assertions) covers direct-delete denial,
  removal, repeated removal and cross-household refusal. `SupabaseApi.removePerson(id)` calls
  it; the local-stack flow covers it end-to-end.
- **Anonymous guest migration:** `supabase/config.toml` enables
  `[auth] enable_anonymous_sign_ins = true` for local stacks. `auth.linkWithApple` calls
  `linkIdentity({ provider: 'apple', token, nonce })` then refreshes the session; `auth.linkEmail`
  calls `updateUser({ email })` (with `emailRedirectTo`) and returns confirmation state;
  `completeEmailChange`/`verifyEmailChange` confirm via `verifyOtp`. Same-user-id upgrades keep
  the guest's household/data. Hosted projects must enable Anonymous Sign-Ins and Manual Linking
  (for Apple); those settings are operator configuration, not repo secrets.
- C4 `propose` Edge Function: `{cookId, feedback}` → shared `Proposal`; requires C10 AI switch on
  (local-rules needs no model rate); stale cook/version returns 409.
- C5 `import-recipe`: `{householdId, text|url|photoText|photoBase64/photoKey}` → `{dishId, draft}`.
  **All paths validate an optional `url` source link** with the shared URL guard (http/https,
  no credentials, no localhost/private hosts, ≤2048 chars); an unsafe link returns 422
  `unsafe_url` instead of being stored. Photo imports strip JPEG metadata before the provider
  and require JPEG (422 `photo_unreadable`); photo metering fails closed without C10 RPCs
  unless `IMPORT_ALLOW_UNMETERED=true` is deliberately set.
- C6 `tonight_pick(household, eater_ids, mode, exclude_dishes)` → `TonightPick` JSON or SQL null;
  empty eaters / unverifiable allergy / no candidate returns null (`no_pick` in data layer).
- C7 `look`: `{versionId, stepId, jpeg, consent:true}` → server-authored `LookAnswer`; invalid
  photo returns `unclear`; missing provider config 503; provider failure 502; no photo stored.
- C8 shopping list: `get_shopping_list`, `add_recipe_to_list`, `add_shopping_list_item`,
  `tick_shopping_item`; Realtime publication on `shopping_list_items` (`replica identity full`),
  subscribe with filter `household_id=eq.<uuid>` and reload through `get_shopping_list`.
- C10 `household_plan(household)` read-only plan JSON; `link_household_subscription(household)`;
  AI gate errors PT402 (allowance) / PT503 (off switch or missing rate).
- C11 `photo-upload` (`{householdId, uploadId, jpeg}` → `{objectKey}`), `account-export` JSON,
  `account-delete` (`{confirm:true}` → `{status:'deleted'|'processing'}`); direct authenticated
  Storage inserts are disabled; private photos need short-lived signed URLs.

Gaps status:

1. **Person deletion (resolved):** new C2 follow-up RPC/migration + pgTAP + data adapter +
   local-stack test. Table's remove action can now be wired to `data.removePerson(id)`.
2. **Shopping list sync note (remaining, C8):** `get_shopping_list` returns items only (no
   `ticked_by` display name), so "Sam's already got the tomatoes." cannot be produced from C8
   yet. Use a generic "List updated on another phone" until C8 returns a ticker name.
3. **C6 `missing` (remaining, C6):** always `[]` until a shopping-list ingredient source is
   linked (per C6 README); Tonight must not promise missing ingredients yet. The data layer now
   caches last Tonight results for offline, but does not invent `missing`.
4. **Cookbook/Tonight offline cold start (resolved in data layer):** household cache +
   Cookbook/people/Tonight/dish/version/list/cooks caches. First-ever launch still needs one
   online bootstrap; server-only actions (import, Look, propose/accept, plan, export/delete,
   invites, photo upload outside a queued cook) still require connectivity.
5. **Operator setup (remaining):** AI ships disabled and model rates are unset; set
   `set_ai_enabled(true)` and `set_ai_model_rate('gpt-4o-mini', …)` (or configured
   `IMPORT_VISION_MODEL`/Look model) before Look/propose/photo import. Enable Anonymous Sign-Ins
   and Manual Linking for guest Apple linking in hosted Auth; configure RevenueCat products,
   webhook secrets and entitlement IDs in the dashboard/app. No keys belong in the repo.
6. **C11 deletion wording (frontend):** shared households survive; Settings says "Removes all
   household data" — change to "Removes your account, recipes you cooked, and your photos;
   shared households stay for others." Retry `account-delete` while `processing`; treat a retry
   401 as completed deletion, clear local data and sign out locally.
7. **C5/C7 real provider, live URL and hosted deployment (remaining):** fake provider/fetch and
   local-stack checks pass; a real `OPENAI_API_KEY` Look/photo-import run, live public URL fetch
   and hosted Edge Functions remain operator/device checks. C5 source-link validation is
   implemented and covered by unit tests, the real local Edge Function flow and the C5 PR CI.

## Screen-by-screen report

Legend: **WORKING** = data-layer adapter exists and maps to real backend; **MOCK** = screen still
reads local preview/sample data; **MISSING** = frontend or backend work required; **DEVICE** =
needs real iPhone/backend verification.

| Screen / route | Current frontend state | Data-layer backend connection | Required action / status |
|---|---|---|---|
| `app/_layout.tsx`, `(tabs)/_layout.tsx` | **MOCK / MISSING**: always opens tabs; no auth gate, session restore, DataService provider or lifecycle | `createDataService` (with `appState`, `newId`, `offline: { db, photos, online, subscribeReconnect, sessionActor }`), `auth.current`/`onChange`/`completeEmailLink`/`completeEmailChange`, `dispose`, `flush`, `clearLocalData`, `runtime` | **Angelo:** create one Supabase client (PKCE/AsyncStorage), add packages + `allowImportingTsExtensions` (see README), hold `DataService` in context, show Onboarding when no session, rebuild `DataService` when the auth user id changes, wire `dispose()` on unmount/household change, `appState` for refresh, sign out clears actor data. **WORKING/DATA:** offline cold start, 401 refresh retry, account-switch guard. **DEVICE:** cold start/session restore, flight-mode kill/reconnect. |
| `OnboardingScreen` | **MOCK:** Apple/email handlers are `setTimeout` placeholders; "Try it first" is local only | `auth.signInWithApple`, `sendEmailLink`, `completeEmailLink`, `signInAnonymously`, `linkWithApple`, `linkEmail`, `completeEmailChange`, `verifyEmailChange`, `createDataService` | **Angelo:** add expo-apple-authentication + magic-link deep-link listener; "Try it first" calls `signInAnonymously` then `createDataService`. For a guest, use `linkWithApple` / `linkEmail` (see README guest section); on `DataError` conflict (`email_exists`/`identity_already_exists`) prompt existing-account sign-in and optionally invite/accept to preserve guest household. Show real loading/errors/offline retry. **DEVICE:** Apple sheet, email link, anonymous session, confirmation link. |
| `TonightScreen` | **MOCK:** `PREVIEW_PEOPLE`, `TONIGHT_PICKS`, `getDishBundle` | `data.api.tonight({eaterIds, mode, exclude})`, `data.api.people()`, `data.api.getDish`; all cached for offline cold start; `DataError('no_pick')` | **Angelo:** load people + tonight pick from backend; pass active eater IDs; exclude seen/rejected IDs on "Something else"; show empty/error/offline; `missing` currently always [] (C6 follow-up). **DEVICE:** allergy table with real people. |
| `TableScreen` | **MOCK:** `PREVIEW_PEOPLE`, local add/edit/remove, in/out IDs not persisted | `data.api.people()`, `savePerson()`, `data.removePerson(id)` (new C2 RPC) | **Angelo:** load/save people through Api; persist active eater IDs in app state/pass to Tonight; enable remove using `data.removePerson` with optimistic/error handling; keep allergies typed, never guessed. **DEVICE:** edit allergies/update and kitchen flow. |
| `DishScreen` | **MOCK:** `getDishBundle`, `restoreVersionAsNew` local store; no load/error from backend | `data.api.getDish(id)` (photoUrl signed), `data.versions(dishId)`, `data.restoreVersion(dishId, versionId)`; dish/versions cached offline | **Angelo:** load bundle on focus/refresh after history restore; show real loading/error/offline; use `getDish` version/previous instead of sample runtime store; restore/network shows errors. **DEVICE:** photo signed URL + restored version. |
| `dish/[id]/history.tsx` | **MOCK:** local `bundle.versions`, restore mutates runtime sample store | `data.versions(dishId)` (cached), `data.restoreVersion(dishId, versionId)` | **Angelo:** fetch versions, call `restoreVersion` (new version never overwrites), refresh Dish screen; show errors/conflicts; offline shows cached history, restore waits for online. |
| `AttemptsComparisonRoute` (`attempts/[dishId]`) | **MOCK:** `getDishById`/`getVersionsForDish`/`SAMPLE_COOKS`; feedback button hardcodes `cook-dec-20` | `getDish`, `data.versions`, `api.cooks(month)`; cached | **Angelo:** load real dish/version/cook history; "Leave feedback" must pass the displayed dish/cook (or create a cook first), not hardcoded roast-chicken cook. |
| `AddDishModal` | **MOCK:** `parseImportInput` local preview, `setTimeout` save; photo picker is a toggle placeholder | `data.api.importDish({text|url|photoUri})`; `readPhoto` + C11 photo upload + C5 Edge function; source URL validated on every C5 path | **Angelo:** real link/text fields, camera/photo picker, convert/resize JPEG via readPhoto, call importDish, show server draft/error (`unsafe_url`, `unreadable`, `photo_unreadable`, provider/metering), refresh cookbook; no offline import (server required). **DEVICE:** real camera + live URL import. |
| `CookScreen` | **MOCK:** `resolveCookSession` previewData and fixed `cookId`; timers/session local; completion pushes mock cookId | `api.getDish(dishId)`, `data.versions`, `api.saveCook(SaveCookInput)` (offline queue; durable mutation ID + photo cache) | **Angelo:** build session from real current version (allow restored versions); on completion call `saveCook` (title, cookedAt, dish/version, eaters, feedback) and navigate to the real cookId; keep timers/sessionStore local; load errors/offline. **DEVICE:** timers survive lock, offline cook save after kill/relaunch. |
| `LookScreen` | **MOCK:** camera fallback placeholder; `handleCapture` waits 900 ms then shows preview verdict | `data.api.look({photoUri, versionId, stepId})`; requires `photoConsent === true` | **Angelo:** add expo-camera/image-picker + JPEG resize (≤2.8M base64 chars), explicit photo-processing consent stored before call, call look, render server `LookAnswer`, handle `unclear` retake, 402/503/offline, rescue addSeconds to session. **DEVICE:** real camera + provider configured; consent wording. |
| `AfterDinnerScreen` | **MOCK:** `getCookById`/`DEFAULT_PROPOSAL`/hardcoded roast changes; voice mic just toggles state; save is `setTimeout` | `api.saveCook` (if not already saved), `api.propose({cookId, feedback})`, `api.acceptProposal(id, edits)`, `api.rejectProposal` | **Angelo:** use real cook/dish/versions; call `propose` after cook is saved online; show returned changes; "Sounds good" calls `acceptProposal` with enabled/edited changes; Skip leaves recipe or rejects proposal (no new version); note offline propose waits for online save; add real speech-to-text package. **DEVICE:** voice note, <10s flow, provider/metering. |
| `CookbookScreen` | **MOCK:** generated 500 dishes, `SAMPLE_DISHES`, `SAMPLE_COOKS`, fixed Dec 2026, hardcoded preview links | `data.dishes(query)` + `api.searchDishes` (cached offline), `api.cooks(month)` (cached), `getDish` for detail | **Angelo:** load real dishes/summaries and cooks per selected UTC month; compute UI preset/dominantHex only in UI; remove quick preview links; map errors/empty/offline from caches; 500-dish performance test with real data. **DATA:** offline Cookbook/search cache now present. |
| `ShoppingScreen` | **MOCK:** `PREVIEW_SHOPPING_ITEMS`, local toggle/undo/quick-add; no realtime | `api.list` (cached), `api.tickItem` (offline queue/conflict), `data.addListItem({name, amount})`, `api.addDishToList`, `data.subscribeList` | **Angelo:** load list from `api.list`, optimistic tick + undo calls `tickItem`, QuickAdd calls `addListItem` (amount parsed to quantity/unit), subscribe realtime and reload, show offline/pending/conflicts/resolveTick; add "Add dish to list" action from Dish screen; replace preview ticker note (C8 gap). **DEVICE:** two-phone realtime tick, offline tick + undo. |
| `SettingsScreen` | **MOCK:** export/delete notices placeholders; no sign-out/household/invite UI | `data.exportAccount()`, `data.deleteAccount()` (retry 202; treat retry 401 as completed deletion then clear/sign out locally), `data.signOut()`/`signOut({local:true})`/`clearLocalData`, `data.households` invite/accept/revoke, `data.plan()` | **Angelo:** wire export (share JSON; signed photo URLs expire 15 min), destructive delete with retry loop and local clear/sign-out, offline-safe local sign-out, household/invite management UI (create/join invite code), "Upgrade guest account" entry (README guest section), update "shared household survives" wording. **DEVICE:** hosted Auth delete + photo cleanup. |
| `PaywallScreen` | **MOCK:** hardcoded £ prices/trial, purchase/restore placeholders | `data.plan()` (read-only plan/limits/aiEnabled/end dates); `data.linkHouseholdSubscription()` after Household purchase | **Angelo:** RevenueCat SDK products/purchase/restore + entitlement mapping, show server plan/allowances; call linkHouseholdSubscription for Household purchase; operator config required. **DEVICE:** sandbox purchase/cancel/restore. |
| `DesignSystemScreen` | Pure preview/UI kit, no backend | None | No backend work; keep hidden from production navigation if desired. |
| Import/save/share/photo workflows across routes | **MOCK** photo/source plumbing | `uploadPhoto` returns Storage objectKey; signed URLs resolved by `getDish`/`cooks`; `photo-upload` requires JPEG conversion + orientation baked on device | **Angelo:** implement `readPhoto` with expo-image-manipulator/file-system; never pass raw HEIC/PNG; use returned objectKey; pass `actor`/`currentActor` to `createPhotoUploader` via the factory context. **DEVICE:** real camera photos, EXIF/GPS removal check, large-photo resize. |

## Automated verification

- Combined `app/src/data/tests/*.test.mjs` suite (Node 24) passes: **46 passed, 2 skipped**
  (local-stack tests skipped without a stack), and `tsc --noEmit --strict
  --noUncheckedIndexedAccess` on `app/src/data/*.ts` passes. It covers every shared `Api`
  method, auth/household/invite flows, guest Apple/email linking + conflicts, coalesced refresh
  and single 401 retry (queries/RPCs/Edge Functions/signed URLs), session-expiry mapping,
  AppState auto-refresh, account-switch guard, offline cold start and Cookbook/people/Tonight/
  dish/version/list/cook caches, photo upload/signed URLs, realtime filter/unsubscribe, C8
  tick/list/add, C10 plan/link, C11 export/delete, offline outbox/clearing, C9 runtime/photo
  cache/account isolation, PT402/PT503/conflict/401 error mapping, and an Expo/Hermes guard
  that runtime `.ts` modules contain no `Buffer`, `process.env`, `new URL`,
  `URLSearchParams`, `node:` imports or `require()`.
- C9 `offline.ts` secure-delete/account-clearing tests remain passing; `integration.test.mjs`
  also checks the new person-removal RPC and `createDataService` offline runtime wiring.
- C5 PR #3 (`f229b83` + provider-usage follow-up `014769b`) checks are 4/4 green, including
  `deno test metering.test.ts photo.test.ts source.test.ts` and the shared/edge build. The
  source URL tests cover valid links, trimmed links, blank/absent links, `javascript:`, `data:`,
  `file:`, localhost/private hosts, credentials, malformed URLs and the 2048-character cap.
- **Real local Supabase stack: passed.** Disposable probe
  `chatgpt/backend-qa-data-gaps-probe` (commit `81b6f5d`, database job
  https://github.com/thtsben2/butterthumb/actions/runs/51979288498/job/160711780017, 2m 49s)
  merged this branch with the C4+C5+C6+C7+C8+C10+C11 stack (including C5 `014769b`) and the
  backend QA `database.yml` workflow. The green log covers clean migrations (including the 10
  new `people_removal` pgTAP assertions), all existing pgTAP/handler/HTTP suites, the real
  `import-recipe` Edge Runtime smoke, and `app/src/data/tests/local-stack.test.mjs` **2/2
  passed**: real import + C5 source-link validation (`javascript:` → 422 `unsafe_url`; valid
  link stored and read back), cook + C11 photo upload/signed Storage URL, propose → accept →
  restore, shopping list, plan, C2 person removal, export/delete, and anonymous signup + email
  linking with the same user id and household/person preserved. That run used pasted-text
  import, a bad-photo Look (no provider call) and local-rules proposal metering; real vision
  provider, live URL import, hosted Apple/manual linking and hosted deployment remain operator
  checks.
- **Outstanding real-device tests (cannot be proven by Node or local-stack tests):** real iPhone
  Supabase auth /Apple/email deep links, real camera HEIC→JPEG conversion and metadata strip on
  device, offline flight-mode kill/relaunch/reconnect, two-phone realtime shopping list,
  RevenueCat sandbox purchase/restore/cancel/expire, hosted Edge Functions + `OPENAI_API_KEY`
  Look/propose/photo-import runs, hosted account deletion/export. No recipe was physically
  cooked or tasted as part of this work.
