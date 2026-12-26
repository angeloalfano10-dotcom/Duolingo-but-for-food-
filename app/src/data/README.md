# C9 offline data

`offlineData` wraps the existing shared `Api`. Create an instance per authenticated user and active household. Use `sqliteJournalStore` with the Expo SQLite database supplied by the app. After loading an active recipe online, `getDish` can read it offline. Cook logs and list ticks persist before the UI receives success.

Wire `start` to network-reconnect and foreground events. Its retry timer uses persisted deadlines while the app is active. Dispose the subscription on sign-out and household change. A cook gets a durable local mutation ID, and `cookRemote` forwards it to C3. Persist any selected local photo before enqueueing and use the same Storage key for every retry.

C8 supplies the list transport: `listRemote` reads `get_shopping_list` plus the `version` column from `shopping_list_items`, then sends ticks to `tick_shopping_item` with `expected_version` and a durable `mutation_id`. A stale `expected_version` returns SQLSTATE `40001` and a reused mutation ID with different data returns `23505`; both become blocked conflicts in the journal. The wrapper keeps conflicts visible through `pending` and `resolveTick` for the app to show. Wire the remote like this:

```ts
const remote = {
  saveCook: cookRemote({ household, rpc, photoKey }),
  ...listRemote({
    household,
    rpc,
    versions: async (household) => {
      const result = await supabase
        .from('shopping_list_items')
        .select('id,version')
        .eq('household_id', household);
      return { data: result.data, error: result.error ?? undefined };
    },
  }),
};
```

The SQLite tests run with Node 24 using `node --test app/src/data/tests/*.test.mjs`. Angelo needs to add `expo-sqlite` to the app, wire its lifecycle, and test reconnect and termination on iOS.
