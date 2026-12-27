# Butterthumb app data layer

This folder is the only bridge between the Expo screens and the Supabase backend. It owns the
shared `Api` implementation, authentication/household bootstrap (including guest-to-account
linking), private photo uploads, realtime shopping list, error mapping, session-refresh retry and
the C9 offline journal/runtime with offline cold-start caches. Screens must not call `fetch`,
Supabase or local `sampleData` modules directly.

The destination frontend in `integration/backend-consolidation` still has the local-first
`app/src/core/store.tsx` baseline; the separate frontend integration branch
`feature/frontend-integration` (PR #9, draft, based on the same consolidation commit) wires the
revamped screens through `createDataService` and keeps the existing screen design. Backend/data
ownership remains here. See
[FRONTEND_BACKEND_CONTRACT_MATRIX.md](./FRONTEND_BACKEND_CONTRACT_MATRIX.md) for the current
screen-to-backend contract and
[BACKEND_INTEGRATION_READINESS.md](./BACKEND_INTEGRATION_READINESS.md) for the delivery record,
hosted checklist and remaining gates. The instructions below keep the provider/screen API stable
and document the expected wiring, mapping and native dependencies; [INTEGRATION_AUDIT.md](./INTEGRATION_AUDIT.md)
retains the original detailed screen audit and is annotated where PR #9 changed its status.

## Current frontend state (destination baseline)

- `app/src/core/types.ts` has the UI types (`Dish`, `Version`, `Cook`, `Person`, `ShoppingItem`,
  `TonightPick`, `Dishlist`, `KitchenProfile`, `PatternInsight`). `app/src/core/index.ts`
  re-exports the local store, seed data, local allergen matcher, parser/engine helpers and
  `storage.ts`.
- `app/src/app/_layout.tsx` wraps `ThemeProvider` → `ButterthumbProvider` → `Stack`; routes are
  `(tabs)/index` (Tonight), `(tabs)/cookbook`, `(tabs)/shopping`, `add-dish`, `dish/[id]`,
  `dish/[id]/history`, `attempts/[dishId]`, `cook/[id]`, `look/[id]`, `after-dinner/[cookId]`,
  `table`, `settings`, `paywall`, `onboarding` and `design-system`. There is no auth gate,
  session, DataService provider or account UI yet.
- Screen preview fixtures (`core/seedData.ts`, `screens/tonight-dish/sampleData.ts`,
  `screens/cook-look/previewData.ts`, `screens/list-table/previewData.ts`,
  `screens/next-book/sampleData.ts`) are local stand-ins; production screens should read from
  the data layer and keep preview data only for design-system/tests.
- Local-only concepts that have no backend field remain local UI state (see mapping below):
  `Dishlist`, `KitchenProfile`, `PatternInsight`, `Person.isActiveTonight`, UI-level dish
  `description`/`sourceType`/`effort`/`tags`/`requiredAppliance`/`dishlistIds`, unit-system
  preference, theme/accessibility settings, `Cook.rating`/`appliedVersionNumber`, and the
  Cookbook query shortcuts (`allergen-free`, `under N min`, `quick`, `easy`).

### Mapping `core` types to the shared backend types

PR #9 performs this mapping explicitly in `app/src/core/connected-mapping.ts` rather than
unsafe assertions. Map at the provider boundary; never send extra UI fields to RPCs:

| `app/src/core/types.ts` | Shared/backend shape | Notes |
|---|---|---|
| `Dish` | `Dish` (`id`, `householdId`, `name`, `photoUrl?`, `sourceUrl?`, `currentVersionId`, `timesMade`, `lastMadeAt?`) | `minutes` comes from the current `Version` (data layer's `dishes()` returns `{dish, minutes}`); `description`, `sourceType`, `effort`, `tags`, `dishlistIds`, `requiredAppliances` are local/derived only. |
| `Version` + `Ingredient` + `Step` | `Version` | Backend ingredients have `id, name, quantity, unit, estimated` (no `category`); steps have `id, text, why?, timerSeconds?, lookFor?, safetyNote?` (no `applianceAlt`). `diffSummary`/`appliedVersionNumber` are UI-only. Units are `g, ml, tsp, tbsp, piece, clove, pinch, to_taste` (the local `cup` unit is not a backend ingredient unit; convert to `ml`/`tbsp` before writes). |
| `Cook` | `Cook` | `rating` and `appliedVersionNumber` are UI-only; `photoUrl` must be uploaded as JPEG (signed URL returned on reads). |
| `Person` | `Person` (`id`, `name`, `allergies`, `dislikes`, `loves`) | `isActiveTonight` is local per-household UI state; send only the four fields. Allergies are always typed by people, never guessed. |
| `TonightPick` | `TonightPick` (`dishId`, `reason`, `missing`, `minutes`) | Server chooses the dish and returns `reason` (facts only) and `missing` (recipe ingredient names from the household C8 list). Build the UI pick by looking up the `Dish`/`Version` locally; `allergens` are a local UI hint from `core/allergens.ts`, while server C6 filtering remains authoritative. Do not overwrite the server `reason`/`missing`. |
| `ShoppingItem` | `ListItem` (`id`, `name`, `amount`, `aisle`, `forDishes`, `probablyHave`, `ticked`, `tickedByName?`) | Backend list rows carry a display `amount` string, not `quantity/unit`; map `checked` ↔ `ticked` and show `amount` directly (or parse with `parseListItemAmount` only when editing/quick-adding). `fromDishId`/`fromDishName` are UI hints (`forDishes` has dish ids). `tickedByName` is optional: show it only when `item.ticked && item.tickedByName`; otherwise use a generic "List updated on another phone" note; never show emails. |
| `Dishlist` / `KitchenProfile` / `PatternInsight` | none | Persist locally (existing `storage.ts`/AsyncStorage keyed by actor/household); reset/clear on sign-out or account deletion with the C9 clearing hooks. |
| `Proposal`/`Change` | `Proposal`/`Change` | Use server `api.propose({cookId, feedback})` and `api.acceptProposal(id, edits)`; the local `feedbackParser.ts` is only a preview fallback and must not create versions itself. |
| `LookAnswer` | `LookAnswer` | Render the server answer; local `resolveLookAnswer` previews are placeholders only. |

## Wiring in the app (Angelo)

The app owns its package manifest and config. For Expo SDK 58 / React Native 0.89 / TypeScript
5.9 (`app/package.json`), add these packages (use `npx expo install` so versions match the SDK):

- `@supabase/supabase-js` (anon key only; never a service-role key)
- `@react-native-async-storage/async-storage` (Supabase session persistence)
- `expo-sqlite` for the C9 journal (`openDatabaseSync('butterthumb.db')`)
- `expo-file-system` (legacy API used by `expoPhotoFiles`) and `expo-image-manipulator` for
  converting HEIC/PNG to JPEG, baking orientation, resizing and reading base64
- `expo-image-picker` or `expo-camera` for photo selection/capture
- `expo-apple-authentication` for native Apple sign-in tokens
- `expo-crypto` (recommended `newId: () => Crypto.randomUUID()`; the data layer also has a
  Hermes-safe UUID fallback in `ids.ts`, so guest cooks do not fail if `crypto.randomUUID` is
  missing)
- a reconnect source (`expo-network` or `@react-native-community/netinfo`) for the C9 runtime
- `react-native-purchases` (RevenueCat) for purchases/restore; server entitlements arrive
  through `household_plan` / the RevenueCat webhook
- speech recognition for the after-dinner voice note (the current screen's mic is a placeholder;
  add e.g. `expo-speech-recognition` or `@react-native-voice/voice`)

No service-role key, OpenAI key or RevenueCat secret belongs in the app bundle. Configure
`EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` at build time; the current
`core/storage.ts` only checks `EXPO_PUBLIC_SUPABASE_URL` to show "ready" and must be replaced by
the real DataService status. Because several packages are native modules (SQLite, Apple auth,
purchases, camera, speech), TestFlight/device builds need an Expo dev/production build (`expo
prebuild`/EAS) with the corresponding `app.json` plugins/permissions; Expo Go alone cannot
exercise all of them. Add the required iOS usage strings/entitlements for camera/photos and
Sign in with Apple in `app.json`/credentials (the existing scheme is `butterthumb`; register
`butterthumb://auth` as the Supabase redirect URL). `app/tsconfig.json` already has
`"allowImportingTsExtensions": true` on the consolidated integration branch (valid because
Expo's base config has `noEmit: true`); keep it. The data layer uses explicit `.ts` specifiers so
the same files run in Node 24 tests and Metro. `app/src/core/store.tsx` should keep exposing
`useButterthumb()` to screens while delegating to a new `DataServiceProvider`; do not add a
second source of truth.

Create one authenticated Supabase client at app start (PKCE, persisted session,
`detectSessionInUrl: false` on React Native; `autoRefreshToken: true`), then build the data
service after a session exists. `createDataService` verifies the user, resolves or creates the
active household, builds the real Supabase `Api`, and — when `offline` is supplied — builds C9's
offline runtime (SQLite journal, retry/backoff, lifecycle/reconnect wakeups, photo cache and
account-scoped clearing).

```ts
import { AppState } from 'react-native';
import { openDatabaseSync } from 'expo-sqlite';
import * as FileSystem from 'expo-file-system/legacy';
import * as Crypto from 'expo-crypto';
import { createClient } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createDataService,
  createPhotoCache,
  createPhotoUploader,
  expoPhotoFiles,
  type SQLite,
} from '../data';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    flowType: 'pkce',
    storage: AsyncStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

// Keep this in sync from supabase.auth.onAuthStateChange in the app provider.
let currentSession = (await supabase.auth.getSession()).data.session;

const data = await createDataService({
  client: supabase,
  appState: AppState, // starts/stops Supabase auto-refresh and refreshes on foreground
  newId: () => Crypto.randomUUID(),
  householdName: 'Home',
  readPhoto: async (uri) => ({ base64: await jpegBase64From(uri), mediaType: 'image/jpeg' }),
  photoConsent: () => hasLookConsent,
  photoUploader: (context) => createPhotoUploader({
    endpoint: `${SUPABASE_URL}/functions/v1/photo-upload`,
    anonKey: SUPABASE_ANON_KEY,
    householdId: context.household.id,
    accessToken: () => currentSession?.access_token ?? '',
    readBase64: (uri) => FileSystem.readAsStringAsync(uri, { encoding: 'base64' }),
    actor: context.actor,
    currentActor: context.currentActor,
  }),
  offline: {
    db: openDatabaseSync('butterthumb.db') as unknown as SQLite,
    photos: (context) => createPhotoCache({
      actor: context.actor,
      household: context.household.id,
      files: expoPhotoFiles(FileSystem),
      toJpeg: (uri) => jpegBase64From(uri), // manipulator: HEIC/PNG -> JPEG, orientation baked
    }),
    online: () => networkOnline,
    subscribeReconnect: networkSubscribeReconnect,
    sessionActor: () => currentSession?.user.id ?? null,
  },
});
```

`photoUploader` and `offline.photos` accept either an instance or a factory receiving the
resolved `{ actor, household, currentActor }` context, so the first-run household id is
available without bootstrapping twice and photo uploads carry the account-switch guard.
`appState` can be passed at the top level (used for both auth refresh and the offline runtime).
`sessionActor` defaults to a guard updated from `auth.onChange` inside `createDataService`; pass
your own getter if the app tracks the active actor itself.

`data.api` is the shared `Api`, offline-wrapped when an offline store/db is supplied, plus
extended screen operations (`dishes`, `versions`, `restoreVersion`, `removePerson`, `addListItem`,
`plan`, `linkHouseholdSubscription`, `exportAccount`, `deleteAccount`, `subscribeList`,
`uploadPhoto`, `pending`, `resolveTick`, `flush`, `dispose`, `clearLocalData`, `signOut`,
`runtime`). `data.households`, `data.auth` and `data.online` are also available. See
[INTEGRATION_AUDIT.md](./INTEGRATION_AUDIT.md) for the screen-by-screen frontend changes and the
remaining backend/operator gaps.

Provider wiring for the revamped app (the current `app/src/core/store.tsx` has no backend):

1. Create the Supabase client once at module scope (`flowType: 'pkce'`, AsyncStorage storage,
   `detectSessionInUrl: false`, `autoRefreshToken: true`), keep `currentSession` updated from
   `supabase.auth.onAuthStateChange`, and subscribe to `Linking` for
   `butterthumb://auth` email confirmations.
2. Add a `DataServiceProvider` above `ButterthumbProvider`. On launch call
   `data.auth.current()`; if there is no session show an auth screen (the current app has none —
   see below), otherwise call `createDataService(...)` with `appState`, `newId`, photo
   reader/uploader and the `offline` block from the example. While bootstrapping show a splash;
   if `createDataService` throws `DataError('unavailable', 'Open Butterthumb online once...')`
   show the retry/cold-start state (do not clear local data). Recreate the service when
   `data.auth.onChange` reports a different user id, and `dispose()` the old one.
3. Keep `useButterthumb()`'s exported shape and screen-facing actions. Replace each local
   setter with a data-layer call and load state from cached `data` APIs; persist only local-only
   fields (dishlists, kitchen profile, active eaters) in AsyncStorage keyed by actor/household.
   Load initial state with `Promise.all([data.dishes(), data.api.people(), data.api.list(),
   data.api.cooks(month), data.api.plan()])` where each screen needs it; never block the whole
   app on one failing screen.
4. Map every `DataError` code (`unauthenticated` → sign-in, `forbidden` → permission/removed
   item, `conflict` → resolve/refresh, `limit_reached`/`ai_disabled` → plan/metering message,
   `no_pick` → empty Tonight state, `consent_required`/`photo_required` → photo flow,
   `unavailable` → offline/retry, `invalid_response` → retry) and show `pending`/conflict UI
   for queued cooks/ticks.

The current revamp has **no sign-in/account screen**: `OnboardingScreen` is kitchen setup only
(appliances, people, starter dish) and `SettingsScreen` has no account section. Add one account
entry point (for example an "Account & household" group in Settings plus a first-run choice
before/inside Onboarding): "Cook without an account" calls `auth.signInAnonymously()` then
builds the data service; "Continue with Apple" uses `AppleAuthentication.signInAsync` and
`auth.signInWithApple({identityToken, nonce})`; "Continue with email" uses
`auth.sendEmailLink(email, 'butterthumb://auth')` and completes the deep link/code with
`completeEmailLink`. The backend requires a session for every household call, so even the
local-first guest path must create the anonymous session before the provider loads household
data. Existing local seed data is not silently migrated by the backend; decide in UI whether a
fresh backend household starts empty or seeded (C12 starter dishes are in the backend seed path,
not a client upload). For a guest who later signs in with Apple/email, use the in-place
`linkWithApple`/`linkEmail` flow in the next section; on a link conflict, prompt existing-account
sign-in and optionally invite/accept the guest household.

`data.dispose()` must run on unmount/household change; `clearLocalData()` clears one household
scope, `data.signOut()` clears all actor scopes/photos and signs out, and `data.deleteAccount()`
handles C11 deletion. Realtime list updates should merge with `data.pending()` and reload via
`data.api.list()`.

## Guest accounts and anonymous-account migration

Guests start with `await data.auth.signInAnonymously()` (enable Anonymous Sign-Ins in the hosted
Supabase Auth settings; local `supabase/config.toml` has
`[auth] enable_anonymous_sign_ins = true`). Linking upgrades the same user id, so the guest's
household, recipes, photos and journal stay attached:

- **Apple (guest is new):** check `const user = await data.auth.current()`. If `user?.isAnonymous`,
  call `await data.auth.linkWithApple({ identityToken, nonce })` instead of
  `signInWithApple`. This calls `auth.linkIdentity({ provider: 'apple', token, nonce })` and
  refreshes the session, returning a permanent user with the same `actorId`. Enable Manual
  Linking in the Supabase Auth settings for the hosted project; the method supports native
  `SignInWithIdTokenCredentials` per Supabase's `linkIdentity` reference.
- **Email (guest is new):** call `const { pendingConfirmation } = await data.auth.linkEmail(email,
  'butterthumb://auth')`. If `pendingConfirmation` is true, show "tap the link we emailed you"
  and handle the deep link with `await data.auth.completeEmailChange(url, email)` or the 6-digit
  code with `await data.auth.verifyEmailChange(email, code)`. Both return the upgraded user.
  A false `pendingConfirmation` means confirmations are off and the session was already refreshed.
- **Already has an account:** linking rejects with `DataError` code `conflict` and
  `remoteCode` `email_exists` or `identity_already_exists`. The guest data stays on the guest
  account; sign in to the existing account normally (`signInWithApple` or
  `sendEmailLink` + `completeEmailLink`). To keep the guest household too, have the guest call
  `const inviteId = await data.households.createInvite(data.household.id, email)` *before*
  signing in, then after signing in accept it
  (`await next.households.acceptInvite(inviteId)`) and recreate the data service with that
  `householdId`. Recreate `DataService` whenever the auth user id changes; the old runtime is
  disposed automatically so its queue cannot send under the new account.
- **Permanent guest email confirmation:** after linking with Apple or confirming the email, the
  session's `is_anonymous` claim refreshes to false. If you hold an access token elsewhere,
  update it from `auth.onChange` / `data.auth.current()`.

## Session expiration, account switching and offline cold start

- **Session refresh:** every data request made through the data client retries once after
  `auth.refresh()` when the server answers 401 (PostgREST queries, RPCs, Edge Functions and
  signed URLs). Concurrent refreshes share one `refreshSession` call, and `signOut` waits for an
  in-flight refresh so an old token cannot be written back. Passing `appState` starts/stops
  Supabase auto-refresh with the app lifecycle and refreshes on foreground. If the session is
  expired/revoked and cannot refresh, screens receive `DataError('unauthenticated')` — send the
  user to Onboarding/sign-in; queued offline cooks remain in the actor's journal.
- **Account switch:** `createDataService` subscribes to auth changes. If a different actor signs
  in, it disposes the old runtime immediately (queued entries remain stored under the old actor
  and cannot send with the new session token); the default `sessionActor` guard stops sends as
  soon as the user signs out or expires. Photo uploads use the `actor`/`currentActor` guard from
  the factory context. Recreate `DataService` for the new sign-in.
- **Offline cold start:** with a persisted session and a previous online run, launch works with
  no network. `createDataService` reads the cached household list/selection from the journal
  store, then serves cached `api.getDish`, `api.cooks(month)`, `api.list`, `api.people`,
  `api.tonight`, `api.searchDishes`, `data.dishes(query)` and `data.versions(dishId)`;
  `api.saveCook` and `api.tickItem` queue in the outbox and sync on reconnect/foreground. The
  first launch on a device (or after sign-out/account deletion clears its caches) still needs
  one online bootstrap; `createDataService` throws `DataError('unavailable', 'Open Butterthumb
  online once to set up this household on this device.')` so Onboarding can show retry instead of
  crashing. Do not call `clearLocalData()` for a cold-start failure.
- **Tonight `missing` and offline list changes:** `tonight_pick` computes `missing` on the server
  from the current household C8 shopping list (unchecked, not-probably-have items whose names
  overlap a recipe ingredient case-insensitively; returned values are lowercase recipe
  ingredient names). Offline, the cached `TonightPick` reflects the last server answer; if the
  user ticks/list-adds items offline, either recompute `missing` in the UI with the same matching
  rule from the cached list + pending ticks, or refresh when back online. `missing` is always an
  array (`[]` until the shopping-list table exists or when nothing matches) and never exposes
  shopping-list row names/amounts/tickers.
- **Shopping list ticker name:** `get_shopping_list` now returns optional `tickedByName` (the
  ticker's trimmed `full_name`/`name`/`display_name` from Auth metadata, never the email or user
  id; absent when unticked or no display name). The shared `ListItem.tickedByName` is optional;
  `mapListItem`, `listRemote` and offline caching preserve it. Show it only while
  `ticked && tickedByName`; for a pending offline tick use a generic note because the local
  actor's display name is not sent by `tick_shopping_item`.
- **Freshness:** cached Cookbook/people/Tonight/dish/version/list/cook data is replaced whenever
  the corresponding online read succeeds. Import, Look, propose/accept, plan, export/delete,
  invites and other server-only actions require a connection; `saveCook` and list ticks are the
  queued writes. The local list "clear checked" and "repeat shop for a dish" actions are not
  server RPCs: `addDishToList(dishId)` adds/merges recipe ingredients on the server, while
  clearing checked rows has no C8 delete endpoint (keep it a local visual hide, or add a backend
  RPC later); do not assume a checked item can be deleted from the backend list.

Lifecycle and clearing:

- Pass `AppState` and a network reconnect subscription to `createDataService`; it starts
  `offlineData.start` and retries on reconnect and foreground. `data.dispose()` stops
  timers/listeners/auth auto-refresh on unmount or household change without clearing.
- **Sign out:** `await data.signOut()` clears every local journal scope, the household cache and
  cached photos for the actor, then signs out of Supabase. Use `await data.signOut({ local:
  true })` when offline so the local session is removed even if the server is unreachable. If
  wiring the C9 runtime directly, call `await runtime.signOut()` **before or while** the auth
  session is cleared.
- **Account deletion:** `data.deleteAccount()` calls C11's `account-delete`; on
  `{status:'deleted'}` it clears local data for that actor via `runtime.accountDeleted()`. Retry
  while the server reports `processing`; C11 documents a retry `401` as completed deletion, in
  which case call `data.clearLocalData()` and sign out locally.
- **Household change:** call `data.dispose()` (or `runtime.dispose()`), create a new service for
  the next session, and pass `sessionActor` so a stale session cannot send after an account
  switch. Pending mutations cannot replay under another account.
- **Offline photo cache:** if the app stores any other cached photos outside this data layer,
  clear them on the same sign-out/deletion hooks. `createPhotoCache` keeps a durable LRU manifest
  and evicts least-recently-used photos above `maxFiles` (default 200) and `maxBytes` (default
  64 MiB). Eviction always preserves photos referenced by pending offline cooks, receipts/history
  and in-flight uploads via `retain`/`setProtectedProvider`; `offlineData` registers the journal
  provider automatically and `createDataService` retains photos through `PhotoService.uploadUri`.
  `prune()` runs eviction on demand.

A cook gets a durable local mutation ID, and `cookRemote` forwards it to C3. Offline photo saves
persist the selected JPEG through `PhotoCache` before enqueueing; retries use the same bytes and
Storage key. C11's `photo-upload` endpoint strips metadata and rejects direct bucket inserts.
`createPhotoUploader` requires UUID `householdId` and `uploadId` (the cook's durable `mutationId`),
posts a compact binary body (`householdId` + `uploadId` prelude followed by JPEG bytes, the legacy
JSON `{ householdId, uploadId, jpeg }` body is still accepted) with the user's bearer token (and
`apikey` when supplied) to the Edge Function, and maps results to `SyncFailure`: network/401/408/
425/429/5xx → `retry`; 400/403/413 and unreadable local photo → `rejected`; 409 → `conflict`;
malformed 200 → `retry`.
Already-uploaded object keys in the same household pass through; keys for another household are
rejected. If `actor`/`currentActor` is supplied, an account change before or during the request
fails with `retry` so an old mutation is not saved under the new account.

C8 supplies the list transport: `listRemote` reads `get_shopping_list` plus the `version`
column from `shopping_list_items`, then sends ticks to `tick_shopping_item` with
`expected_version` and a durable `mutation_id`. A stale `expected_version` returns SQLSTATE
`40001` and a reused mutation ID with different data returns `23505`; both become blocked
conflicts in the journal. Keep conflicts visible through `pending` and `resolveTick` (or
`data.resolveTick`) for the app to show. Realtime is wired by `data.subscribeList(listener)` on
`shopping_list_items` filtered by `household_id=eq.<uuid>`; reload through `data.api.list()` when
notified. Person removal uses the C2 follow-up RPC `remove_household_person(household, person)`
(new migration), so `data.removePerson(id)` is enabled in Table.

The C9 modules are also exported directly for custom wiring: `createPhotoCache`/`expoPhotoFiles`
in `photo-cache.ts`, `createPhotoUploader` in `photo-upload.ts`,
`lifecycleWaker`/`createOfflineRuntime` in `runtime.ts`, and `defaultNewId` in `ids.ts`.

## Clearing guarantees

- `sqliteJournalStore` enables `PRAGMA secure_delete = ON` so deleted rows (cached dishes, cooks,
  history, queued mutations, photo URLs, household/people/Tonight/Cookbook caches) are
  overwritten; `removeScope`/`removeActor` delete only the requested actor and checkpoint WAL.
- `clearAccountLocalData({ actor, store, photos })` (also used by `runtime.signOut()` /
  `runtime.accountDeleted()` and `data.signOut()`) disposes every active `offlineData` instance
  for that actor, removes all of the actor's journal scopes for every household (including the
  reserved household cache scope), and deletes `<documents>/butterthumb/<actor>/` (all cached
  photo files for that actor). Other accounts on the same device are untouched.
- Pending mutations cannot replay under another account: each queue entry records its
  actor/household, `sessionActor` guards sends, active sessions are disposed on clear, and an
  in-flight remote response that returns after clearing does not write the journal back.
- `offlineData.clearLocalData()` clears one household scope and its photo directory and disposes
  that scope; the household cache stays so the app can still cold-start to that household. Use
  `clearAccountLocalData` (or `data.signOut()` / runtime sign-out) for logout/deletion across
  households.

## Tests

```sh
node --test app/src/data/tests/*.test.mjs
```

Run with Node 24 (uses `node:sqlite` and native TypeScript stripping). The unit/integration suite
runs all data-layer tests (local-stack tests skip automatically without a Supabase stack) and
type-checks with `tsc --noEmit --strict --noUncheckedIndexedAccess` on `app/src/data/*.ts`.
It covers every adapter argument and response mapping, auth/household/invite flows, guest
Apple/email linking, stable Edge error codes, session/account-switch guards, AppState
auto-refresh, offline cold start and caches, SQLite journal/outbox, C8/C3 transports, offline
manual C8 additions and conflict resolution, account/local clearing, deletion retry completion,
offline sign-out fallback, photo cache + upload, and runtime lifecycle/reconnect. The exact
current test count is reported by `node --test` and the `c9-offline` workflow.

`local-stack.test.mjs` is skipped unless `SUPABASE_STATUS_ENV` points at
`supabase status -o env`; when set against a disposable local Supabase stack with all backend
migrations/functions it creates real Auth users and exercises import (including C5 source-link
validation), cook + photo, propose → accept → restore, person removal, list/tick with
`tickedByName`, C6 Tonight `missing` from the real household shopping list, plan, export/delete,
and anonymous signup + email linking. Both flows passed on disposable probe
`chatgpt/backend-qa-data-gaps-probe2` (commit `361775f`, database job `160728560208`, run
`51984565347`, 2m 27s), merging the C4+C5+C6+C7+C8+C10+C11 stack, C8 `eef5617` and C6 `8b593c5`
with the backend QA database workflow and this branch; the log shows `local-stack.test.mjs` 2/2
passed plus clean migrations and all pgTAP suites (including `shopping_list_security.test.sql`
19 assertions and `tonight_missing.test.sql` 8 assertions), HTTP/Edge checks (`shopping-list`,
`tonight`, `import-recipe` runtime smoke, etc.) passed. That run used pasted-text import, a
bad-photo Look (`unclear` without calling a provider) and local-rules proposal metering; real
vision provider, live URL import, hosted Apple/manual-linking and hosted deployment remain
operator/device checks.

The macOS/App Store device flight-mode termination + reconnect check and real iPhone camera/auth
checks remain real-device gates for Angelo; Node and local-stack tests do not claim real-device
verification.
