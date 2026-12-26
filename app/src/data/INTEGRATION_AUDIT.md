# Frontend-to-backend integration audit

Scope: Angelo's `swarm/s1-s14` (PR #6), `TASKS.md`, `packages/shared` and all open backend PRs
(C4 #7, C5 #3, C6 #14, C7 #9, C8 #8, C9 #10, C10 #11, C11 #12) plus backend QA PR #13.
Only `app/src/data/` is changed here. Angelo's `app/src/screens/`, `app/src/app/`, `app/src/ui/`
and `app/package.json` were not edited.

## What this branch adds in `app/src/data`

| Module | Purpose |
|---|---|
| `data-service.ts` | `createDataService`: verifies session, finds/creates the active household, builds the online Supabase `Api`, wires C9's `createOfflineRuntime` when offline options are supplied, resolves `{actor, household}` factories for photo cache/uploader, exposes lifecycle/sign-out/clear/sync helpers (`dispose`, `runtime`, `resolveTick`) |
| `auth.ts` | Supabase Auth wrapper: Apple identity token, email magic link + code/session completion, anonymous "try it first", sign-out and auth-state listener |
| `households.ts` | RLS household list, first-run `create_household`, invite/create/accept/revoke RPCs |
| `photos.ts` | C11 `photo-upload` (sanitized JPEG, retry-safe upload ID; prefers C9's `photoUploader` when supplied), private bucket signed URL resolution, required-JPEG validation |
| `photo-cache.ts` (C9) | User-scoped `<documents>/butterthumb/<actor>/<household>/` JPEG cache; `toJpeg` converts HEIC/PNG and bakes orientation before persistence |
| `photo-upload.ts` (C9) | `createPhotoUploader`: posts the persisted JPEG to C11 `photo-upload` with durable mutation/upload ID, account-switch guard, and `SyncFailure` mapping |
| `runtime.ts` (C9) | `createOfflineRuntime`/`lifecycleWaker`: starts `offlineData` with AppState/reconnect wakeups, exposes `flush`/`pending`/`resolveTick`/`dispose`, and clears all actor journals/photos on `signOut`/`accountDeleted` |
| `supabase-api.ts` | Complete shared `Api` (all 15 methods) plus `dishes`, `versions`, `restoreVersion`, `removePerson`, `addListItem`, `plan`, `linkHouseholdSubscription`, `exportAccount`, `deleteAccount`, `uploadPhoto`, `subscribeList` |
| `mapping.ts` | Strict payload trimming/validation: snake_case table rows and camelCase RPC/Edge JSON are mapped to shared types; malformed replies throw `invalid_response` |
| `errors.ts` | One `DataError` model with codes (`unauthenticated`, `forbidden`, `conflict`, `limit_reached`, `ai_disabled`, `no_pick`, `consent_required`, `photo_required`, `unavailable`, `invalid_response`…) |
| `supabase-client.ts` | Structural client boundary; no key or SDK copy inside data layer; normalizes RPC/Edge errors and HTTP statuses |
| `offline.ts` (C9 extension) | Reused C9 journal/outbox; added `clear`/`clearAll` for logout/deletion, treats `DataError unavailable` as retryable so offline fallback works, and C9's secure-delete/account clearing guarantees |
| `tests/` | Combined Node unit/integration suite (integration, C9 offline/runtime/photo/account-data tests) + `local-stack.test.mjs` real-Supabase flow (skipped without `SUPABASE_STATUS_ENV`) |

## Backend contract findings and blockers

Working backend contracts (verified by reading the open PRs and QA integration probes):

- C2/C3 RPCs: `create_household`, `create_household_invite`/`accept`/`revoke`,
  `save_household_person`, `get_recipe`, `search_recipes`, `restore_recipe_version`,
  `save_recipe_cook`, `recipe_cooks`, `accept_recipe_proposal`, `reject_recipe_proposal`,
  `create_recipe`. All require the signed-in bearer session; household membership is checked
  server-side.
- C4 `propose` Edge Function: `{cookId, feedback}` → shared `Proposal`; requires C10 AI switch on
  (local-rules needs no model rate); stale cook/version returns 409.
- C5 `import-recipe`: `{householdId, text|url|photoBase64/photoKey}` → `{dishId, draft}`. Photo
  import now strips JPEG metadata before the provider, requires JPEG, and is fail-closed on C10
  metering unless `IMPORT_ALLOW_UNMETERED=true` is explicitly set on a pre-C10 local stack.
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

Gaps / backend follow-ups:

1. **Person deletion (C2):** `people` has only a select RLS policy and no delete grant/RPC.
   `SupabaseApi.removePerson` calls a delete and surfaces `DataError('forbidden',
   'Removing a person needs the C2 delete follow-up.')` when the server refuses. Needs a C2
   follow-up RPC/policy before Table's remove button can work on the real backend.
2. **Shopping list sync note:** `get_shopping_list` returns items only (no `ticked_by` name), so
   the preview line "Sam's already got the tomatoes." cannot be produced from C8 yet. Use a
   generic "List updated on another phone" or add ticker display name to C8.
3. **C6 `missing`:** always `[]` until a future shopping-list ingredient source is linked (per
   C6 README); Tonight must not promise missing ingredients yet.
4. **Cookbook / Tonight offline cache:** C9 caches individual `getDish` results, month cooks and
   the shopping list. It does not cache the full dish inventory or people; Cookbook/Tonight
   offline readiness needs an offline cache extension or last-loaded UI state.
5. **C10 operator setup:** AI ships disabled and model rates are unset; before Look/propose/photo
   import work on a real backend, set `set_ai_enabled(true)` and
   `set_ai_model_rate('gpt-4o-mini', …)` (or configured `IMPORT_VISION_MODEL`/Look model).
   RevenueCat purchase/restore and store products are app/native + operator configuration.
6. **C11 deletion wording:** shared households survive; Settings currently says "Removes all
   household data" — update to "Removes your account, recipes you cooked, and your photos; shared
   households stay for others." Retry `account-delete` while status is `processing`.
7. **C5/C7 real provider + link network verification** remain unverified (fake provider/fetch
   tests only; `OPENAI_API_KEY` and live URL smoke needed on hosted/local configured stack).

## Screen-by-screen report

Legend: **WORKING** = data-layer adapter exists and maps to real backend; **MOCK** = screen still
reads local preview/sample data; **MISSING** = frontend or backend work required; **DEVICE** =
needs real iPhone/backend verification.

| Screen / route | Current frontend state | Data-layer backend connection | Required action / status |
|---|---|---|---|
| `app/_layout.tsx`, `(tabs)/_layout.tsx` | **MOCK / MISSING**: always opens tabs; no auth gate, session restore, data provider or offline lifecycle | `createDataService` (with `offline: { db, photos, appState, subscribeReconnect, sessionActor }`), `auth.onChange`, `auth.current`, `dispose`, `flush`, `clearLocalData`, `runtime` | **Angelo:** create one Supabase client, hold `DataService` in context, show Onboarding when no session, build C9 runtime through `createDataService` options, wire AppState/network to `dispose`/`flush`, sign out clears all actor journals/photos. **DEVICE:** cold start/session restore, flight-mode kill/reconnect. |
| `OnboardingScreen` | **MOCK:** Apple/email handlers are `setTimeout` placeholders; "Try it first" is local only | `auth.signInWithApple`, `sendEmailLink`, `completeEmailLink`, `signInAnonymously`, `data.households.ensure`, `createDataService` | **Angelo:** add expo-apple-authentication + magic-link deep link listener; call auth then `createDataService` (ensures Home household); show real errors/loading. **DEVICE:** Apple sheet, email link, anonymous session. |
| `TonightScreen` | **MOCK:** `PREVIEW_PEOPLE`, `TONIGHT_PICKS`, `getDishBundle` | `data.api.tonight({eaterIds, mode, exclude})` → `getDish`/`dishes`, `people()`; `DataError('no_pick')` | **Angelo:** load people + tonight pick from backend; pass active eater IDs; exclude seen/rejected dish IDs on "Something else"; show empty/error/offline; `missing` currently always [] (C6 follow-up). **DEVICE:** allergy table with real people. |
| `TableScreen` | **MOCK:** `PREVIEW_PEOPLE`, local add/edit/remove, in/out IDs not persisted | `data.api.people()`, `savePerson()`; `removePerson` once C2 delete exists | **Angelo:** load/save people through Api; persist active eater IDs in app state/pass to Tonight; disable/remove only after backend delete follow-up; keep allergies typed, never guessed. **DEVICE:** edit allergies/update and kitchen flow. |
| `DishScreen` | **MOCK:** `getDishBundle`, `restoreVersionAsNew` local store; no load/error from backend | `data.api.getDish(id)` (photoUrl signed), `versions(dishId)`, `restoreVersion` | **Angelo:** load bundle on focus/refresh after history restore; show real loading/error/offline (C9 cached `getDish`); use `getDish` version/previous instead of sample runtime store. **DEVICE:** photo signed URL + restored version. |
| `dish/[id]/history.tsx` | **MOCK:** local `bundle.versions`, restore mutates runtime sample store | `data.versions(dishId)`, `data.restoreVersion(dishId, versionId)` | **Angelo:** fetch versions, call `restoreVersion` (new version never overwrites), refresh Dish screen; show errors/conflicts. |
| `AttemptsComparisonRoute` (`attempts/[dishId]`) | **MOCK:** `getDishById`/`getVersionsForDish`/`SAMPLE_COOKS`; feedback button hardcodes `cook-dec-20` | `getDish`, `data.versions`, `api.cooks(month)` | **Angelo:** load real dish/version/cook history; "Leave feedback" must pass the displayed dish/cook (or create a cook first), not hardcoded roast-chicken cook. |
| `AddDishModal` | **MOCK:** `parseImportInput` local preview, `setTimeout` save; photo picker is a toggle placeholder | `data.api.importDish({text|url|photoUri})`; `readPhoto` + C11 photo upload + C5 Edge function | **Angelo:** real link/text fields, camera/photo picker, convert/resize JPEG via readPhoto, call importDish, show server draft/error (unsafe_url, unreadable, provider/metering), refresh cookbook; no offline import (server required). **DEVICE:** real camera + live URL import. |
| `CookScreen` | **MOCK:** `resolveCookSession` previewData and fixed `cookId`; timers/session local; completion pushes mock cookId | `api.getDish(dishId)`, `data.versions`, `api.saveCook(SaveCookInput)` (offline queue) | **Angelo:** build session from real current version (allow restored versions); on completion call `saveCook` (with title, cookedAt, dish/version, eaters, feedback) and navigate to the real cookId; keep timers/sessionStore local; load errors/offline. **DEVICE:** timers survive lock, offline cook save. |
| `LookScreen` | **MOCK:** camera fallback is a placeholder; `handleCapture` waits 900 ms then shows preview verdict | `data.api.look({photoUri, versionId, stepId})`; requires `photoConsent === true` | **Angelo:** add expo-camera/image-picker + JPEG resize (≤2.8M base64 chars), explicit photo-processing consent stored before call, call look, render server `LookAnswer`, handle `unclear` retake, 402/503/offline, rescue addSeconds to session. **DEVICE:** real camera + provider configured; consent wording. |
| `AfterDinnerScreen` | **MOCK:** `getCookById`/`DEFAULT_PROPOSAL`/hardcoded roast changes; voice mic just toggles state; save is `setTimeout` | `api.saveCook` (if not already saved), `api.propose({cookId, feedback})`, `api.acceptProposal(id, edits)`, `api.rejectProposal` | **Angelo:** use real cook/dish/versions; call `propose` after cook is saved online; show returned changes; "Sounds good" calls `acceptProposal` with enabled/edited changes; Skip should leave recipe or reject proposal (no new version); note offline propose waits for online save; add real speech-to-text package. **DEVICE:** voice note, <10s flow, provider/metering. |
| `CookbookScreen` | **MOCK:** generated 500 dishes, `SAMPLE_DISHES`, `SAMPLE_COOKS`, fixed Dec 2026, hardcoded preview links | `data.dishes(query)` (search included), `api.cooks(month)`; `getDish` for detail | **Angelo:** load real dishes/summaries and cooks per selected UTC month; compute UI preset/dominantHex only in UI; remove quick preview links; map errors/empty/offline; 500-dish performance test with real data; offline list cache gap noted. |
| `ShoppingScreen` | **MOCK:** `PREVIEW_SHOPPING_ITEMS`, local toggle/undo/quick-add; no realtime | `api.list`, `api.tickItem` (offline queue/conflict), `data.addListItem({name, amount})`, `api.addDishToList`, `data.subscribeList` | **Angelo:** load list from `api.list`, optimistic tick + undo calls `tickItem`, QuickAdd calls `addListItem` (amount parsed to quantity/unit), subscribe realtime and reload, show offline/pending/conflicts/resolveTick; add "Add dish to list" action from Dish screen; replace preview ticker note (C8 gap). **DEVICE:** two-phone realtime tick, offline tick + undo. |
| `SettingsScreen` | **MOCK:** export/delete are notices placeholders; no sign-out/household/invite UI | `data.exportAccount()`, `data.deleteAccount()` (retry 202; treat retry 401 as completed deletion then clear/sign out locally), `data.signOut()`/`clearLocalData`/`runtime.accountDeleted()`, `data.households` invite/accept/revoke, `data.plan()` | **Angelo:** wire export (share/download JSON; signed photo URLs expire 15 min), destructive delete with retry loop and local clear/sign-out, sign-out wipes all actor journals + cached photos, household/invite management UI (create/join invite code), update "shared household survives" wording. **DEVICE:** hosted Auth delete + photo cleanup. |
| `PaywallScreen` | **MOCK:** hardcoded £ prices/trial, purchase/restore placeholders | `data.plan()` (read-only plan/limits/aiEnabled/end dates); `data.linkHouseholdSubscription()` after Household purchase | **Angelo:** RevenueCat SDK products/purchase/restore + entitlement mapping, show server plan/allowances; call linkHouseholdSubscription for Household purchase; operator config required. **DEVICE:** sandbox purchase/cancel/restore. |
| `DesignSystemScreen` | Pure preview/UI kit, no backend | None | No backend work; keep hidden from production navigation if desired. |
| Import/save/share/photo workflows across routes | **MOCK** photo/source plumbing | `uploadPhoto` returns Storage objectKey; signed URLs resolved by `getDish`/`cooks`; `photo-upload` requires JPEG conversion + orientation baked on device | **Angelo:** implement `readPhoto` with expo-image-manipulator/file-system; never pass raw HEIC/PNG; use returned objectKey. **DEVICE:** real camera photos, EXIF/GPS removal check, large-photo resize. |

## Automated verification

- Combined `app/src/data/tests/*.test.mjs` suite (Node 24) passes: **35 passed, 1 skipped**
  (local-stack test skipped without a stack), plus `tsc --noEmit --strict
  --noUncheckedIndexedAccess` on `app/src/data/*.ts`. It covers every shared `Api` method,
  auth/household/invite flows, photo upload/signed URL mapping, realtime subscription
  filter/unsubscribe, C8 tick/list/add contracts, C10 plan/link, C11 export/delete, offline
  queue + journal clear, C9 runtime/lifecycle/photo cache/upload/account-switch isolation, and
  error-status mapping (including PT402/PT503/conflict). The C9 offline workflow is green on the
  integration PR.
- **Real local Supabase stack: passed.** `local-stack.test.mjs` ran on a disposable probe merging
  the C4+C5+C6+C7+C8+C10+C11 stack with this branch and the backend QA database workflow
  (`chatgpt/backend-qa-data-probe`, commit `854bcd9`, database job `160695654574`, 3m 5s):
  clean migrations, desktop stack startup, real Auth admin/password sign-in, household/first-run
  create, import through the C5 Edge Function, recipe/version mapping, Tonight pick, Look bad
  photo (`unclear`), cook save with real C11 photo-upload + signed Storage URL, local-rules
  proposal/accept and restore, shopping list add/tick, household plan, account export, account
  deletion and post-deletion sign-in rejection. This run used pasted-text import, a bad-photo
  Look (no provider call) and local-rules proposal metering; real vision provider, live URL import
  and hosted deployment remain operator checks.
- The C9 `offline.ts` merge keeps its secure-delete/account-clearing guarantees and its existing
  offline/transport/account-data tests unchanged; `integration.test.mjs` additionally checks
  that `createDataService` resolves photo-cache factories for the active actor/household and
  disposes the offline runtime on clear/sign-out.
- **Outstanding real-device tests (cannot be proven by Node or local-stack tests):** real iPhone
  Supabase auth /Apple/email deep links, camera/image conversion + metadata strip on device,
  offline flight mode kill/relaunch/reconnect, two-phone realtime shopping list, RevenueCat
  sandbox purchase/restore/cancel/expire, hosted Edge Function deployment + `OPENAI_API_KEY` real
  Look/propose/photo-import runs, hosted account deletion/export.
