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
import {
  offlineData,
  type JournalStore,
} from './offline.ts';
import {
  createPhotoService,
  type PhotoReader,
} from './photos.ts';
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

export interface DataServiceOptions {
  client: DataClient | unknown;
  /** Existing selected household; omitted -> first membership or a new "Home" household. */
  householdId?: Id;
  householdName?: string;
  newId?: () => Id;
  readPhoto?: PhotoReader;
  photoConsent?: boolean | (() => boolean);
  storageBaseUrl?: string;
  /** Pass a C9 journal store to enable queued cook saves and shopping-list ticks offline. */
  offline?: {
    store: JournalStore;
    online?: () => boolean;
    newId?: () => Id;
  };
}

export interface DataService {
  user: SessionUser;
  household: Household;
  auth: AuthService;
  households: HouseholdService;
  /** Shared Api. Offline-wrapped when `offline.store` was supplied. */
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
  flush(): Promise<void>;
  startOffline(subscribe: (wake: () => void) => () => void): (() => void) | null;
  clearLocalData(): Promise<void>;
  signOut(): Promise<void>;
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

  const photoService = createPhotoService(client, {
    newId,
    readPhoto: options.readPhoto,
    storageBaseUrl: options.storageBaseUrl,
  });
  const online = createSupabaseApi({
    client,
    householdId: household.id,
    newId,
    readPhoto: options.readPhoto,
    photoConsent: options.photoConsent,
    photoService,
  });

  let offline: ReturnType<typeof offlineData> | null = null;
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
      ...listRemote({ household: household.id, rpc, versions }),
    };
    offline = offlineData({
      actor: user.actorId,
      household: household.id,
      store: options.offline.store,
      api: online,
      online: options.offline.online ?? (() => true),
      newId: options.offline.newId ?? newId,
      remote,
    });
  }

  const clearLocalData = async () => {
    if (offline) await offline.clearAll();
  };

  return {
    user,
    household,
    auth,
    households,
    api: offline ? offline.api : online,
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
      if (result.status === 'deleted') await clearLocalData();
      return result;
    },
    uploadPhoto: (uri) => online.uploadPhoto(uri),
    subscribeList: (listener) => online.subscribeList(listener),
    pending: async () => (offline ? await offline.pending() : []),
    flush: async () => {
      if (offline) await offline.flush();
    },
    startOffline: (subscribe) => (offline ? offline.start(subscribe) : null),
    clearLocalData,
    async signOut() {
      await clearLocalData();
      await auth.signOut();
    },
  };
}
