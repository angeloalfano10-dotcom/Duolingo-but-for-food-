// One entry point the app calls after sign-in: authenticates, resolves/creates the active
// household, builds the real Supabase Api, and optionally wraps it with C9's offline journal.

import type { Api, Id, Version } from '../../../packages/shared/src/types.ts';
import { createAuthService, type AuthService, type SessionUser } from './auth.ts';
import { cookRemote } from './cook-remote.ts';
import { DataError } from './errors.ts';
import {
  createHouseholdService,
  type Household,
  type HouseholdService,
} from './households.ts';
import { listRemote } from './list-remote.ts';
import { mapListVersions, type HouseholdPlan } from './mapping.ts';
import type { JournalStore, SQLite } from './offline.ts';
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
  type SupabaseApi,
} from './supabase-api.ts';
import {
  asDataClient,
  createRpc,
  type DataClient,
} from './supabase-client.ts';

export interface DataServiceContext {
  actor: string;
  household: Household;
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
  signOut(): Promise<void>;
  runtime: OfflineRuntime | null;
}

export async function createDataService(options: DataServiceOptions): Promise<DataService> {
  const client = asDataClient(options.client);
  const auth = createAuthService(client);
  const user = await auth.require();
  const households = createHouseholdService(client, user.actorId);
  const newId = options.newId ?? (() => {
    const crypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
    if (crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    throw new DataError('invalid_input', 'A newId generator is required on this runtime.');
  });

  let household: Household;
  if (typeof options.householdId === 'string' && options.householdId.trim() !== '') {
    const found = (await households.list()).find((entry) => entry.id === options.householdId);
    if (!found) {
      throw new DataError('no_household', 'That household is not available for this account.');
    }
    household = found;
  } else {
    household = await households.ensure(options.householdName ?? 'Home');
  }

  const context: DataServiceContext = { actor: user.actorId, household };
  const photoUploader = typeof options.photoUploader === 'function'
    ? await options.photoUploader(context)
    : options.photoUploader;
  const photoService = createPhotoService(client, {
    newId,
    readPhoto: options.readPhoto,
    storageBaseUrl: options.storageBaseUrl,
    uploader: photoUploader,
  });
  const online = createSupabaseApi({
    client,
    householdId: household.id,
    newId,
    readPhoto: options.readPhoto,
    photoConsent: options.photoConsent,
    photoService,
  });

  let runtime: OfflineRuntime | null = null;
  if (options.offline) {
    if (!options.offline.store && !options.offline.db) {
      throw new DataError('invalid_input', 'Pass a SQLite database or journal store for offline mode.');
    }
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
      ...listRemote({ household: household.id, rpc, versions }),
    };
    const photos = typeof options.offline.photos === 'function'
      ? await options.offline.photos(context)
      : options.offline.photos;
    runtime = await createOfflineRuntime({
      actor: user.actorId,
      household: household.id,
      api: online,
      remote,
      store: options.offline.store,
      db: options.offline.db,
      photos,
      online: options.offline.online ?? (() => true),
      newId: options.offline.newId ?? newId,
      sessionActor: options.offline.sessionActor,
      appState: options.offline.appState,
      subscribeReconnect: options.offline.subscribeReconnect,
    });
  }

  const clearLocalData = async () => {
    if (runtime) await runtime.signOut();
  };

  return {
    user,
    household,
    auth,
    households,
    api: runtime ? runtime.api : online,
    online,
    dishes: (query) => online.dishes(query),
    versions: (dishId) => online.versions(dishId),
    restoreVersion: (dishId, versionId) => online.restoreVersion(dishId, versionId),
    removePerson: (id) => online.removePerson(id),
    addListItem: (input) => online.addListItem(input),
    plan: () => online.plan(),
    linkHouseholdSubscription: () => online.linkHouseholdSubscription(),
    exportAccount: () => online.exportAccount(),
    async deleteAccount() {
      const result = await online.deleteAccount();
      if (result.status === 'deleted' && runtime) await runtime.accountDeleted();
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
      runtime?.dispose();
      runtime = null;
    },
    clearLocalData,
    signOut: async () => {
      await clearLocalData();
      await auth.signOut();
    },
    runtime,
  };
}
