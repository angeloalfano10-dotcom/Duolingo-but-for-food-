// One entry point the app calls after sign-in: authenticates, resolves/creates the active
// household, builds the real Supabase Api, and optionally wraps it with C9's offline journal.
// Offline cold start needs no network: the household list/selection is cached in the journal
// store, and Cookbook/people/Tonight/dish/list/cook reads use their last-loaded cache.

import type { Api, Id, ListItem, Version } from '../../../packages/shared/src/types.ts';
import { createAuthService, type AuthService, type SessionUser } from './auth.ts';
import { cookRemote } from './cook-remote.ts';
import { DataError } from './errors.ts';
import { clearGroceryPersonalisationActor } from './grocery/personalisation.ts';
import type { OfflineListItemDraft } from './offline.ts';
import {
  createHouseholdService,
  type Household,
  type HouseholdService,
} from './households.ts';
import { defaultNewId } from './ids.ts';
import { listRemote } from './list-remote.ts';
import { mapListVersions, type HouseholdPlan } from './mapping.ts';
import {
  readHouseholdCache,
  sqliteJournalStore,
  writeHouseholdCache,
  type HouseholdCache,
  type JournalStore,
  type SQLite,
} from './offline.ts';
import type { PhotoCache } from './photo-cache.ts';
import type { PhotoUploader } from './photo-upload.ts';
import {
  createPhotoService,
  type PhotoReader,
} from './photos.ts';
import {
  createOfflineRuntime,
  type AppStateLike,
  type OfflineRuntime,
} from './runtime.ts';
import {
  createSupabaseApi,
  type AddListItemInput,
  type DishSummary,
  type GroceryAddInput,
  type GroceryEditInput,
  type GroceryUndoInput,
  type SupabaseApi,
} from './supabase-api.ts';
import {
  asDataClient,
  createRpc,
  withSessionRefresh,
  type DataClient,
} from './supabase-client.ts';

export interface DataServiceContext {
  actor: string;
  household: Household;
  /** Current signed-in actor; null after sign-out/session expiry and updated by auth events. */
  currentActor(): string | null;
}

export type DataServiceOption<T> =
  | T
  | ((context: DataServiceContext) => T | Promise<T>);

export interface DataServiceOptions {
  client: DataClient | unknown;
  /** Existing selected household; omitted -> first membership or a new "Home" household. */
  householdId?: Id;
  householdName?: string;
  newId?: () => Id;
  readPhoto?: PhotoReader;
  photoConsent?: boolean | (() => boolean);
  storageBaseUrl?: string;
  /** C9 uploader for photo-upload (account-switch guarded, durable upload IDs). */
  photoUploader?: DataServiceOption<PhotoUploader>;
  /** React Native AppState: starts/stops Supabase auto-refresh and refreshes on foreground. */
  appState?: AppStateLike;
  /** Pass a C9 journal store/db to enable queued cook saves and shopping-list ticks offline. */
  offline?: {
    store?: JournalStore;
    db?: SQLite;
    photos?: DataServiceOption<PhotoCache>;
    online?: () => boolean;
    newId?: () => Id;
    sessionActor?: () => string | null;
    appState?: AppStateLike;
    subscribeReconnect?: (listener: () => void) => () => void;
  };
}

export interface GroceryServiceAddInput extends GroceryAddInput {
  /** Optimistic list row rendered while an offline mutation is pending. */
  optimistic: OfflineListItemDraft;
  /** Existing list row id when the addition merges into a known row. */
  targetId?: string;
}

export interface GroceryServiceUndoInput extends GroceryUndoInput {
  /** Previous row state restored optimistically; null when the added row disappears. */
  optimistic?: ListItem | null;
}

export interface GroceryServiceEditInput extends GroceryEditInput {
  optimistic: ListItem;
}

export interface DataService {
  user: SessionUser;
  household: Household;
  auth: AuthService;
  households: HouseholdService;
  /** Shared Api. Offline-wrapped when `offline.store` or `offline.db` was supplied. */
  api: Api;
  /** Direct online Supabase implementation including extended screen operations. */
  online: SupabaseApi;
  dishes(query?: string): Promise<DishSummary[]>;
  versions(dishId: Id): Promise<Version[]>;
  restoreVersion(dishId: Id, versionId: Id): Promise<Version>;
  removePerson(id: Id): Promise<void>;
  addListItem(input: AddListItemInput): Promise<Id>;
  /** Smart grocery list operations: optimistic/offline queued when C9 runtime is configured. */
  addGroceryItem(input: GroceryServiceAddInput): Promise<{ item: ListItem; mutationId: string }>;
  undoGroceryItemAdd(input: GroceryServiceUndoInput): Promise<void>;
  setGroceryItemAmount(input: GroceryServiceEditInput): Promise<ListItem | void>;
  plan(): Promise<HouseholdPlan>;
  linkHouseholdSubscription(): Promise<void>;
  exportAccount(): Promise<Record<string, unknown>>;
  deleteAccount(): Promise<{ status: 'deleted' | 'processing' }>;
  uploadPhoto(uri: string): Promise<Id>;
  subscribeList(listener: () => void): () => void;
  pending(): Promise<unknown[]>;
  resolveTick(id: string, resolution: 'use-server' | 'retry'): Promise<void>;
  flush(): Promise<void>;
  dispose(): void;
  clearLocalData(): Promise<void>;
  signOut(options?: { local?: boolean }): Promise<void>;
  runtime: OfflineRuntime | null;
}

export async function createDataService(options: DataServiceOptions): Promise<DataService> {
  const baseClient = asDataClient(options.client);
  const auth = createAuthService(baseClient);
  const newId = options.newId ?? defaultNewId;
  const offlineOptions = options.offline;
  const offlineSetup: Promise<JournalStore | undefined> = (async () => {
    if (!offlineOptions) return undefined;
    if (!offlineOptions.store && !offlineOptions.db) {
      throw new DataError('invalid_input', 'Pass a SQLite database or journal store for offline mode.');
    }
    return offlineOptions.store ?? await sqliteJournalStore(offlineOptions.db as SQLite);
  })();
  const [user, offlineStore] = await Promise.all([auth.require(), offlineSetup]);
  let currentActor: string | null = user.actorId;

  // Every data request retries once after refreshing the session when the server answers 401.
  const client = withSessionRefresh(baseClient, async () => {
    try {
      return (await auth.refresh()) !== null;
    } catch {
      return false;
    }
  });

  let cacheReady = false;
  const persistentStore = offlineStore;
  const householdCache = persistentStore ? {
    read: async (): Promise<Household[] | null> =>
      (await readHouseholdCache(persistentStore as JournalStore, user.actorId))?.households ?? null,
    write: async (list: Household[]): Promise<void> => {
      if (!cacheReady) return;
      const existing = await readHouseholdCache(persistentStore as JournalStore, user.actorId);
      const value: HouseholdCache = { households: list };
      if (existing?.selectedHouseholdId) value.selectedHouseholdId = existing.selectedHouseholdId;
      await writeHouseholdCache(persistentStore as JournalStore, user.actorId, value);
    },
  } : undefined;
  const households = createHouseholdService(client, user.actorId, householdCache);

  const isOfflineNow = options.offline?.online ? options.offline.online() === false : false;
  let householdList: Household[];
  try {
    householdList = await households.list();
  } catch (error) {
    if (
      offlineStore
      && error instanceof DataError
      && (error.code === 'unavailable' || error.code === 'offline')
    ) {
      throw new DataError(
        'unavailable',
        'Open Butterthumb online once to set up this household on this device.',
        { status: error.status, cause: error },
      );
    }
    throw error;
  }

  let household: Household;
  if (typeof options.householdId === 'string' && options.householdId.trim() !== '') {
    const found = householdList.find((entry) => entry.id === options.householdId);
    if (!found) {
      throw new DataError(
        'no_household',
        isOfflineNow
          ? 'That household has not been saved for offline use.'
          : 'That household is not available for this account.',
      );
    }
    household = found;
  } else if (householdList.length > 0) {
    household = householdList.find((entry) => entry.role === 'owner') ?? householdList[0]!;
  } else if (isOfflineNow) {
    throw new DataError(
      'unavailable',
      'Open Butterthumb online once to set up this household on this device.',
    );
  } else {
    const clean = (options.householdName ?? 'Home').trim() || 'Home';
    const id = await households.create(clean);
    household = { id, name: clean, role: 'owner' };
    householdList = [household];
  }

  if (persistentStore) {
    try {
      await writeHouseholdCache(persistentStore, user.actorId, {
        households: householdList,
        selectedHouseholdId: household.id,
      });
    } catch {
      // The household still works online if the cache write fails.
    }
    cacheReady = true;
  }

  const context: DataServiceContext = {
    actor: user.actorId,
    household,
    currentActor: () => currentActor,
  };
  const photosOption = options.offline?.photos;
  const pendingUploader = typeof options.photoUploader === 'function'
    ? options.photoUploader(context)
    : options.photoUploader;
  const pendingPhotos = typeof photosOption === 'function'
    ? photosOption(context)
    : photosOption;
  const [photoUploader, offlinePhotos] = await Promise.all([pendingUploader, pendingPhotos]);
  const retainPhoto = offlinePhotos?.retain ? offlinePhotos.retain.bind(offlinePhotos) : undefined;
  const photoService = createPhotoService(client, {
    newId,
    readPhoto: options.readPhoto,
    storageBaseUrl: options.storageBaseUrl,
    uploader: photoUploader,
    retainPhoto: retainPhoto ? (uri) => retainPhoto(uri) : undefined,
  });
  const online = createSupabaseApi({
    client,
    householdId: household.id,
    newId,
    readPhoto: options.readPhoto,
    photoConsent: options.photoConsent,
    photoService,
  });

  const baseAuth = baseClient.auth;
  let appStateSubscription: { remove(): void } | null = null;
  let stopAuthWatch: (() => void) | null = null;
  let runtime: OfflineRuntime | null = null;
  let autoRefreshActive = false;

  const safeAuthCall = (name: 'startAutoRefresh' | 'stopAutoRefresh') => {
    try {
      const method = baseAuth?.[name];
      if (typeof method !== 'function') return false;
      const result = method.call(baseAuth);
      if (result && typeof result.catch === 'function') result.catch(() => undefined);
      return true;
    } catch {
      // Older auth clients or mock clients may not support auto refresh controls.
      return false;
    }
  };
  const startAutoRefresh = () => {
    if (safeAuthCall('startAutoRefresh')) autoRefreshActive = true;
  };
  const stopAutoRefresh = () => {
    if (!autoRefreshActive) return;
    autoRefreshActive = false;
    safeAuthCall('stopAutoRefresh');
  };

  const appState = options.appState ?? options.offline?.appState;
  if (appState) {
    startAutoRefresh();
    try {
      appStateSubscription = appState.addEventListener('change', (state) => {
        if (state === 'active') {
          startAutoRefresh();
          void auth.current().catch(() => undefined);
        } else {
          stopAutoRefresh();
        }
      });
    } catch {
      appStateSubscription = null;
    }
  }

  if (options.offline) {
    const rpc = createRpc(client);
    const versions = async (householdId: string) => {
      const result = await client
        .from('shopping_list_items')
        .select('id, version')
        .eq('household_id', householdId);
      if (result?.error) {
        return {
          data: null,
          error: {
            message: String(result.error.message ?? 'Shopping list revisions unavailable.'),
            code: result.error.code,
            status: result.error.status,
          },
        };
      }
      try {
        mapListVersions(result?.data);
      } catch (error) {
        return {
          data: null,
          error: {
            message: error instanceof Error ? error.message : 'Shopping list revisions unavailable.',
            status: 0,
          },
        };
      }
      return { data: result?.data ?? [] };
    };
    const remote = {
      saveCook: cookRemote({
        household: household.id,
        rpc,
        photoKey: async (uri, mutationId) => await photoService.uploadUri(household.id, uri, mutationId),
      }),
      ...listRemote({ household: household.id, rpc, versions, snapshot: true }),
    };
    runtime = await createOfflineRuntime({
      actor: user.actorId,
      household: household.id,
      api: online,
      remote,
      store: persistentStore as JournalStore,
      photos: offlinePhotos,
      online: options.offline.online ?? (() => true),
      newId: options.offline.newId ?? newId,
      sessionActor: options.offline.sessionActor ?? (() => currentActor),
      appState: options.offline.appState ?? options.appState,
      subscribeReconnect: options.offline.subscribeReconnect,
    });
  }

  stopAuthWatch = auth.onChange((next) => {
    const nextActor = next?.actorId ?? null;
    if (nextActor !== null && nextActor !== currentActor) {
      runtime?.dispose();
      runtime = null;
      online.dispose();
    }
    currentActor = nextActor;
  });

  const clearLocalData = async () => {
    if (runtime) await runtime.signOut();
  };

  const stopLifecycle = () => {
    stopAuthWatch?.();
    stopAuthWatch = null;
    appStateSubscription?.remove();
    appStateSubscription = null;
    stopAutoRefresh();
  };

  return {
    user,
    household,
    auth,
    households,
    api: runtime ? runtime.api : online,
    online,
    dishes: (query = '') => (runtime ? runtime.data.dishes(query) : online.dishes(query)),
    versions: (dishId) => (runtime ? runtime.data.versions(dishId) : online.versions(dishId)),
    restoreVersion: (dishId, versionId) => online.restoreVersion(dishId, versionId),
    removePerson: (id) => online.removePerson(id),
    addListItem: (input) => online.addListItem(input),
    async addGroceryItem(input) {
      const mutationId = input.mutationId ?? newId();
      if (runtime) {
        const item = await runtime.api.addItem({
          mutationId,
          input: {
            name: input.name,
            quantity: input.quantity ?? null,
            unit: input.unit,
            estimated: input.estimated === true,
            probablyHave: input.probablyHave === true,
            ...(input.aisle ? { aisle: input.aisle } : {}),
            ...(input.matchNames ? { matchNames: input.matchNames } : {}),
          },
          optimistic: input.optimistic,
          ...(input.targetId ? { targetId: input.targetId } : {}),
        });
        return { item, mutationId };
      }
      const item = await online.addGroceryItem({
        name: input.name,
        quantity: input.quantity,
        unit: input.unit,
        estimated: input.estimated,
        probablyHave: input.probablyHave,
        aisle: input.aisle,
        matchNames: input.matchNames,
        mutationId,
      });
      return { item, mutationId };
    },
    async undoGroceryItemAdd(input) {
      if (runtime) {
        await runtime.api.undoItemAdd({
          itemId: input.itemId,
          addMutationId: input.addMutationId,
          restoreTicked: input.restoreTicked === true,
          ...(input.optimistic !== undefined ? { optimistic: input.optimistic } : {}),
        });
        return;
      }
      await online.undoGroceryItemAdd(input);
    },
    async setGroceryItemAmount(input) {
      if (runtime) {
        await runtime.api.setItemAmount({
          itemId: input.itemId,
          quantity: input.quantity ?? null,
          unit: input.unit,
          estimated: input.estimated === true,
          optimistic: input.optimistic,
        });
        return;
      }
      return await online.setGroceryItemAmount(input);
    },
    plan: () => online.plan(),
    linkHouseholdSubscription: () => online.linkHouseholdSubscription(),
    exportAccount: () => online.exportAccount(),
    async deleteAccount() {
      const result = await online.deleteAccount();
      if (result.status === 'deleted' && runtime) {
        await runtime.accountDeleted();
        runtime = null;
        online.dispose();
      }
      if (result.status === 'deleted') {
        try {
          clearGroceryPersonalisationActor(user.actorId);
        } catch {
          // Personalisation cleanup is best effort; journal clearing already disposed scopes.
        }
      }
      return result;
    },
    uploadPhoto: (uri) => online.uploadPhoto(uri),
    subscribeList: (listener) => online.subscribeList(listener),
    pending: async () => (runtime ? await runtime.pending() : []),
    resolveTick: async (id, resolution) => {
      if (runtime) await runtime.resolveTick(id, resolution);
    },
    flush: async () => {
      if (runtime) await runtime.flush();
    },
    dispose: () => {
      stopLifecycle();
      runtime?.dispose();
      runtime = null;
      online.dispose();
    },
    clearLocalData,
    signOut: async (options?: { local?: boolean }) => {
      let firstError: unknown;
      try {
        await clearLocalData();
      } catch (error) {
        firstError = error;
      }
      try {
        clearGroceryPersonalisationActor(user.actorId);
      } catch {
        // Personalisation cleanup is best effort.
      }
      try {
        await auth.signOut(options);
      } catch (error) {
        if (firstError === undefined) firstError = error;
      }
      stopLifecycle();
      runtime?.dispose();
      runtime = null;
      online.dispose();
      currentActor = null;
      if (firstError !== undefined) throw firstError;
    },
    get runtime() {
      return runtime;
    },
  };
}
