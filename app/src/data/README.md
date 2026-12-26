# Butterthumb app data layer

This folder is the only bridge between the Expo screens and the Supabase backend. It owns the
shared `Api` implementation, authentication/household bootstrap (including guest-to-account
linking), private photo uploads, realtime shopping list, error mapping, session-refresh retry and
the C9 offline journal/runtime with offline cold-start caches. Screens must not call `fetch`,
Supabase or local `sampleData` modules directly.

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
- speech recognition for the after-dinner voice note (the current screen is a placeholder)

Also add `"allowImportingTsExtensions": true` under `compilerOptions` in `app/tsconfig.json`
(valid because Expo's base config has `noEmit: true`). The data layer uses explicit `.ts`
specifiers so the same files run in Node 24 tests and Metro; without this flag `app`'s
`npm run typecheck` reports TS5097 when it type-checks imported data files. No other app config
change is needed; Metro resolves the explicit `.ts` specifiers.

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
- **Freshness:** cached Cookbook/people/Tonight/dish/version/list/cook data is replaced whenever
  the corresponding online read succeeds. Import, Look, propose/accept, plan, export/delete,
  invites and other server-only actions require a connection; `saveCook` and list ticks are the
  queued writes.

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
  clear them on the same sign-out/deletion hooks.

A cook gets a durable local mutation ID, and `cookRemote` forwards it to C3. Offline photo saves
persist the selected JPEG through `PhotoCache` before enqueueing; retries use the same bytes and
Storage key. C11's `photo-upload` endpoint strips metadata and rejects direct bucket inserts.
`createPhotoUploader` requires UUID `householdId` and `uploadId` (the cook's durable `mutationId`),
posts `{ householdId, uploadId, jpeg }` with the user's bearer token (and `apikey` when supplied)
to the Edge Function, and maps results to `SyncFailure`: network/401/408/425/429/5xx → `retry`;
400/403/413 and unreadable local photo → `rejected`; 409 → `conflict`; malformed 200 → `retry`.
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
runs 48 tests (46 passed, 2 local-stack tests skipped without a stack) and type-checks with
`tsc --noEmit --strict --noUncheckedIndexedAccess` on `app/src/data/*.ts`. It covers every
adapter argument and response mapping, auth/household/invite flows, guest Apple/email linking
and conflict mapping, coalesced refresh and 401 retry, session/account-switch guards, AppState
auto-refresh, offline cold start and caches, SQLite journal/outbox, C8/C3 transports,
account/local clearing, photo cache + upload, runtime lifecycle/reconnect, account-switch
isolation, and guards that runtime modules avoid Node-only APIs for Expo/Hermes.

`local-stack.test.mjs` is skipped unless `SUPABASE_STATUS_ENV` points at
`supabase status -o env`; when set against a disposable local Supabase stack with all backend
migrations/functions it creates real Auth users and exercises import (including C5 source-link
validation), cook + photo, propose → accept → restore, person removal, list/tick, plan,
export/delete, and anonymous signup + email linking. Both flows passed on disposable probe
`chatgpt/backend-qa-data-gaps-probe` (commit `81b6f5d`, database job `160711780017`, run
51979288498, 2m 49s), merging the C4+C5+C6+C7+C8+C10+C11 stack (including C5
`f229b83`/`014769b`) with the backend QA database workflow and this branch; the log shows
`local-stack.test.mjs` 2/2 passed plus all existing pgTAP/HTTP/Edge checks (`import-recipe`
runtime smoke passed). That run used pasted-text import, a bad-photo Look (`unclear` without
calling a provider) and local-rules proposal metering; real vision provider, live URL import,
hosted Apple/manual-linking and hosted deployment remain operator/device checks.

The macOS/App Store device flight-mode termination + reconnect check and real iPhone camera/auth
checks remain real-device gates for Angelo; Node and local-stack tests do not claim real-device
verification.
