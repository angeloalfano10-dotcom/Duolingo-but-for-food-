# Frontend-to-backend integration audit

Scope: Angelo's current revamped frontend in
`angeloalfano10-dotcom/Duolingo-but-for-food-` (destination `main` `a8a9736` and the consolidated
`integration/backend-consolidation` branch), `TASKS.md`, `packages/shared`, and all open backend
work (C1–C12, backend QA #13 and this data-integration branch). This branch changes
`app/src/data/`, the additive optional `ListItem.tickedByName` in `packages/shared` and
`TASKS.md`; corresponding backend fixes are on source branches `chatgpt/c8` (`eef5617`) and
`chatgpt/c6` (`333577e`). Angelo's `app/src/screens/`, `app/src/app/`, `app/src/ui/`,
`app/src/core/`, `app/tsconfig.json`, `app/package.json` and `app/app.json` were not edited by
this branch; the exact changes requested from Angelo are below and in [README.md](./README.md).

> **Status update (backend integration readiness PR #8):** the frontend integration draft
> `feature/frontend-integration` (PR #9, base `integration/backend-consolidation` at `6db606f`)
> now wires the screens to `createDataService` with PKCE auth, household bootstrap, SQLite
> offline runtime, Realtime shopping list, photo conversion/upload, imports, Tonight, Look,
> proposals and account settings. The sections below describe the original pre-PR-#9 audit and
> remain useful for local-only fields and screen mapping; use
> [FRONTEND_BACKEND_CONTRACT_MATRIX.md](./FRONTEND_BACKEND_CONTRACT_MATRIX.md) for the current
> contract/gap matrix and [BACKEND_INTEGRATION_READINESS.md](./BACKEND_INTEGRATION_READINESS.md)
> for the delivery/verification record.

## Current destination frontend state

The revamp is **local-first mock UI**, not backend-wired:

- `app/src/app/_layout.tsx` wraps `ThemeProvider` → `ButterthumbProvider` → Expo Router `Stack`.
  Routes: `(tabs)/index` (Tonight), `(tabs)/cookbook`, `(tabs)/shopping`, `add-dish`,
  `dish/[id]`, `dish/[id]/history`, `attempts/[dishId]`, `cook/[id]`, `look/[id]`,
  `after-dinner/[cookId]`, `table`, `onboarding`, `paywall`, `settings`, `design-system`.
- `app/src/core/store.tsx` (`useButterthumb()`) holds `Dish`, `Version`, `Cook`, `Person`,
  `Dishlist`, `KitchenProfile`, `ShoppingItem`, `PatternInsight`, seeded from
  `core/seedData.ts` and saved to `localStorage`/memory via `core/storage.ts`
  (`butterthumb_state_v1`). Every screen reads and mutates this local store.
- There is **no auth/session screen, no DataService provider, no account UI, no realtime, no
  offline queue and no backend RPC call** in the revamped screens. `SettingsScreen` only checks
  `EXPO_PUBLIC_SUPABASE_URL` for a "ready" label; `PaywallScreen` is a static waitlist;
  `AddDishModal` fabricates drafts; `LookScreen` returns a preview verdict after 850 ms;
  `CookScreen`/`DishScreen` navigate with synthetic `cook-${dish.id}-${Date.now()}` ids;
  `AfterDinnerScreen` calls local `parseFeedbackToProposal` + `acceptProposal`/`logCook`.
- `app/src/app.json` has scheme `butterthumb`, iOS bundle id `app.butterthumb.ios`, plugins
  `expo-router` and `expo-font` only. `app/package.json` has no Supabase/SQLite/photo/Apple/
  purchase/speech/network packages yet. `app/tsconfig.json` already has
  `allowImportingTsExtensions: true` on the consolidated branch.

## What the data layer adds in `app/src/data`

| Module | Purpose |
|---|---|
| `data-service.ts` | `createDataService`: verifies session, resolves/creates active household, caches household selection for offline cold start, builds the signed-in Supabase `Api` behind a coalesced 401-refresh retry client, wires C9's offline runtime when supplied, resolves `{actor, household, currentActor}` factories for photo cache/uploader, wires AppState auto-refresh, guards account switches, exposes `dispose`, `runtime`, `signOut`, `clearLocalData`, `pending`, `resolveTick`, `flush` |
| `auth.ts` | Apple token sign-in, email magic link + code/session completion, anonymous guest sessions, in-place guest upgrades (`linkWithApple`, `linkEmail`, `completeEmailChange`, `verifyEmailChange`), link-conflict mapping (`email_exists`/`identity_already_exists`), coalesced `refresh()`, sign-out (`{local:true}` for offline), lifecycle listener, Hermes-safe deep-link parsing |
| `households.ts` | RLS household list with journal-backed cached fallback, `create_household`, invite create/accept/revoke RPCs |
| `photos.ts` | C11 `photo-upload` sanitized JPEG upload with retry-safe upload ids (prefers C9's account-switch-guarded uploader), private-bucket signed URL resolution, JPEG validation, 401 → unauthenticated |
| `ids.ts` | Hermes-safe v4 UUID fallback (`crypto.randomUUID`/`getRandomValues`, then `Math.random`) |
| `photo-cache.ts` (C9) | User-scoped `<documents>/butterthumb/<actor>/<household>/` JPEG cache; `toJpeg` converts HEIC/PNG and bakes orientation |
| `photo-upload.ts` (C9) | `createPhotoUploader`: posts persisted JPEG to C11 `photo-upload`, account-switch guard, `SyncFailure` mapping |
| `runtime.ts` (C9) | `createOfflineRuntime`/`lifecycleWaker`: starts `offlineData` on AppState/reconnect wakeups, exposes `flush`/`pending`/`resolveTick`/`dispose`, clears all actor journals/photos on sign-out/deletion |
| `supabase-api.ts` | Complete shared `Api` (all 15 methods) plus `dishes(query)`, `versions`, `restoreVersion`, `removePerson` (C2 `remove_household_person`), `addListItem`, `plan`, `linkHouseholdSubscription`, `exportAccount`, `deleteAccount`, `uploadPhoto`, `subscribeList`; strict response validation and error mapping |
| `mapping.ts` | Snake_case table rows and camelCase RPC/Edge JSON mapped to shared types; malformed replies throw `invalid_response`; preserves optional `ListItem.tickedByName` |
| `list-remote.ts` | C8 list transport: `get_shopping_list` + item `version` reads, `tick_shopping_item` with `expected_version` and durable `mutation_id`; preserves optional `tickedByName`, rejects malformed names |
| `errors.ts` | `DataError` codes (`unauthenticated`, `forbidden`, `conflict`, `limit_reached`, `ai_disabled`, `no_pick`, `consent_required`, `photo_required`, `unavailable`, `invalid_response`, …) |
| `supabase-client.ts` | Structural client boundary; `withSessionRefresh` replays queries/RPCs/Edge Functions/signed URLs once after a single coalesced refresh on HTTP 401 |
| `offline.ts` (C9 extension) | Journal/outbox plus offline cold-start caches: household list/selection, Cookbook summaries/search, people, last 20 Tonight picks per input, dish bundles, version history, month cooks and shopping list; secure-delete/account clearing; optional `tickedByName` cached with list items |
| `tests/` | Node 24 suite covering every adapter, mapping/error, guest linking, session refresh/account-switch races, AppState, offline cold start, C3/C8/C9/C10/C11 flows and an Expo/Hermes Node-API guard; plus `local-stack.test.mjs` real-Supabase flow |

## Backend contracts verified and changed in source

- C2/C3 RPCs: `create_household`, `create_household_invite`/`accept`/`revoke`,
  `save_household_person`, `get_recipe`, `search_recipes`, `restore_recipe_version`,
  `save_recipe_cook`, `recipe_cooks`, `accept_recipe_proposal`, `reject_recipe_proposal`,
  `create_recipe`. All need the signed-in bearer session; household membership is checked
  server-side. `search_recipes` is a plain search over household dishes; the revamped Cookbook's
  custom query shortcuts (`allergen-free`, `under N min`, `quick`, `easy/medium/project`) are
  **not** backend search syntax — apply them client-side to the loaded summaries or extend the
  backend later.
- C2 follow-up: `remove_household_person(household uuid, person uuid)` is a member-checked
  SECURITY DEFINER RPC (direct table DELETE stays denied), returns 42501 for missing/foreign ids,
  granted to `authenticated`; `data.removePerson(id)` calls it. pgTAP `people_removal.test.sql`
  (10 assertions) and the real-stack flow cover it.
- C4 `propose` Edge Function: `{cookId, feedback}` → shared `Proposal`; requires C10 AI switch on
  (local-rules needs no model rate); stale cook/version returns 409. A proposal always accepts
  into a **new** version; nothing overwrites old versions. A cook must be saved online first.
- C5 `import-recipe`: `{householdId, text|url|photoText|photoBase64/photoKey}` → `{dishId,draft}`;
  the data layer returns the `dishId` then reads `api.getDish(dishId)`. Every path validates an
  optional `url` source link (http/https, no credentials, no localhost/private hosts, ≤2048
  chars); unsafe links return 422 `unsafe_url`. Photo imports require JPEG (422
  `photo_unreadable`), strip metadata before the provider, and meter through C10 (fail closed
  unless `IMPORT_ALLOW_UNMETERED=true` is deliberately set). There is no offline import.
- C6 `tonight_pick(household, eater_ids, mode, exclude_dishes)` → `TonightPick` JSON or SQL null;
  empty/null eaters, unverifiable allergy text or no candidate returns null (`no_pick` in data
  layer). Every eater must belong to the household. Allergy screening runs before ranking against
  the shared allergen dictionary (C4/C6 food-safety migration). **Missing integration (fixed in
  source `chatgpt/c6` `333577e`):** `20261226166000_tonight_missing_ingredients.sql` computes
  `missing` for the chosen dish from the household's C8 shopping list — only items with
  `ticked = false` and `probably_have = false`, matched case-insensitively by substring in
  either direction against recipe ingredient names, deduplicated in recipe order, lowercase
  ingredient names returned. It is guarded with `to_regclass('public.shopping_list_items')` so
  C6 still works when deployed without C8; it keeps the C6 rate limiter when present and
  supersedes earlier `tonight_pick` definitions (coordinate future food-safety edits to
  `tonight_pick` with this migration). It never returns shopping-list row names, amounts,
  tickers or another household's items.
- C7 `look`: `{versionId, stepId, jpeg, consent:true}` → server-authored `LookAnswer`; invalid
  photo returns `unclear`; missing provider config 503; provider failure 502; no photo stored;
  data layer requires `photoConsent === true` and rejects base64 over 2.8M chars.
- C8 shopping list: `get_shopping_list`, `add_recipe_to_list`, `add_shopping_list_item`,
  `tick_shopping_item`; Realtime publication on `shopping_list_items` (`replica identity full`),
  subscribe with filter `household_id=eq.<uuid>` and reload through `get_shopping_list`.
  **Oracle fix + ticker display name (fixed in source `chatgpt/c8` `eef5617`):**
  `tick_shopping_item` now returns the identical `42501 List item unavailable.` for an existing
  item in a foreign household and for an unknown UUID (no membership check before the error);
  `get_shopping_list` is SECURITY DEFINER after its membership check and returns optional
  `tickedByName` = trimmed `raw_user_meta_data->>'full_name'`/`'name'`/`'display_name'` of the
  ticker, only while `ticked` is true, omitted when blank/missing. Emails and user ids are never
  returned. Shared `ListItem.tickedByName?: string` is additive; `parseListItem`, `mapListItem`,
  `listRemote` and offline caching preserve it. There is **no C8 delete-list-item RPC**;
  `clear checked` and `repeat shop` remain UI/derived actions (`repeat shop` can call
  `api.addDishToList`).
- C10 `household_plan(household)` read-only plan JSON; `link_household_subscription(household)`;
  AI gate errors PT402 (allowance) / PT503 (off switch or missing rate); operator RPCs
  `set_ai_enabled`, `set_ai_model_rate`, `set_ai_spend_caps`, `set_ai_request_bounds`,
  `set_plan_limit`.
- C11 `photo-upload` (`{householdId, uploadId, jpeg}` → `{objectKey}`), `account-export` JSON,
  `account-delete` (`{confirm:true}` → `{status:'deleted'|'processing'}`); direct authenticated
  Storage inserts are disabled; private photos need short-lived signed URLs.

## Gaps status

1. **Person deletion (resolved):** C2 follow-up RPC/migration + pgTAP + data adapter +
   real-stack test. Table's remove action can now call `data.removePerson(id)`.
2. **Shopping list ticker display name (resolved in source C8):** `get_shopping_list` returns
   optional `tickedByName`; data layer maps/caches it. Destination PR #4 import of `chatgpt/c8`
   `eef5617` is pending butterthumb 6. Show the name only when ticked; otherwise use a generic
   household-updated note.
3. **C6 `missing` linked to C8 (resolved in source C6):** backend now fills `missing` from the
   household list; data layer caches the returned array. Destination PR #4 import of
   `chatgpt/c6` `333577e` is pending butterthumb 6. Offline, cached picks reflect the last server
   answer; recompute from cached list/pending ticks or refresh online if list changes offline.
4. **Cookbook/Tonight offline cold start (resolved in data layer):** household cache +
   Cookbook/people/Tonight/dish/version/list/cooks caches. First-ever launch still needs one
   online bootstrap; server-only actions (import, Look, propose/accept, plans, export/delete,
   invites, add-dish-to-list, add-list-item, person saves/removal, photo upload outside a queued
   cook) still require connectivity.
5. **Revamped frontend still local-only (addressed by frontend PR #9 draft):** the destination
   `integration/backend-consolidation` baseline still has `ButterthumbProvider` on seed data and
   `localStorage`; `feature/frontend-integration` replaces it with a household-scoped DataService
   provider while keeping the screen design. PR #9's remaining items (multi-household/invite UI,
   RevenueCat purchase/restore, older history/pagination, C12 starter seeding, recipe deletion/
   clear-checked/scaled-add limitations) are tracked in the contract matrix.
6. **Operator setup (remaining):** AI ships disabled and model rates/bounds/caps unset; set
   `set_ai_enabled(true)`, `set_ai_model_rate(...)`, `set_ai_spend_caps(...)`,
   `set_ai_request_bounds(...)` before Look/propose/photo import. Enable Anonymous Sign-Ins and
   Manual Linking in hosted Auth; configure RevenueCat products/webhook/secrets/entitlements.
   No keys belong in the repo.
7. **C11 deletion wording (frontend):** shared households survive; Settings currently has no
   account deletion UI. Add wording "Removes your account, recipes you cooked, and your photos;
   shared households stay for others." Retry `account-delete` while `processing`; treat a retry
   401 as completed deletion, clear local data and sign out locally.
8. **C5/C7 real provider, live URL and hosted deployment (remaining):** fake provider/fetch and
   local-stack checks pass; a real `OPENAI_API_KEY` Look/photo-import run, live public URL fetch
   and hosted Edge Functions remain operator/device checks.
9. **C12 content and human gates:** starter recipes still lack cross-contamination guidance in
   most raw-protein dishes and the cook-through remains gated; no physical cooking or
   real-device verification is claimed here.

## Authentication flow required in the app

The backend requires a Supabase session for every household RPC and Edge Function. The current
app launches straight into tabs with no session, so add an auth/bootstrap layer:

- **Launch (`app/_layout.tsx`):** create one Supabase client at module scope (PKCE,
  AsyncStorage persistence, `detectSessionInUrl: false`, `autoRefreshToken: true`); add a
  `Linking` listener for `butterthumb://auth`; hold a `DataServiceProvider` above
  `ButterthumbProvider`. On launch: `data.auth.current()`. If no session, show the account entry
  screen ("Cook without an account", Apple, email). With a session call `createDataService`
  (offline options from README) and show splash/retry on cold start; if the session expires and
  refresh fails, screens get `DataError('unauthenticated')` → return to account screen; queued
  offline cooks stay under the old actor.
- **Guest first:** "Cook without an account" calls `auth.signInAnonymously()`. Anonymous
  sign-ins must be enabled in hosted Auth (`supabase/config.toml` enables them locally). Same
  user id keeps household, recipes, photos and journal after upgrade.
- **Apple:** `expo-apple-authentication.signInAsync` supplies `identityToken`/`nonce`; for a new
  account call `auth.signInWithApple({identityToken, nonce})`; for an existing anonymous guest
  call `auth.linkWithApple(...)` so the user id is unchanged. Hosted Auth needs Manual Linking
  enabled and the iOS Sign in with Apple capability; register the redirect/deep-link URL.
- **Email:** call `auth.sendEmailLink(email, 'butterthumb://auth')`; on the deep link complete
  with `auth.completeEmailLink(url)` or `code` via `verifyEmailChange`/`completeEmailLink` as
  applicable. For an anonymous guest use `auth.linkEmail(email, 'butterthumb://auth')`
  (`pendingConfirmation` → show "tap the link/code" and call `completeEmailChange` or
  `verifyEmailChange`; false → already refreshed). Linking conflicts (`email_exists`,
  `identity_already_exists`) return `DataError('conflict')`: sign in to the existing account,
  optionally createInvite from the guest household before signing in and accept it after.
- **Account switch/sign-out:** recreate `createDataService` when the auth user id changes; the old
  runtime is disposed automatically. `data.signOut()` clears all local actor scopes/photos and
  signs out; `data.signOut({local: true})` works offline. `data.deleteAccount()` retries while
  `processing`; after `deleted` local data clears; treat retry 401 as completed deletion and call
  `clearLocalData()` + local sign-out.
- **Household selection/invites:** `data.households` lists memberships (`list()`), creates
  (`create(name)`), invites (`createInvite(householdId, email)`), accepts
  (`acceptInvite(inviteId)`) and revokes (`revokeInvite`). Pass the active household to
  `createDataService({householdId})`; recreate the service when switching households. Existing
  RLS hides other households.

## Offline operations

- **Cached reads (with a prior online run and persisted session):** household list/selection,
  `api.getDish`, `api.searchDishes`/`data.dishes(query)`, `data.versions(dishId)`, `api.people`,
  `api.tonight`, `api.cooks(month)`, `api.list` (including `tickedByName`). First-ever launch
  without network throws `DataError('unavailable', 'Open Butterthumb online once…')`; show retry,
  do not clear local data.
- **Queued writes:** `api.saveCook` (including a persisted JPEG via `PhotoCache`) and
  `api.tickItem` (with durable mutation id) queue in SQLite and sync on reconnect/foreground;
  conflicts are exposed through `pending()` and resolved with `resolveTick` (`use-server` or
  `retry`). Do not call `api.tickItem` from a screen without a previously loaded list entry;
  offline tick needs the cached item/revision.
- **Server-only (show offline/error and retry):** importDish (text/url/photo), Look, propose,
  accept/reject proposal, save/remove person, addDishToList, addListItem, plan/link subscription,
  export/delete account, invite create/accept/revoke, household create, and non-queued photo
  uploads.
- **Shortcuts with no backend write:** "clear checked" has no C8 delete RPC (hide locally or add
  a backend endpoint later); "repeat shop for a dish" should call `api.addDishToList(dishId)`
  rather than local merge; "reset to starter recipes" is local demo behavior — do not wipe
  backend data with it unless you implement a real reset.
- **Tonight missing offline:** cached picks are last server answers; if list items are added or
  ticked offline, either recompute `missing` in UI with the same ingredient-name matching rule
  from the cached list and pending ticks, or refresh when online. Never invent shopping-list
  amounts/names in the backend response.
- **Clearing:** `data.signOut()`/runtime clearing removes all actor journal scopes (including the
  household cache) and `<documents>/butterthumb/<actor>/` photos with secure delete; other
  accounts on the device are untouched. Pending mutations never replay under another account.

## Native dependencies and configuration to add in `app/`

Use `npx expo install` for SDK-matched versions on top of the existing Expo 58 / RN 0.89 /
React 19.3 project:

`@supabase/supabase-js`, `@react-native-async-storage/async-storage`, `expo-sqlite`,
`expo-file-system` (legacy API for `expoPhotoFiles`), `expo-image-manipulator`,
`expo-image-picker` or `expo-camera`, `expo-apple-authentication`, `expo-crypto`, a reconnect
source (`expo-network` or `@react-native-community/netinfo`), `react-native-purchases`, and a
speech-recognition package for the after-dinner mic. Add the corresponding `app.json` plugins and
iOS permission/entitlement entries (camera/photo library usage strings, Sign in with Apple);
register `butterthumb://auth` as a Supabase redirect URL; put only `EXPO_PUBLIC_SUPABASE_URL`
and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in build env; never ship a service-role key. Native modules
require a dev/EAS production build for TestFlight/device testing (not Expo Go). Keep
`"allowImportingTsExtensions": true` in `app/tsconfig.json`.

## Screen-by-screen report

Legend: **WORKING** = data-layer adapter exists and maps to the real backend; **MOCK** = screen
still reads the local `core` seed store/preview data; **MISSING** = frontend work required;
**DEVICE** = needs a real iPhone/backend/gate check. Angelo owns all frontend edits below.

| Screen / route | Current frontend state | Data-layer backend connection | Required action / status |
|---|---|---|---|
| `app/_layout.tsx`, `core/store.tsx` (`ButterthumbProvider`), `core/storage.ts` | **MOCK / MISSING:** `ButterthumbProvider` loads `SEED_*` and persists full state to `localStorage`; no auth gate, session, DataService provider or lifecycle; `getBackendSyncStatus` only checks env | `createClient` + `createDataService` (PKCE/AsyncStorage, `appState`, `newId`, `readPhoto`, `photoUploader`, `offline: { db, photos, online, subscribeReconnect, sessionActor }`), `auth.current`/`onChange`, `dispose`, `clearLocalData`, `flush`, `runtime` | **Angelo:** add `DataServiceProvider`/auth bootstrap and keep `useButterthumb()` API; map shared types to `core` types (table in README); show splash/retry; recreate service on actor change; dispose timers/listeners; move local-only state (dishlists, kitchen profile, active eaters) to AsyncStorage; wire account screen and deep links. **WORKING/DATA:** refresh retry, cold-start caches, account-switch guard. **DEVICE:** cold start, session restore, flight-mode kill/reconnect. |
| `app/(tabs)/_layout.tsx` | **MOCK:** three tabs + `GlassTabBar` + `onPressAdd` to `/add-dish`; no sync/account indicator | `data.api.list`/`pending` status, `data.auth` | Keep tabs; add optional sync/offline/pending indicator sourced from `data`; do not add backend calls in tab bar. |
| `TonightScreen` (`(tabs)/index`) | **MOCK:** `useButterthumb().getTonightPicks` runs local `tonightEngine.ts` over seed data; `PREVIEW_PEOPLE`; missing computed locally; "Add missing" calls local `addShoppingItem`; no exclusions | `data.api.people()`, `data.api.tonight({eaterIds: activePeople, mode, exclude})` (cached offline), `data.api.getDish(dishId)`, `data.api.list`, `data.addListItem({name, amount:''})` | Load household people (active eater IDs are local UI state, never backend); call `api.tonight`; on skip/"Something else" add the skipped dish id to `exclude` and refetch (backend requires non-empty eaters and filters allergies first); render server `reason` and `missing`; map `DataError('no_pick')` to empty; "Add missing" calls `addListItem` per missing ingredient; show offline cached pick + staleness note; build `TonightPick` UI by joining returned `dishId` with loaded dish/version (`minutes` from server). Local `allergens`/`matchScore` are UI hints only. **WORKING/DATA:** C6 missing from C8 list now returned by `tonight` when source C6/C8 imported; **DEVICE:** real allergies/people. |
| `TableScreen` (`table`) and `screens/list-table/PersonEditorSheet.tsx` | **MOCK:** local `people` + `addPerson`/`updatePerson`/`removePerson`; `isActiveTonight` only in local store; kitchen profile/pattern insights local | `data.api.people()`, `data.api.savePerson(input)` (name/allergies/dislikes/loves only), `data.removePerson(person.id)`, cached offline; keep `isActiveTonight`, appliances, oven offset, unit system local | Load/save/delete people through the data layer; show optimistic save/error states; keep allergies typed (never guessed/prefilled); persist active eater IDs locally per household and pass to Tonight; kitchen profile/pattern insights stay local (no backend fields) and reset on sign-out/account deletion. Repeated/foreign person delete returns `forbidden` (42501). **DEVICE:** edit allergies/update flow. |
| `DishScreen` (`dish/[id]`) | **MOCK:** `getDishById`/`getVersionsForDish`/`getCooksForDish`/`getAllergensForDish`/`deleteDish`/`addIngredientsToList` read the local store; `History`/`Past attempts` routes point at local data; add-to-list merges locally | `data.api.getDish(id)` (signed photo URL, current version + previous), `data.versions(dishId)`, `data.restoreVersion(dishId, versionId)`, `data.api.addDishToList(id)`, `data.api.cooks(month)`; cached dish/versions offline | Load the real dish bundle on mount/focus and after history restore; map backend `dish`/`version` into `core` shapes (derive `minutes` from current version); use server `Reason`/photo URL; "Add ingredients to list" should call `api.addDishToList(dishId)` (note backend adds unscaled recipe amounts; scaled add needs client-created list items or a future backend param); delete has no shared API RPC — keep it local/UI-only or add a backend endpoint, do not pretend it deleted server data; unit-system toggle stays local. Never show backend allergen alerts as medical guarantees; local `detectAllergensForDish` is a hint. **DEVICE:** signed photo URL + restored version. |
| `dish/[id]/history.tsx` | **MOCK:** local `versions` + local `restoreVersion`; confirmation text local | `data.versions(dishId)` (cached), `data.restoreVersion(dishId, versionId)` (server creates a new version, never overwrites) | Fetch versions from cache/online; restore requires connectivity; disable restore while pending; refresh DishScreen after restore; show forbidden/conflict/offline errors. |
| `attempts/[dishId].tsx` | **MOCK:** local `getDishById`/`getVersionsForDish`/`getCooksForDish`; "Leave feedback" creates a synthetic `cook-${dish.id}-${Date.now()}` id | `data.api.getDish(dishId)`, `data.versions(dishId)`, `data.api.cooks(month)` for the relevant months (shared API returns cooks per YYYY-MM, there is no all-history endpoint; fetch/cache the months needed), `data.api.saveCook` if logging | Load real dish/versions/cooks; group/filter cooks by `dishId` client-side; "Leave feedback" must use a real saved cook id (create a cook first if none exists) or pass the selected cook id into `/after-dinner/[cookId]`; show empty/error/offline states. |
| `AddDishModal` (`add-dish`) | **MOCK:** `buildDraft` fabricates link/photo/voice drafts and ingredients; `addDish` writes local store; photo toggle is local; voice is parsed locally; link source type is guessed | `data.api.importDish({text | url | photoUri})` (C5 Edge Function; server draft), `api.getDish(dishId)`, `readPhoto` + C11 upload/JPEG conversion, consent (`photoConsent`) | Replace fake drafts with real import modes: link (`url`), pasted text, photo picker (convert HEIC/PNG to JPEG with expo-image-manipulator, read base64, pass `photoUri`), and voice-to-text if added; validate/show `unsafe_url` (422), `photo_unreadable`, metering/limit/offline errors; after import call `getDish(dishId)` and show server ingredients/steps/estimates; cookbook refresh; dishlist assignment stays local unless backend adds it; do not invent ingredient IDs or skip server source validation. **DEVICE:** real camera + live URL import. |
| `CookScreen` (`cook/[id]`) | **MOCK:** `useButterthumb().getDishById`/`getVersion`; timers local in `useCookTimers`; last step pushes `/after-dinner/cook-${dish.id}-${Date.now()}` without saving a cook; `scale` prop is not passed by `app/cook/[id].tsx` | `data.api.getDish(dishId)` (current version), `data.api.saveCook({title, cookedAt, dishId, versionId, eaterIds, feedback?})` (queued offline with durable mutation id + photo cache), `data.api.look` for Look link | Load real current version (including restored versions); keep timer state local/device (optionally persist across lock in the C9 store); pass scale through the route if needed; on final step call `saveCook` before navigating (offline returns local id; queue shows pending; photo upload is queued with the cook) and use that real cook id in `/after-dinner/[cookId]`; load/retry/offline states; never drop cook photos silently. **DEVICE:** timers survive lock, offline save after kill/relaunch. |
| `LookScreen` (`look/[id]`) | **MOCK:** `handleCapture` sets a preview verdict and waits 850 ms; `resolveLookAnswer` returns fixture text; no real camera; safety wording local | `data.api.look({photoUri, versionId, stepId})` (requires `photoConsent === true`); JPEG resize ≤2.8M base64; server `LookAnswer` | Add expo-camera/image-picker capture (or pick), convert to JPEG, call `look`; store explicit photo-processing consent before the call and pass `photoConsent`; render server `verdict`/`headline`/`detail`/`addSeconds`; `unclear` → retake; handle `consent_required`, `photo_required`, `unavailable`/503/502, `limit_reached`; addSeconds route back to CookScreen (`addSeconds`, `timerId`); remove preview verdict fallback from production paths; never present photo output as food-safety certainty. **DEVICE:** real camera + hosted provider configured. |
| `AfterDinnerScreen` (`after-dinner/[cookId]`) | **MOCK:** local `parseFeedbackToProposal` creates a local proposal; `acceptProposal` mutates local store; `logCook` updates local history; mic toggles state only; no real cook lookup | `data.api.propose({cookId, feedback})` (C4 Edge Function, requires saved cook and C10 AI on), `data.api.acceptProposal(proposal.id, edits)` (new version), `data.api.rejectProposal(id)`, `data.api.saveCook` for feedback/photo updates where supported | Ensure CookScreen saved the cook first; for a queued (offline) cook wait until `flush`/online save before calling `propose` (data layer rejects unsaved queued cooks with `SyncFailure`); call `propose` and show server changes/confidence; "Sounds good" calls `acceptProposal` with enabled/edited changes (returns new Version; refresh Dish/Cookbook); "Skip" → `rejectProposal` or leave recipe unchanged; real speech-to-text package for the mic; show AI-disabled/limit/offline errors; map backend proposal changes to local display helpers. **DEVICE:** voice note, <10s flow, provider/metering. |
| `CookbookScreen` (`(tabs)/cookbook`) | **MOCK:** local `dishes`/`cooks`/`dishlists`/`getVersion`/`getAllergensForDish`; 30-day calendar from local seed cooks; custom `matchesPlainQuery` search runs on local seed dishes; 500-dish preview helper in `next-book/sampleData.ts`; createDishlist is local | `data.dishes(query)` / `data.api.searchDishes` (C3 `search_recipes`, cached offline), `data.api.cooks(month)` per selected UTC month (cached), `data.api.getDish`, `data.plan` if needed; dishlists/UI presets local | Load real household dishes (`data.dishes('')` returns `{dish, minutes}` summaries) and cooks for selected month/range; map summaries to cards (no fabricated ingredients/pm); apply custom plain-language shortcuts client-side over loaded data or keep only server search; remove generated sample data from production paths; create/list deletion stays local; empty/error/offline states from caches; remember the 500-dish performance target with real data. **DATA:** offline Cookbook/search cache present. |
| `ShoppingScreen` (`(tabs)/shopping`) | **MOCK:** local `shoppingItems` seeded from `PREVIEW_SHOPPING_ITEMS`; local `toggleShoppingItem`/undo/quick-add/repeat/clear; no realtime; household note fixture is `PREVIEW_HOUSEHOLD_NOTE = "Sam's already got the tomatoes."` | `data.api.list()` (cached), `data.api.tickItem(id, ticked)` (offline queue/conflict), `data.addListItem({name, amount})` (parses amount to quantity/unit), `data.api.addDishToList(dishId)`, `data.subscribeList(listener)` + reload, `data.pending()`/`resolveTick()` | Load/map shared `ListItem` (`checked` ↔ `ticked`, `amount` ↔ display quantity/unit, `forDishes` ↔ dish hints); optimistic tick + Undo enqueues opposite tick; QuickAdd calls `addListItem` and shows validation errors; Repeat dish calls `addDishToList`; Clear checked has no backend delete RPC — treat as local visual action or add endpoint; subscribe to Realtime (filter household) and reload on notify, merging pending ticks/conflicts; show offline/pending/conflict banner and conflict resolution; replace `PREVIEW_HOUSEHOLD_NOTE` with `tickedByName` when `ticked && tickedByName` (never email), otherwise generic "List updated on another phone"; "Add missing from Tonight" uses `addListItem`; remove seed data. **WORKING/DATA:** C8 ticker name now returned/optional; C8 has no delete RPC. **DEVICE:** two-phone realtime tick, offline tick + undo. |
| `SettingsScreen` (`settings`) | **MOCK:** local units/theme, local JSON `exportCookbookJson`, reset seed data; sync status only env string; no account/delete/sign-out/household/invite/paywall connection | `data.exportAccount()` (server JSON; signed photo URLs expire ~15 min), `data.deleteAccount()` retry loop/`clearLocalData`/`signOut`, `data.signOut({local:true})`, `data.households` (list/create/invite/accept/revoke), `data.plan()`; local theme/units/kitchen profile | Add an "Account & household" section: signed-in email/anonymous badge, upgrade guest (README guest section), sign out (offline-safe), delete account with retry while `processing` and retry-401-as-complete handling/local clear, update wording to "Removes your account, recipes you cooked, and your photos; shared households stay for others."; household switcher/invite join UI (invite code/email); replace env-only sync label with real DataService/pending status; export server account JSON or keep local-free export clearly labeled; don't reset backend data with local reset; link Paywall to plan/RevenueCat. **DEVICE:** hosted Auth delete + photo cleanup. |
| `OnboardingScreen` (`onboarding`) | **MOCK:** 3-step local kitchen profile/people/starter dish; "no account needed" copy; no Apple/email/anonymous auth handlers | `data.auth.signInAnonymously`, `signInWithApple`, `sendEmailLink`/`completeEmailLink`, guest `linkWithApple`/`linkEmail`/`completeEmailChange`/`verifyEmailChange`, `data.api.savePerson`, local kitchen profile | Add a first-run auth choice before/inside setup (account optional but backend session required): "Cook without an account" = anonymous sign-in; Apple = native sheet + `signInWithApple`; email = magic link/deep link. Keep kitchen profile/appliances local; save people via `api.savePerson` (active tonight local); create starter dishes from backend C12 on fresh household or start empty, not client seed upload; show conflict/retry/offline cold-start handling. **DEVICE:** Apple sheet, email link, anonymous session, confirmation deep link. |
| `PaywallScreen` (`paywall`) | **MOCK:** static free-forever/supporter copy and waitlist button; no purchases or plan read | `data.plan()` (read-only plan/limits/aiEnabled/end dates), `data.linkHouseholdSubscription()` after Household purchase; RevenueCat SDK tied to Supabase user UUID as App User ID | Wire RevenueCat products/purchase/restore/cancel and entitlement mapping, display server plan/allowances and free core promise, call `linkHouseholdSubscription` for Household purchase, retry/reconcile webhook state; operator config required. **DEVICE:** sandbox purchase/cancel/restore. |
| `DesignSystemScreen` (`design-system`) | Pure UI kit preview; no backend | None | No backend work; keep out of production navigation if desired. |
| Shared local-only pieces: `core/tonightEngine.ts`, `core/recipeParser.ts`, `core/feedbackParser.ts`, `core/allergens.ts`, `core/units.ts`, `core/seedData.ts`, `screens/*/previewData.ts`, `screens/*/sampleData.ts` | **MOCK:** production paths use local deterministic engine/parsers/fixtures | Server C4/C5/C6/C7 replace engine/parser/proposal/Look decisions; `units.ts` formatting and `allergens.ts` UI hints can remain local | Keep formatting/UI helpers; route all writes/imports/proposals/tonight picks through `app/src/data`; stop showing preview fixtures as real household data; keep `sampleData` only for preview/design-system/test modes; ensure local allergen keyword matching is presented as a hint, not the server's authoritative safety filter. |
| Photo/source/share workflows across routes | **MOCK:** local `photoUrl`/URI strings, no JPEG conversion/upload | `data.uploadPhoto(uri)` / `getDish` signed URLs / `api.saveCook` queued photo / C11 `photo-upload`; `readPhoto` returns JPEG base64; `expoPhotoFiles` + `PhotoCache` for offline | Implement `readPhoto` with expo-image-manipulator + expo-file-system/legacy (HEIC/PNG → JPEG, orientation baked, resize ≤2.8M base64 for Look and reasonable upload size); never send raw HEIC/PNG; pass `actor`/`currentActor` via the factory context; clear photo cache on sign-out/deletion. **DEVICE:** real camera photos, EXIF/GPS strip, large-photo resize. |

## Automated verification

- Combined `app/src/data/tests/*.test.mjs` suite (Node 24): the updated suite covers all shared
  `Api` methods, auth/household/invite flows, guest Apple/email linking and conflicts, coalesced
  refresh/401 retry, session-expiry mapping, AppState auto-refresh, account-switch guards,
  offline cold start and Cookbook/people/Tonight/dish/version/list/cook caches, C8
  ticker-name/list/tick transport and offline cache, C10 plan/link, C11 export/delete, offline
  outbox/clearing, C9 runtime/photo cache/account isolation, error mapping, and the
  Expo/Hermes runtime guard. `tsc --noEmit --strict --noUncheckedIndexedAccess` on
  `app/src/data/*.ts` passes.
- Shared package build/tests cover additive `ListItem.tickedByName` validation
  (optional non-empty string) and all existing shared fixtures.
- **Real local Supabase stack: passed.** Disposable probe
  `chatgpt/backend-qa-data-gaps-probe2` (commit `361775f`, database job
  https://github.com/thtsben2/butterthumb/actions/runs/51984565347/job/160728560208, 2m 27s)
  merged the C4+C5+C6+C7+C8+C10+C11 backend QA stack with source `chatgpt/c8` `eef5617`,
  `chatgpt/c6` `8b593c5` and this branch. The green log covers clean migrations, all pgTAP
  suites (including `shopping_list_security.test.sql` 19 assertions and
  `tonight_missing.test.sql` 8 assertions), shopping-list/Tonight/HTTP/Edge checks,
  `import-recipe` Edge Runtime smoke, and `local-stack.test.mjs` **2/2 passed** — including a
  real tick returning `tickedByName`: `'QA Owner'` and real C6 `missing` (`onion`, `salt`) after
  adding a recipe to the real household list. It used pasted-text import, a bad-photo Look
  (`unclear`, no provider call) and local-rules proposal metering; hosted provider/device gates
  remain separate. Source heads were also imported into destination PR #4 by butterthumb 6
  (final destination SHA-table/doc update requested with the final data-integration head).
- **Outstanding real-device tests (cannot be proven by Node or local-stack tests):** real iPhone
  Supabase auth/Apple/email deep links, real camera HEIC→JPEG conversion and metadata strip,
  offline flight-mode kill/relaunch/reconnect, two-phone realtime shopping list, RevenueCat
  sandbox purchase/restore/cancel/expire, hosted Edge Functions + OpenAI Look/propose/photo
  import, hosted account deletion/export. No recipe was physically cooked or tasted as part of
  this work.
