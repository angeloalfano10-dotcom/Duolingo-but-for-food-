# C9 offline data

`offlineData` wraps the existing shared `Api` with a SQLite journal: cached dishes/cooks/history/recipes, queued cooks and shopping ticks, retry/backoff, durable mutation IDs, and per-actor/per-household isolation. `listRemote` and `cookRemote` speak C8/C3, and `photo-upload.ts` sends cook photos through C11's sanitized `photo-upload` endpoint.

## Wiring in the app (Angelo)

This folder is owned by backend; the app files, `app/package.json` and lifecycle hooks are owned by the swarm. The needed app dependencies are `expo-sqlite`, `expo-file-system` (legacy API) and `expo-image-manipulator`, plus a reconnect source (`expo-network` or NetInfo). A minimal wiring is:

```ts
import { openDatabaseSync } from 'expo-sqlite';
import * as FileSystem from 'expo-file-system/legacy';
import { AppState } from 'react-native';
import { createPhotoCache, expoPhotoFiles } from './photo-cache.ts';
import { createPhotoUploader } from './photo-upload.ts';
import { createOfflineRuntime } from './runtime.ts';
```

1. When a session is signed in, open the database `openDatabaseSync('butterthumb.db')` and build one runtime per active actor+household. Pass `AppState` and the network reconnect subscription to `createOfflineRuntime`; it starts `offlineData.start` and retries on reconnect and foreground.
2. Pass a `PhotoCache` built with `createPhotoCache({ actor, household, files: expoPhotoFiles(FileSystem), toJpeg })`. `toJpeg` uses `expo-image-manipulator` to convert HEIC/PNG to JPEG and bake EXIF orientation into the pixels, then reads base64 (`readAsStringAsync(uri, { encoding: 'base64' })`). `offlineData.saveCook` persists the converted photo before enqueueing so retries use the same bytes and upload key.
3. Build `photoKey` with `createPhotoUploader({ endpoint: `${SUPABASE_URL}/functions/v1/photo-upload`, anonKey, householdId: household, accessToken: () => session.access_token, readBase64: uri => photos.readBase64(uri), actor, currentActor: () => currentSession?.user.id ?? null })`. Pass `photoKey: uploader.photoKey` to `cookRemote`; it returns the returned Storage object key and the same `mutationId` (UUID) is used for `uploadId` on every retry.
4. Wire `cookRemote` and `listRemote` as below. `listRemote` reads `get_shopping_list` plus `version` from `shopping_list_items` and sends ticks to `tick_shopping_item` with `expected_version` and durable `mutation_id`; stale `40001`/replayed `23505` become blocked conflicts shown through `pending`/`resolveTick`.
5. App lifecycle hooks requested from Angelo:
   - **Sign out:** `await runtime.signOut()` **before or while** the auth session is cleared. It disposes active instances, deletes every SQLite journal scope for the actor (`PRAGMA secure_delete = ON` + WAL checkpoint), and deletes the actor's cached photo directory (files and cached URLs).
   - **Account deletion:** call `await runtime.accountDeleted()` after `/account-delete` returns `200 {status:'deleted'}` or on a retry `401` (C11 documents 401 as completed deletion). This clears all local data for that actor; server deletion cannot reach device storage.
   - **Household change / unmount:** `runtime.dispose()` stops timers/listeners; call `signOut`/`accountDeleted` when logging out or deleting. Create a new runtime for the next session and pass `sessionActor` so a stale session cannot send after an account switch.
   - **Offline photo cache:** if the app stores any other cached photos outside this data layer, clear them on the same sign-out/deletion hooks.

```ts
const remote = {
  saveCook: cookRemote({ household, rpc, photoKey: uploader.photoKey }),
  ...listRemote({
    household,
    rpc,
    versions: async (household) => {
      const result = await supabase.from('shopping_list_items')
        .select('id,version').eq('household_id', household);
      return { data: result.data, error: result.error ?? undefined };
    },
  }),
};
const runtime = await createOfflineRuntime({
  actor, household, db, api, remote, photos,
  online: () => networkOnline,
  newId: () => crypto.randomUUID(), // must be a UUID (used for mutation_id and photo uploadId)
  sessionActor: () => currentSession?.user.id ?? null,
  appState: AppState,
  subscribeReconnect: networkSubscribeReconnect,
});
```

Links: `createPhotoCache`/`expoPhotoFiles` are in `photo-cache.ts`; `createPhotoUploader` in `photo-upload.ts`; `lifecycleWaker`/`createOfflineRuntime` in `runtime.ts`. `index.ts` is owned by the butterthumb 3 data-integration branch so this C9 work does not edit it; that branch can re-export these modules when it wires the app.

## Clearing guarantees

- `sqliteJournalStore` enables `PRAGMA secure_delete = ON` so deleted rows (cached dishes, cooks, history, queued mutations, photo URLs) are overwritten; `removeScope`/`removeActor` delete only the requested actor and checkpoint WAL.
- `clearAccountLocalData({ actor, store, photos })` (also used by `runtime.signOut()`/`accountDeleted()`) disposes every active `offlineData` instance for that actor, removes all of the actor's journal scopes for every household, and deletes `<documents>/butterthumb/<actor>/` (all cached photo files for that actor). Other accounts on the same device are untouched.
- Pending mutations cannot replay under another account: each queue entry records its actor/household, `sessionActor` guards sends, active sessions are disposed on clear, and an in-flight remote response that returns after clearing does not write the journal back.
- `offlineData.clearLocalData()` clears one household scope and its photo directory; use `clearAccountLocalData` (or runtime sign-out) for logout/deletion across households.

## Photo upload contract

`createPhotoUploader` requires UUID `householdId` and `uploadId` (the cook's durable `mutationId`), posts `{ householdId, uploadId, jpeg }` with the user's bearer token (and `apikey` when supplied) to the Edge Function, and maps results to `SyncFailure`: network/401/408/425/429/5xx → `retry`; 400/403/413 and unreadable local photo → `rejected`; 409 → `conflict`; malformed 200 → `retry`. Already-uploaded object keys in the same household pass through; keys for another household are rejected. If `actor`/`currentActor` is supplied, an account change before or during the request fails with `retry` so an old mutation is not saved under the new account. Uploads only happen from the raw JPEG bytes persisted before enqueueing, so retries preserve the digest expected by `photo-upload`.

## Tests

Run with Node 24 (uses `node:sqlite` and native TypeScript stripping):

```
node --test app/src/data/tests/*.test.mjs
```

Coverage: SQLite journal/outbox, C8/C3 transports, account/local clearing, photo cache + upload, runtime lifecycle/reconnect, and account-switch isolation. The macOS/App Store device flight-mode termination + reconnect check remains a real-device gate for Angelo; Node tests do not claim real-device verification.
