// Application lifecycle + Expo SQLite integration for C9 offline data.
// Everything takes structural dependencies so app files only need a few lines of wiring and
// the Expo packages remain owned by the app's package.json (requested from Angelo).
import {
  clearAccountLocalData,
  offlineData,
  sqliteJournalStore,
} from './offline.ts';
import type { JournalStore, OfflineData, OfflineOptions, SQLite } from './offline.ts';
import type { PhotoCache } from './photo-cache.ts';

export interface AppStateLike {
  addEventListener(type: 'change', listener: (state: string) => void): { remove(): void };
}

export interface LifecycleWakerOptions {
  /** React Native AppState module. A change to "active" retries queued work. */
  appState?: AppStateLike;
  /** Network reconnect subscription (NetInfo or expo-network). Returns an unsubscribe function. */
  subscribeReconnect?: (listener: () => void) => () => void;
}

/** Turns foreground and network-reconnect events into the wake callback offlineData.start expects. */
export function lifecycleWaker({ appState, subscribeReconnect }: LifecycleWakerOptions) {
  return (wake: () => void): (() => void) => {
    const cleanups: Array<() => void> = [];
    let active = true;
    const safeWake = () => {
      if (active) wake();
    };
    if (appState) {
      const subscription = appState.addEventListener('change', (state) => {
        if (state === 'active') safeWake();
      });
      cleanups.push(() => subscription.remove());
    }
    if (subscribeReconnect) {
      const unsubscribe = subscribeReconnect(safeWake);
      if (typeof unsubscribe === 'function') cleanups.push(unsubscribe);
    }
    return () => {
      active = false;
      for (const cleanup of cleanups.splice(0)) {
        try {
          cleanup();
        } catch {
          // Lifecycle cleanup is best effort.
        }
      }
    };
  };
}

export interface OfflineRuntimeOptions {
  actor: string;
  household: string;
  api: OfflineOptions['api'];
  remote: OfflineOptions['remote'];
  online(): boolean;
  newId(): string;
  now?: () => number;
  photos?: PhotoCache;
  onListChange?: () => void;
  sessionActor?: () => string | null;
  /** Pass the database from expo-sqlite's openDatabaseSync(), or an existing store. */
  db?: SQLite;
  store?: JournalStore;
  appState?: AppStateLike;
  subscribeReconnect?: (listener: () => void) => () => void;
}

export interface OfflineRuntime {
  api: OfflineData['api'];
  data: OfflineData;
  flush(): Promise<void>;
  pending: OfflineData['pending'];
  resolveTick: OfflineData['resolveTick'];
  /** Stops timers and lifecycle listeners for an unmount or household change without clearing. */
  dispose(): void;
  /** Clears this actor's SQLite journals, queued mutations, cached photo files and URLs. */
  signOut(): Promise<void>;
  /** Same local wipe to call once the account-delete endpoint reports success (or completed 401). */
  accountDeleted(): Promise<void>;
}

export async function createOfflineRuntime(options: OfflineRuntimeOptions): Promise<OfflineRuntime> {
  if (!options.store && !options.db) {
    throw new Error('Pass the Expo SQLite database (db) or a journal store.');
  }
  let store: JournalStore;
  if (options.store) {
    store = options.store;
  } else {
    store = await sqliteJournalStore(options.db as SQLite);
  }
  const data = offlineData({
    actor: options.actor,
    household: options.household,
    store,
    api: options.api,
    remote: options.remote,
    online: options.online,
    newId: options.newId,
    now: options.now,
    photos: options.photos,
    onListChange: options.onListChange,
    sessionActor: options.sessionActor,
  });
  const unsubscribe = data.start(lifecycleWaker({
    appState: options.appState,
    subscribeReconnect: options.subscribeReconnect,
  }));
  let unsubscribed = false;
  function unsubscribeOnce() {
    if (unsubscribed) return;
    unsubscribed = true;
    try {
      unsubscribe();
    } catch {
      // Already unsubscribed.
    }
  }

  async function clear(): Promise<void> {
    unsubscribeOnce();
    await clearAccountLocalData({ actor: options.actor, store, photos: options.photos });
  }

  return {
    api: data.api,
    data,
    flush: data.flush,
    pending: data.pending,
    resolveTick: data.resolveTick,
    dispose() {
      unsubscribeOnce();
      data.dispose();
    },
    signOut: clear,
    accountDeleted: clear,
  };
}
