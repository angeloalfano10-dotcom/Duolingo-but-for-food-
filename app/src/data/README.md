# Butterthumb app data layer

This folder is the only bridge between the Expo screens and the Supabase backend. It owns the
shared `Api` implementation, authentication/household bootstrap, private photo uploads, realtime
shopping list, error mapping and the C9 offline journal/runtime. Screens must not call `fetch`,
Supabase or local `sampleData` modules directly.

## Wiring in the app (Angelo)

Add the runtime packages to `app/package.json` (the React Native app owns its package manifest):

- `@supabase/supabase-js` (anon key only; never a service-role key)
- `@react-native-async-storage/async-storage` (Supabase session persistence)
- `expo-image-picker` or `expo-camera`, `expo-image-manipulator` and `expo-file-system` (legacy
  API used by `expoPhotoFiles`) for the `readPhoto` callback and `PhotoCache` conversion
  (convert HEIC/PNG to JPEG, bake orientation, resize, return base64)
- `expo-sqlite` for the C9 journal (`openDatabaseSync('butterthumb.db')`)
- `expo-apple-authentication` for native Apple sign-in tokens
- a reconnect source (`expo-network` or `@react-native-community/netinfo`) for the C9 runtime
- `react-native-purchases` (RevenueCat) for purchases/restore; server entitlements arrive
  through `household_plan` / the RevenueCat webhook
- speech recognition (for the after-dinner voice note; the current screen is a placeholder)

Create one authenticated Supabase client at app start (PKCE, persisted session, `detectSessionInUrl:
false` on React Native), then build the data service. `createDataService` requires a signed-in
session, verifies the user has a household (creating `Home` if none exists), builds the real
Supabase `Api`, and — when `offline` is supplied — builds C9's offline runtime (SQLite journal,
retry/backoff, lifecycle/reconnect wakeups, photo cache and account-scoped clearing).

```ts
const data = await createDataService({
  client: supabase,
  householdName: 'Home',
  readPhoto: async (uri) => ({ base64: jpegBase64, mediaType: 'image/jpeg' }),
  photoConsent: () => hasLookConsent,
  // Recommended: account-switch-safe uploader with durable upload IDs (or a factory
  // receiving the resolved { actor, household } context).
  photoUploader: ({ household }) => createPhotoUploader({
    endpoint: `${SUPABASE_URL}/functions/v1/photo-upload`,
    anonKey: SUPABASE_ANON_KEY,
    householdId: household.id,
    accessToken: () => session.access_token,
    readBase64: uri => photos.readBase64(uri),
    actor: session.user.id,
    currentActor: () => currentSession?.user.id ?? null,
  }),
  offline: {
    db: openDatabaseSync('butterthumb.db') as unknown as SQLite,
    photos: ({ actor, household }) => createPhotoCache({
      actor,
      household: household.id,
      files: expoPhotoFiles(FileSystem),
      toJpeg: uri => toJpegBase64(uri), // manipulator: HEIC/PNG -> JPEG, orientation baked
    }),
    online: () => networkOnline,
    appState: AppState,
    subscribeReconnect: networkSubscribeReconnect,
    sessionActor: () => currentSession?.user.id ?? null,
  },
});
```

`photoUploader` and `offline.photos` accept either an instance or a factory receiving the
resolved `{ actor, household }` so the first-run household id is available without bootstrapping
twice. `data.api` is the shared `Api`, offline-wrapped when an offline store/db is supplied, plus
extended screen operations (`dishes`, `versions`, `restoreVersion`, `removePerson`,
`addListItem`, `plan`, `linkHouseholdSubscription`, `exportAccount`, `deleteAccount`,
`subscribeList`, `uploadPhoto`, `pending`, `resolveTick`, `flush`, `dispose`, `clearLocalData`,
`signOut`, `runtime`). See [INTEGRATION_AUDIT.md](./INTEGRATION_AUDIT.md) for the exact
screen-by-screen frontend changes still required and the backend gaps.

Lifecycle and clearing:

- Pass `AppState` and a network reconnect subscription to `createOfflineRuntime` (through
  `createDataService({ offline })` or directly); it starts `offlineData.start` and retries on
  reconnect and foreground. `data.dispose()` stops timers/listeners on unmount or household
  change without clearing.
- **Sign out:** `await data.signOut()` clears every local journal scope and cached photo for the
  actor, then signs out of Supabase. If wiring the C9 runtime directly, call
  `await runtime.signOut()` **before or while** the auth session is cleared.
- **Account deletion:** `data.deleteAccount()` calls C11's `account-delete`; on `{status:'deleted'}`
  it clears local data for that actor via `runtime.accountDeleted()`. Retry while the server
  reports `processing`; C11 documents a retry `401` as completed deletion, in which case call
  `data.clearLocalData()` and sign out locally.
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
`expected_version` and a durable `mutation_id` (`versions` is supplied by `createDataService` or
`cookRemote`/`listRemote` wiring). A stale `expected_version` returns SQLSTATE `40001` and a
reused mutation ID with different data returns `23505`; both become blocked conflicts in the
journal. Keep conflicts visible through `pending` and `resolveTick` (or `data.resolveTick`) for
the app to show. Realtime is wired by `data.subscribeList(listener)` on `shopping_list_items`
filtered by `household_id=eq.<uuid>`; reload through `data.api.list()` when notified.

The C9 modules are also exported directly for custom wiring: `createPhotoCache`/`expoPhotoFiles`
in `photo-cache.ts`, `createPhotoUploader` in `photo-upload.ts`, and
`lifecycleWaker`/`createOfflineRuntime` in `runtime.ts`.

## Clearing guarantees

- `sqliteJournalStore` enables `PRAGMA secure_delete = ON` so deleted rows (cached dishes, cooks,
  history, queued mutations, photo URLs) are overwritten; `removeScope`/`removeActor` delete only
  the requested actor and checkpoint WAL.
- `clearAccountLocalData({ actor, store, photos })` (also used by `runtime.signOut()` /
  `runtime.accountDeleted()` and `data.signOut()`) disposes every active `offlineData` instance
  for that actor, removes all of the actor's journal scopes for every household, and deletes
  `<documents>/butterthumb/<actor>/` (all cached photo files for that actor). Other accounts on
  the same device are untouched.
- Pending mutations cannot replay under another account: each queue entry records its
  actor/household, `sessionActor` guards sends, active sessions are disposed on clear, and an
  in-flight remote response that returns after clearing does not write the journal back.
- `offlineData.clearLocalData()` clears one household scope and its photo directory and disposes
  that scope; use `clearAccountLocalData` (or `data.signOut()` / runtime sign-out) for
  logout/deletion across households.

## Tests

```sh
node --test app/src/data/tests/*.test.mjs
```

Run with Node 24 (uses `node:sqlite` and native TypeScript stripping). The unit/integration suite
uses an in-memory Supabase client to check every adapter argument and response mapping, plus the
C9 SQLite journal/outbox, C8/C3 transports, account/local clearing, photo cache + upload, runtime
lifecycle/reconnect, and account-switch isolation (35 passed, 1 skipped without a stack). It
passed type-checking with `tsc --noEmit --strict --noUncheckedIndexedAccess` on `app/src/data/*.ts`.

`local-stack.test.mjs` is skipped unless `SUPABASE_STATUS_ENV` points at
`supabase status -o env`; when set against a disposable local Supabase stack with all backend
migrations/functions it creates real Auth users and exercises import → cook + photo → propose →
accept → restore → list/tick → plan → export/delete. It passed on a disposable probe merging the
C4+C5+C6+C7+C8+C10+C11 stack with the backend QA database workflow (real Auth, PostgREST,
Storage and Edge Functions). That run used pasted-text import, a bad-photo Look (`unclear`
without calling a provider) and local-rules proposal metering; real vision provider, live URL
import and hosted deployment remain operator checks.

The macOS/App Store device flight-mode termination + reconnect check remains a real-device gate
for Angelo; Node tests do not claim real-device verification.
