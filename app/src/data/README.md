# C9 offline data

`offlineData` wraps the existing shared `Api`. Create an instance per authenticated user and active household. Use `sqliteJournalStore` with the Expo SQLite database supplied by the app. After loading an active recipe online, `getDish` can read it offline. Cook logs and list ticks persist before the UI receives success.

Wire `start` to network-reconnect and foreground events. Its retry timer uses persisted deadlines while the app is active. Dispose the subscription on sign-out and household change. A cook gets a durable local mutation ID, and `cookRemote` forwards it to C3. Persist any selected local photo before enqueueing and use the same Storage key for every retry. C8 must expose per-item revisions and atomically apply a tick only if its revision matches, returning the same outcome for a replayed mutation ID. The wrapper keeps conflicts visible through `pending` and `resolveTick` for the app to show.

The SQLite tests run with Node 24 using `node --test app/src/data/tests/offline.test.mjs`. Angelo needs to add `expo-sqlite` to the app, wire its lifecycle, and test reconnect and termination on iOS. Production list synchronization is pending the C8 transport contract.
