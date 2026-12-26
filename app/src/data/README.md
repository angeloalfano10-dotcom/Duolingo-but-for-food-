# Butterthumb app data layer

This folder is the only bridge between the Expo screens and the Supabase backend. It owns the
shared `Api` implementation, authentication/household bootstrap, private photo uploads, realtime
shopping list, error mapping and the C9 offline journal. Screens must not call `fetch`, Supabase
or local `sampleData` modules directly.

## Wiring in the app (Angelo)

Add the runtime packages to `app/package.json` (the React Native app owns its package manifest):

- `@supabase/supabase-js` (anon key only; never a service-role key)
- `@react-native-async-storage/async-storage` (Supabase session persistence)
- `expo-image-picker` or `expo-camera`, `expo-image-manipulator` and `expo-file-system` for the
  `readPhoto` callback (convert HEIC/PNG to JPEG, bake orientation, resize, return base64)
- `expo-sqlite` for `sqliteJournalStore` (C9)
- `expo-apple-authentication` for native Apple sign-in tokens
- `react-native-purchases` (RevenueCat) for purchases/restore; server entitlements arrive
  through `household_plan` / the RevenueCat webhook
- speech recognition (for the after-dinner voice note; the current screen is a placeholder)

Create one authenticated Supabase client at app start (PKCE, persisted session, `detectSessionInUrl:
false` on React Native), pass it to `createDataService` as `client`, and provide `readPhoto`:

```ts
const data = await createDataService({
  client: supabase,
  householdName: 'Home',
  readPhoto: async (uri) => ({ base64: jpegBase64, mediaType: 'image/jpeg' }),
  photoConsent: () => hasLookConsent,
  offline: {
    store: await sqliteJournalStore(SQLite.openDatabaseAsync('butterthumb.db')),
    online: () => isOnline,
  },
});
```

`createDataService` requires a signed-in session, ensures the user has a household (creates
`Home` if none exists), and returns `data.api` (the shared `Api`, offline-wrapped when an
offline store is supplied) plus extended screen operations (`dishes`, `versions`,
`restoreVersion`, `addListItem`, `plan`, `linkHouseholdSubscription`, `exportAccount`,
`deleteAccount`, `subscribeList`, `uploadPhoto`, `pending`, `flush`, `clearLocalData`,
`signOut`). See [INTEGRATION_AUDIT.md](./INTEGRATION_AUDIT.md) for the exact screen-by-screen
frontend changes still required and the backend gaps.

Start/stop sync with the app lifecycle: wire `data.startOffline(subscribe)` to foreground and
network-reconnect events, call `data.flush()` when returning online, and unsubscribe/dispose it
on sign-out or household change. Call `data.signOut()` (which clears the SQLite journal before
Supabase sign-out) and `data.clearLocalData()` after account deletion. A cook gets a durable
local mutation ID, and `cookRemote` forwards it to C3. Persist any selected local photo before
enqueueing and use the same Storage key for every retry; C11's `photo-upload` endpoint strips
metadata and rejects direct bucket inserts.

C8 supplies the list transport: `listRemote` reads `get_shopping_list` plus the `version`
column from `shopping_list_items`, then sends ticks to `tick_shopping_item` with
`expected_version` and a durable `mutation_id`. A stale `expected_version` returns SQLSTATE
`40001` and a reused mutation ID with different data returns `23505`; both become blocked
conflicts in the journal. Keep conflicts visible through `pending` and `resolveTick` for the
app to show. Realtime is wired by `data.subscribeList(listener)` on
`shopping_list_items` filtered by `household_id=eq.<uuid>`; reload through `data.api.list()`
when notified.

## Tests

```sh
node --test app/src/data/tests/*.test.mjs
```

The unit/integration suite runs on Node 24 (type stripping) and uses an in-memory Supabase client
to check every adapter argument and response mapping. `local-stack.test.mjs` is skipped unless
`SUPABASE_STATUS_ENV` points at `supabase status -o env`; when set against a disposable local
Supabase stack with all backend migrations/functions it creates real Auth users and exercises
import → cook + photo → propose → accept → restore → list/tick → plan → export/delete.
