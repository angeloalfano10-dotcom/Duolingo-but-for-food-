
// One entry point the app calls after sign-in: authenticates, resolves/creates the active
// household, builds the real Supabase Api, and optionally wraps it with C9's offline journal.
// Offline cold start needs no network: the household list/selection is cached in the journal
// store, and Cookbook/people/Tonight/dish/list/cook reads use their last-loaded cache.

import type { Api, Cook, Id, ListItem, Version } from '../../../packages/shared/src/types.ts';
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
  clearAccountLocalData,
  readHouseholdCache,
  sqliteJournalStore,
  writeHouseholdCache,
  type HouseholdCache,
  type PendingMutation,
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
  type CookHistoryPageOptions,
  type DishSummary,
  type GroceryAddInput,
  type GroceryEditInput,
  type GroceryUndoInput,
  type RemoteDishlist,
  type SaveRecipeVersionInput,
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
  /** Explicit household; omitted -> cached selection, first membership or a new "Home". */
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
  /** Pass a C9 journal store/db to enable queued cook saves, manual list additions and ticks offline. */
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
  api: Api & Pick<SupabaseApi, 'addListItem'>;
  /** Direct online Supabase implementation including extended screen operations. */
  online: SupabaseApi;
  dishes(query?: string): Promise<DishSummary[]>;
  versions(dishId: Id): Promise<Version[]>;
  restoreVersion(dishId: Id, versionId: Id): Promise<Version>;
  removePerson(id: Id): Promise<void>;
  /** Queues durable manual C8 additions; returns a provisional mutation id until synced. */
  addListItem(input: AddListItemInput): Promise<Id>;
  discardBlockedListAdd(id: string): Promise<void>;
  /** Smart grocery list operations: optimistic/offline queued when C9 runtime is configured. */
  addGroceryItem(input: GroceryServiceAddInput): Promise<{ item: ListItem; mutationId: string }>;
  undoGroceryItemAdd(input: GroceryServiceUndoInput): Promise<void>;
  setGroceryItemAmount(input: GroceryServiceEditInput): Promise<ListItem | void>;
  addDishToList(dishId: Id, scale?: number): Promise<void>;
  saveRecipeVersion(input: SaveRecipeVersionInput): Promise<Version>;
  deleteRecipe(dishId: Id): Promise<void>;
  clearCheckedShopping(): Promise<number>;
  cookHistoryPage(options?: CookHistoryPageOptions): Promise<Cook[]>;
  provisionStarterRecipes(): Promise<number>;
  listDishlists(): Promise<RemoteDishlist[]>;
  createDishlist(name: string): Promise<RemoteDishlist>;
  deleteDishlist(id: Id): Promise<void>;
  setDishlistDish(dishlistId: Id, dishId: Id, included: boolean): Promise<void>;
  plan(): Promise<HouseholdPlan>;
  linkHouseholdSubscription(): Promise<void>;
  exportAccount(): Promise<Record<string, unknown>>;
  deleteAccount(): Promise<{ status: 'deleted' | 'processing' }>;
  uploadPhoto(uri: string): Promise<Id>;
  subscribeList(listener: () => void): () => void;
  pending(): Promise<PendingMutation[]>;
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
  let sessionEnded = false;
  let endRuntime: (() => void) | undefined;
  const assertCurrent = () => {
    if (sessionEnded || currentActor !== user.actorId
      || (options.offline?.sessionActor && options.offline.sessionActor() !== user.actorId)) {
      throw new DataError('unauthenticated', 'This account session has ended. Sign in again.', { status: 401 });
    }
  };
  const endSession = () => {
    sessionEnded = true;
    currentActor = null;
    endRuntime?.();
  };
  // Subscribe before household bootstrap or photo factories await: an account switch during
  // startup must never build a usable service under the wrong Supabase session.
  let stopAuthWatch: (() => void) | null = auth.onChange((next) => {
    if (next?.actorId !== user.actorId) endSession();
  });
  try {

    // Every data request retries once after refreshing the session when the server answers 401.
    const client = withSessionRefresh(baseClient, async () => {
      try {
        assertCurrent();
        const refreshed = await auth.refresh();
        if (refreshed?.actorId !== user.actorId) {
          endSession();
          return false;
        }
        assertCurrent();
        return true;
      } catch {
        return false;
      }
    }, assertCurrent);

    let cacheReady = false;
    let deletePending = false;
    const persistentStore = offlineStore;
    const cachedHouseholds = persistentStore
      ? await readHouseholdCache(persistentStore, user.actorId)
      : null;
    const cachedSelection = cachedHouseholds?.selectedHouseholdId;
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
      // Known-offline cold start must not wait on PostgREST's eventual timeout.
      if (isOfflineNow) {
        if (!cachedHouseholds) {
          throw new DataError('unavailable', 'Open Butterthumb online once to set up this household on this device.');
        }
        householdList = cachedHouseholds.households;
      } else {
        householdList = await households.list();
      }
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
      household = householdList.find((entry) => entry.id === cachedSelection)
        ?? householdList.find((entry) => entry.role === 'owner') ?? householdList[0]!;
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

    assertCurrent();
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
      currentActor: () => sessionEnded || (options.offline?.sessionActor && options.offline.sessionActor() !== user.actorId)
        ? null : currentActor,
    };
    const photosOption = options.offline?.photos;
    const pendingUploader = typeof options.photoUploader === 'function'
      ? options.photoUploader(context)
      : options.photoUploader;
    const pendingPhotos = typeof photosOption === 'function'
      ? photosOption(context)
      : photosOption;
    const [photoUploader, offlinePhotos] = await Promise.all([pendingUploader, pendingPhotos]);
    assertCurrent();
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
    let runtime: OfflineRuntime | null = null;
    let autoRefreshActive = false;
    const localListListeners = new Set<() => void>();
    const notifyLocalList = () => {
      for (const listener of [...localListListeners]) {
        try { listener(); } catch { /* UI refresh is best effort. */ }
      }
    };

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

    const stopLifecycle = () => {
      stopAuthWatch?.();
      stopAuthWatch = null;
      appStateSubscription?.remove();
      appStateSubscription = null;
      stopAutoRefresh();
    };
    endRuntime = () => {
      stopLifecycle();
      runtime?.dispose();
      runtime = null;
      online.dispose();
      localListListeners.clear();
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
        onListChange: notifyLocalList,
        online: options.offline.online ?? (() => true),
        newId: options.offline.newId ?? newId,
        sessionActor: () => sessionEnded ? null : (options.offline?.sessionActor ? options.offline.sessionActor() : currentActor),
        appState: options.offline.appState ?? options.appState,
        subscribeReconnect: options.offline.subscribeReconnect,
      });
    }

    assertCurrent();

    // Guard cached and queued paths too, not just network calls. Returning cached state from a
    // disposed service can leak the previous household; the same service is never reactivated.
    function guarded<T>(operation: () => Promise<T>): Promise<T> {
      return (async () => {
        assertCurrent();
        const result = await operation();
        assertCurrent();
        return result;
      })();
    }
    function guardedObject<T extends object>(target: T, syncMethods: readonly string[] = []): T {
      const entries = Object.entries(target).map(([key, value]) => [
        key,
        typeof value !== 'function' ? value
          : key === 'dispose' ? value
          : syncMethods.includes(key) ? (...args: unknown[]) => {
            assertCurrent();
            return value.apply(target, args);
          }
          : (...args: unknown[]) => guarded(() => value.apply(target, args)),
      ]);
      return Object.fromEntries(entries) as T;
    }
    const clearLocalData = async () => {
      if (runtime) {
        await runtime.signOut();
      } else if (persistentStore) {
        // Auth can disappear before the account-deletion UI finishes. Retain the original
        // actor/store references so its local data can always be cleared without touching others.
        await clearAccountLocalData({ actor: user.actorId, store: persistentStore, photos: offlinePhotos });
      }
    };
    const finishDeletion = async () => {
      deletePending = false;
      try {
        await clearLocalData();
      } finally {
        try {
          clearGroceryPersonalisationActor(user.actorId);
        } catch {
          // Personalisation cleanup is best effort; journal clearing already disposed scopes.
        }
        endSession();
      }
    };

    return {
      user,
      household,
      auth,
      households: guardedObject(households),
      api: guardedObject(runtime ? runtime.api : online, ['subscribeList']),
      online: guardedObject(online, ['subscribeList']),
      dishes: (query = '') => guarded(() => runtime ? runtime.data.dishes(query) : online.dishes(query)),
      versions: (dishId) => guarded(() => runtime ? runtime.data.versions(dishId) : online.versions(dishId)),
      restoreVersion: (dishId, versionId) => guarded(async () => {
        const version = await online.restoreVersion(dishId, versionId);
        await runtime?.data.invalidateRecipe(dishId);
        return version;
      }),
      removePerson: (id) => guarded(async () => {
        await online.removePerson(id);
        await runtime?.data.invalidatePerson(id);
      }),
      addListItem: (input) => guarded(() => runtime ? runtime.data.addListItem(input) : online.addListItem(input)),
      discardBlockedListAdd: (id) => guarded(async () => {
        if (runtime) await runtime.data.discardBlockedListAdd(id);
      }),
      addGroceryItem: (input) => guarded(async () => {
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
          notifyLocalList();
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
        notifyLocalList();
        return { item, mutationId };
      }),
      undoGroceryItemAdd: (input) => guarded(async () => {
        if (runtime) {
          await runtime.api.undoItemAdd({
            itemId: input.itemId,
            addMutationId: input.addMutationId,
            restoreTicked: input.restoreTicked === true,
            ...(input.optimistic !== undefined ? { optimistic: input.optimistic } : {}),
          });
          notifyLocalList();
          return;
        }
        await online.undoGroceryItemAdd(input);
        notifyLocalList();
      }),
      setGroceryItemAmount: (input) => guarded(async () => {
        if (runtime) {
          await runtime.api.setItemAmount({
            itemId: input.itemId,
            quantity: input.quantity ?? null,
            unit: input.unit,
            estimated: input.estimated === true,
            optimistic: input.optimistic,
          });
          notifyLocalList();
          return;
        }
        const updated = await online.setGroceryItemAmount(input);
        notifyLocalList();
        return updated;
      }),
      addDishToList: (dishId, scale = 1) => guarded(async () => {
        await online.addDishToList(dishId, scale);
      }),
      saveRecipeVersion: (input) => guarded(async () => {
        const version = await online.saveRecipeVersion(input);
        await runtime?.data.invalidateRecipe(input.dishId);
        return version;
      }),
      deleteRecipe: (dishId) => guarded(async () => {
        await online.deleteRecipe(dishId);
        await runtime?.data.invalidateRecipe(dishId);
      }),
      clearCheckedShopping: () => guarded(async () => {
        const count = await online.clearCheckedShopping();
        notifyLocalList();
        return count;
      }),
      cookHistoryPage: (options) => guarded(() => online.cookHistoryPage(options)),
      provisionStarterRecipes: () => guarded(() => online.provisionStarterRecipes()),
      listDishlists: () => guarded(() => online.listDishlists()),
      createDishlist: (name) => guarded(() => online.createDishlist(name)),
      deleteDishlist: (id) => guarded(() => online.deleteDishlist(id)),
      setDishlistDish: (dishlistId, dishId, included) => guarded(() => online.setDishlistDish(dishlistId, dishId, included)),
      plan: () => guarded(() => online.plan()),
      linkHouseholdSubscription: () => guarded(() => online.linkHouseholdSubscription()),
      exportAccount: () => guarded(() => online.exportAccount()),
      async deleteAccount() {
        assertCurrent();
        let result: { status: 'deleted' | 'processing' };
        try {
          result = await online.deleteAccount();
        } catch (error) {
          // Account deletion removes Auth last. A retry after the 202 processing response can
          // therefore return 401 because the account is already gone: that is completion.
          if (deletePending && error instanceof DataError && error.code === 'unauthenticated') {
            await finishDeletion();
            return { status: 'deleted' };
          }
          throw error;
        }
        if (result.status === 'processing') {
          deletePending = true;
        } else {
          await finishDeletion();
        }
        return result;
      },
      uploadPhoto: (uri) => guarded(() => online.uploadPhoto(uri)),
      subscribeList: (listener) => {
        assertCurrent();
        localListListeners.add(listener);
        const unsubscribe = online.subscribeList(listener);
        return () => {
          localListListeners.delete(listener);
          unsubscribe();
        };
      },
      pending: async () => (runtime ? await runtime.pending() : []),
      resolveTick: async (id, resolution) => {
        if (runtime) await runtime.resolveTick(id, resolution);
      },
      flush: async () => {
        if (runtime) await runtime.flush();
      },
      dispose: endSession,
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
          // Do not sign out a newer account from an old screen's service.
          if ((await auth.current())?.actorId === user.actorId) {
            try {
              await auth.signOut(options);
            } catch (error) {
              const offlineFailure = !options?.local && error instanceof DataError
                && (error.code === 'unavailable' || error.code === 'offline');
              if (!offlineFailure) throw error;
              await auth.signOut({ local: true });
            }
          }
        } catch (error) {
          if (firstError === undefined) firstError = error;
        }
        endSession();
        if (firstError !== undefined) throw firstError;
      },
      get runtime() {
        return runtime;
      },
    };
  } catch (error) {
    endSession();
    stopAuthWatch?.();
    stopAuthWatch = null;
    throw error;
  }
}
