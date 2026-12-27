
// Real Supabase implementation of the shared Api plus the extra operations screens need
// (version history/restore, calendar cooks, household plan, account export/deletion, realtime
// list). All responses are mapped/validated; all failures become DataError so screens can
// distinguish auth, permissions, conflicts, AI limits and offline errors.

import type {
  Api,
  Change,
  Cook,
  Dish,
  DishWithVersion,
  Id,
  ImportDishInput,
  Ingredient,
  ListItem,
  LookAnswer,
  LookInput,
  Person,
  Proposal,
  SaveCookInput,
  SavePersonInput,
  Step,
  TonightInput,
  TonightPick,
  Version,
} from '../../../packages/shared/src/types.ts';
import { cookRemote } from './cook-remote.ts';
import { defaultNewId } from './ids.ts';
import { encodeLookImage } from './look-wire.ts';
import { listRemote } from './list-remote.ts';
import { normalizeListItemInput, parseListItemAmount, type AddListItemInput } from './list-input.ts';
export { parseListItemAmount, type AddListItemInput } from './list-input.ts';
import { DataError, fromRemoteError, invalidResponse } from './errors.ts';
import { SHOPPING_UNITS } from './grocery/types.ts';
import type { Aisle, ShoppingUnit } from './grocery/types.ts';
import { BoundedCache, SingleFlight } from './request-cache.ts';
import {
  type HouseholdPlan,
  mapCook,
  mapDish,
  mapDishWithVersion,
  mapHouseholdPlan,
  mapListItem,
  mapLookAnswer,
  mapPerson,
  mapProposal,
  mapTonightPick,
  mapVersion,
  mapVersionRow,
  mapChange,
  invalidInput,
} from './mapping.ts';
import {
  createPhotoService,
  type LocalPhoto,
  type PhotoReader,
  type PhotoService,
} from './photos.ts';
import {
  asDataClient,
  createRpc,
  invokeFunction,
  rpcOrThrow,
  type DataClient,
} from './supabase-client.ts';
import { SyncFailure } from './offline.ts';

export interface DishSummary {
  dish: Dish;
  minutes: number;
}

export interface GroceryAddInput {
  name: string;
  quantity: number | null;
  unit: ShoppingUnit | string;
  estimated?: boolean;
  probablyHave?: boolean;
  aisle?: Aisle | string;
  /** Canonical aliases/regional names used for atomic duplicate merging on the server. */
  matchNames?: string[];
  mutationId?: string;
}

export interface GroceryUndoInput {
  itemId: Id;
  addMutationId: Id;
  restoreTicked?: boolean;
}

export interface GroceryEditInput {
  itemId: Id;
  quantity: number | null;
  unit: ShoppingUnit | string;
  estimated?: boolean;
  mutationId?: Id;
}

export interface SaveRecipeVersionInput {
  dishId: Id;
  baseVersionId: Id;
  name: string;
  servings: number;
  minutes: number;
  ingredients: Ingredient[];
  steps: Step[];
  reason?: string;
}

export interface CookHistoryPageOptions {
  beforeAt?: string;
  beforeId?: Id;
  pageSize?: number;
}

export interface RemoteDishlist {
  id: Id;
  name: string;
  dishIds: Id[];
  createdAt?: string;
}

export interface SupabaseApiOptions {
  client: DataClient | unknown;
  householdId: Id;
  newId?: () => Id;
  readPhoto?: PhotoReader;
  photoConsent?: boolean | (() => boolean);
  photoService?: PhotoService;
  storageBaseUrl?: string;
  /** Short read-through cache for cookbook, people, versions and calendar reads. */
  cacheTtlMs?: number;
  now?: () => number;
}

export interface SupabaseApi extends Api {
  dishes(query?: string): Promise<DishSummary[]>;
  versions(dishId: Id): Promise<Version[]>;
  restoreVersion(dishId: Id, versionId: Id): Promise<Version>;
  removePerson(id: Id): Promise<void>;
  addListItem(input: AddListItemInput): Promise<Id>;
  /** Smart grocery addition with explicit quantity/unit, aisle and alias matching. */
  addGroceryItem(input: GroceryAddInput): Promise<ListItem>;
  undoGroceryItemAdd(input: GroceryUndoInput): Promise<void>;
  setGroceryItemAmount(input: GroceryEditInput): Promise<ListItem>;
  saveRecipeVersion(input: SaveRecipeVersionInput): Promise<Version>;
  deleteRecipe(dishId: Id): Promise<void>;
  addDishToList(dishId: Id, scale?: number): Promise<void>;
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
  uploadPhoto(uri: string): Promise<string>;
  subscribeList(listener: () => void): () => void;
  /** Clears read/URL caches and closes the shared realtime channel on sign-out or disposal. */
  dispose(): void;
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw invalidResponse(label, new Error('expected a string'));
  }
  return value;
}

function requireArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw invalidResponse(label, new Error('expected an array'));
  return value;
}

function rowRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw invalidResponse(label, new Error('expected an object'));
  }
  return value as Record<string, unknown>;
}

function mapRemoteDishlist(input: unknown): RemoteDishlist {
  const what = 'Dishlist';
  const raw = rowRecord(input, what);
  const id = requireString(raw.id, what);
  const name = requireString(raw.name, what);
  const dishIds = requireArray(raw.dishIds ?? [], what).map((value) => {
    if (typeof value !== 'string' || value.trim() === '') {
      throw invalidResponse(what, new Error('dishIds must be strings'));
    }
    return value;
  });
  const listed: RemoteDishlist = { id, name, dishIds };
  if (typeof raw.createdAt === 'string' && !Number.isNaN(Date.parse(raw.createdAt))) {
    listed.createdAt = raw.createdAt;
  }
  return listed;
}

const requestIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function optionalMutationId(value: unknown): Id | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !requestIdPattern.test(value.trim())) {
    throw invalidInput('The request id must be a UUID.');
  }
  return value.trim().toLowerCase();
}

function mapSyncFailure(error: unknown): never {
  if (error instanceof DataError) throw error;
  if (error instanceof SyncFailure) {
    if (error.kind === 'conflict') throw new DataError('conflict', error.message, { status: 409 });
    if (error.kind === 'retry') {
      if (error.status === 401) throw new DataError('unauthenticated', error.message, { status: 401 });
      throw new DataError('unavailable', error.message, { status: error.status ?? 0 });
    }
    throw new DataError('invalid_input', error.message, { status: 422 });
  }
  throw fromRemoteError(error);
}

export function createSupabaseApi(options: SupabaseApiOptions): SupabaseApi {
  const client = asDataClient(options.client);
  const householdId = typeof options.householdId === 'string' && options.householdId.trim() !== ''
    ? options.householdId
    : (() => { throw new DataError('no_household', 'Choose a household first.'); })();
  const newId = options.newId ?? defaultNewId;
  const rpc = createRpc(client);
  const photoService = options.photoService ?? createPhotoService(client, {
    newId,
    readPhoto: options.readPhoto,
    storageBaseUrl: options.storageBaseUrl,
    now: options.now,
  });
  const queryCache = new BoundedCache<unknown>(options.cacheTtlMs ?? 15_000, 100, options.now ?? Date.now);
  const requests = new SingleFlight();
  let queryEpoch = 0;
  let transportEpoch = 0;

  function cachedQuery<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = queryCache.get(key) as T | undefined;
    if (hit !== undefined) return Promise.resolve(hit);
    const epoch = queryEpoch;
    return requests.run(`query:${epoch}:${key}`, async () => {
      const again = queryCache.get(key) as T | undefined;
      if (again !== undefined) return again;
      const value = await load();
      // A mutation that invalidated while this read was in flight must not leave stale data
      // cached; callers after the invalidation use a fresh single-flight key.
      if (epoch === queryEpoch) queryCache.set(key, value);
      return value;
    });
  }

  function invalidateQueries(...prefixes: string[]): void {
    queryEpoch += 1;
    transportEpoch += 1;
    for (const prefix of prefixes) queryCache.deletePrefix(prefix);
  }

  const listListeners = new Set<() => void>();
  function notifyList(): void {
    transportEpoch += 1;
    for (const listener of [...listListeners]) {
      try {
        listener();
      } catch {
        // A screen listener must not break a successful backend mutation.
      }
    }
  }

  let listChannel: { on?: unknown; subscribe?: unknown; unsubscribe?: unknown } | null = null;
  let realtimeTimer: ReturnType<typeof setTimeout> | undefined;
  let realtimePending = false;
  let channelGeneration = 0;

  function clearRealtimeTimer(): void {
    if (realtimeTimer !== undefined) {
      clearTimeout(realtimeTimer);
      realtimeTimer = undefined;
    }
    realtimePending = false;
  }

  function notifyRealtime(): void {
    if (listListeners.size === 0) return;
    if (realtimeTimer === undefined) {
      realtimeTimer = setTimeout(() => {
        realtimeTimer = undefined;
        if (realtimePending) {
          realtimePending = false;
          notifyList();
        }
      }, 50);
      const timer = realtimeTimer as unknown as { unref?: () => void };
      timer.unref?.();
      // Notify after arming the trailing timer so a late event during a listener callback
      // is coalesced instead of scheduling an overlapping timer.
      notifyList();
    } else {
      realtimePending = true;
    }
  }

  function ensureListChannel(): void {
    if (listChannel) return;
    try {
      if (typeof client.channel === 'function') {
        const generation = ++channelGeneration;
        listChannel = client
          .channel(`shopping-list:${householdId}`)
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'shopping_list_items',
              filter: `household_id=eq.${householdId}`,
            },
            () => {
              if (listChannel !== null && generation === channelGeneration) notifyRealtime();
            },
          )
          .subscribe();
      }
    } catch {
      listChannel = null;
    }
  }

  function closeListChannel(): void {
    clearRealtimeTimer();
    channelGeneration += 1;
    const channel = listChannel;
    listChannel = null;
    if (!channel) return;
    try {
      if (typeof client.removeChannel === 'function') void client.removeChannel(channel);
      else if (typeof channel.unsubscribe === 'function') void channel.unsubscribe();
    } catch {
      // Already closed.
    }
  }

  function hasConsent(): boolean {
    const value = options.photoConsent;
    return typeof value === 'function' ? value() === true : value === true;
  }

  async function readJpeg(uri: string): Promise<LocalPhoto> {
    if (!options.readPhoto) {
      throw new DataError('photo_required', 'No photo reader is configured on this device.');
    }
    const image = await options.readPhoto(uri);
    if (!image || typeof image.base64 !== 'string' || image.base64.length === 0) {
      throw new DataError('photo_required', 'Choose a photo first.');
    }
    if (!/^image\/(jpeg|jpg)$/i.test(image.mediaType ?? '')) {
      throw new DataError('photo_required', 'Convert the photo to JPEG before sending it.');
    }
    return { base64: image.base64, mediaType: 'image/jpeg' };
  }

  async function loadDishSummaries(query: string): Promise<DishSummary[]> {
    return await cachedQuery(`dishes:${query}`, async () => {
      const pageSize = 200;
      const found = new Map<string, { dish: Dish; minutes: number; key?: string }>();
      let cursor: { after_name: string; after_id: string } | undefined;
      for (;;) {
        const response = await rpcOrThrow<unknown>(client, 'search_recipe_summaries', {
          household: householdId, query, page_size: pageSize, ...cursor,
        });
        const rows = requireArray(response, 'dish search');
        for (const row of rows) {
          const item = rowRecord(row, 'dish summary');
          const dish = mapDish(item.dish);
          if (typeof item.minutes !== 'number' || typeof item.cursorName !== 'string') {
            throw invalidResponse('dish summary', new Error('invalid recipe time or cursor'));
          }
          found.set(dish.id, { dish, minutes: item.minutes, key: typeof item.photoKey === 'string' ? item.photoKey : undefined });
          cursor = { after_name: item.cursorName, after_id: dish.id };
        }
        if (rows.length < pageSize) break;
      }

      const summaries = [...found.values()];
      const urls = summaries.some(({ key }) => key)
        ? await photoService.resolveMany(summaries.map(({ key }) => key))
        : new Map<string, string>();
      return summaries.map(({ dish, minutes, key }) => {
        const photoUrl = key ? urls.get(key) : undefined;
        return { dish: photoUrl ? { ...dish, photoUrl } : dish, minutes };
      });
    });
  }

  async function listVersions(dishId: string): Promise<Version[]> {
    if (typeof dishId !== 'string' || dishId.trim() === '') throw invalidInput('Choose a dish first.');
    return await cachedQuery(`versions:${dishId}`, async () => {
      const result = await client
        .from('recipe_versions')
        .select('id, dish_id, number, servings, minutes, ingredients, steps, reason, created_at')
        .eq('dish_id', dishId)
        .order('number', { ascending: true });
      if (result?.error) throw fromRemoteError(result.error, 'Could not load recipe versions.');
      if (!Array.isArray(result?.data)) throw invalidResponse('recipe versions', new Error('expected an array'));
      return result.data.map(mapVersionRow);
    });
  }

  async function versionsForList(household: string): Promise<{ data: unknown; error?: { code?: string; message: string; status?: number } }> {
    const result = await client
      .from('shopping_list_items')
      .select('id, version')
      .eq('household_id', household);
    return {
      data: result?.data ?? null,
      ...(result?.error ? { error: { message: String(result.error.message ?? 'List revisions unavailable.'), code: result.error.code, status: result.error.status } } : {}),
    };
  }

  const listTransport = listRemote({ household: householdId, rpc, versions: versionsForList, snapshot: true });
  const validUnits = new Set<string>(SHOPPING_UNITS as readonly string[]);
  const validAisles = new Set<string>([
    'Produce', 'Veg & herbs', 'Protein', 'Fish & meat', 'Dairy', 'Bakery', 'Pantry',
    'Cupboard', 'Spice', 'Frozen', 'Drinks', 'Household', 'Other', 'Added',
  ]);
  function validateGroceryAdd(input: GroceryAddInput): void {
    if (!input || typeof input.name !== 'string' || input.name.trim() === '') {
      throw invalidInput('Type an item name first.');
    }
    if (input.name.trim().length > 120) throw invalidInput('That item name is too long.');
    if (input.quantity !== null && input.quantity !== undefined) {
      if (typeof input.quantity !== 'number' || !Number.isFinite(input.quantity)
          || input.quantity <= 0 || input.quantity > 1_000_000) {
        throw invalidInput('Quantity must be a positive number.');
      }
    }
    if (typeof input.unit !== 'string' || !validUnits.has(input.unit)) {
      throw invalidInput('Unknown unit.');
    }
    if (input.unit === 'to_taste' && input.quantity !== null && input.quantity !== undefined) {
      throw invalidInput('to_taste takes no quantity.');
    }
    if (input.aisle !== undefined && input.aisle !== null && input.aisle !== '') {
      if (typeof input.aisle !== 'string' || !validAisles.has(input.aisle)) {
        throw invalidInput('Unknown aisle.');
      }
    }
    if (input.matchNames !== undefined) {
      if (!Array.isArray(input.matchNames) || input.matchNames.length > 30
          || input.matchNames.some((name) => typeof name !== 'string' || name.trim() === '' || name.length > 120)) {
        throw invalidInput('Alternative item names are invalid.');
      }
    }
  }
  const cookTransport = cookRemote({
    household: householdId,
    rpc,
    photoKey: async (uri, id) => await photoService.uploadUri(householdId, uri, id),
  });

  async function attachCookPhotos(cooks: Cook[]): Promise<Cook[]> {
    if (cooks.length === 0) return cooks;
    const photoResult = await client
      .from('cooks')
      .select('id, photo_key')
      .in('id', cooks.map((cook) => cook.id));
    if (photoResult?.error) throw fromRemoteError(photoResult.error, 'Could not load cook photos.');
    const keys = new Map<string, string>();
    if (Array.isArray(photoResult?.data)) {
      for (const row of photoResult.data) {
        const value = rowRecord(row, 'cook photo');
        if (typeof value.id === 'string' && typeof value.photo_key === 'string' && value.photo_key !== '') {
          keys.set(value.id, value.photo_key);
        }
      }
    }
    const urls = await photoService.resolveMany(cooks.map((cook) => keys.get(cook.id)));
    return cooks.map((cook) => {
      const key = keys.get(cook.id);
      const url = key ? urls.get(key) : undefined;
      return url ? { ...cook, photoUrl: url } : cook;
    });
  }

  const api: SupabaseApi = {
    async importDish(input: ImportDishInput): Promise<Id> {
      const modes = [
        typeof input?.text === 'string' && input.text.trim() !== '' ? 'text' : null,
        typeof input?.url === 'string' && input.url.trim() !== '' ? 'url' : null,
        typeof input?.photoUri === 'string' && input.photoUri.trim() !== '' ? 'photo' : null,
      ].filter(Boolean);
      if (modes.length !== 1) {
        throw invalidInput('Send one of a link, a photo or pasted recipe text.');
      }
      const mutationId = optionalMutationId(input.mutationId);
      const body: Record<string, unknown> = { householdId, ...(mutationId ? { mutationId } : {}) };
      if (modes[0] === 'text') {
        body.text = input.text;
      } else if (modes[0] === 'url') {
        body.url = input.url;
      } else {
        const image = await readJpeg(input.photoUri!);
        const photoKey = await photoService.uploadImage(householdId, image, mutationId);
        body.mediaType = image.mediaType;
        body.photoKey = photoKey;
      }
      const result = await invokeFunction<{ dishId?: unknown }>(client, 'import-recipe', body);
      const dishId = requireString(result?.dishId, 'import reply');
      invalidateQueries('dishes:');
      notifyList();
      return dishId;
    },

    async getDish(id: Id): Promise<DishWithVersion> {
      if (typeof id !== 'string' || id.trim() === '') throw invalidInput('Choose a dish first.');
      return await cachedQuery(`dish:${id}`, async () => {
        const recipePromise = rpcOrThrow<unknown>(client, 'get_recipe', { dish: id });
        const photoPromise = client.from('dishes').select('photo_key').eq('id', id).maybeSingle();
        const [recipeData, photoRow] = await Promise.all([recipePromise, photoPromise]);
        if (photoRow?.error && photoRow.error.code !== 'PGRST116') {
          throw fromRemoteError(photoRow.error, 'Could not load the dish photo.');
        }
        const bundle = mapDishWithVersion(recipeData);
        const photoKey = photoRow?.data?.photo_key;
        if (typeof photoKey === 'string' && photoKey !== '') {
          const url = await photoService.resolve(photoKey);
          if (url) bundle.dish.photoUrl = url;
        }
        return bundle;
      });
    },

    async searchDishes(query: string): Promise<Dish[]> {
      if (typeof query !== 'string') throw invalidInput('Search text must be a string.');
      return (await loadDishSummaries(query)).map((entry) => entry.dish);
    },

    async dishes(query = ''): Promise<DishSummary[]> {
      if (typeof query !== 'string') throw invalidInput('Search text must be a string.');
      return await loadDishSummaries(query);
    },

    async versions(dishId: Id): Promise<Version[]> {
      return await listVersions(dishId);
    },

    async restoreVersion(dishId: Id, versionId: Id): Promise<Version> {
      const result = await rpcOrThrow<unknown>(client, 'restore_recipe_version', {
        dish: dishId,
        version: versionId,
      });
      const version = mapVersion(result);
      invalidateQueries('dishes:', 'dish:', 'versions:');
      return version;
    },

    async tonight(input: TonightInput): Promise<TonightPick> {
      if (!input || typeof input !== 'object') throw invalidInput('Choose who is eating first.');
      const eaters = Array.isArray(input.eaterIds) ? [...input.eaterIds] : [];
      const exclude = Array.isArray(input.exclude) ? [...input.exclude] : [];
      if (eaters.length === 0) {
        throw new DataError('no_pick', 'Choose who is eating tonight so allergies can be checked.');
      }
      if (!['normal', 'quick', 'cant_be_bothered'].includes(input.mode)) {
        throw invalidInput('Choose normal, quick or something easier.');
      }
      if (eaters.some((id) => typeof id !== 'string' || id === '')) {
        throw invalidInput('Eater IDs must be strings.');
      }
      if (exclude.some((id) => typeof id !== 'string' || id === '')) {
        throw invalidInput('Excluded dish IDs must be strings.');
      }
      const key = `tonight:${[...eaters].sort().join(',')}|${input.mode}|${[...exclude].sort().join(',')}`;
      return await requests.run(`tonight:${transportEpoch}:${key}`, async () => {
        const result = await rpcOrThrow<unknown>(client, 'tonight_pick', {
          p_household: householdId,
          p_eater_ids: eaters,
          p_mode: input.mode,
          p_exclude_dishes: exclude,
        });
        if (result === null || result === undefined) {
          throw new DataError('no_pick', 'No saved dish fits this table and mode yet.');
        }
        return mapTonightPick(result);
      });
    },

    async look(input: LookInput): Promise<LookAnswer> {
      if (!hasConsent()) {
        throw new DataError('consent_required', 'Allow photo processing before using Look.');
      }
      if (!input || typeof input.versionId !== 'string' || typeof input.stepId !== 'string') {
        throw invalidInput('Choose a recipe step first.');
      }
      const mutationId = optionalMutationId(input.mutationId);
      const image = await readJpeg(input.photoUri);
      if (image.base64.length > 2_800_000) {
        throw invalidInput('That photo is too large for a Look check. Resize it and try again.');
      }
      let transfer: ArrayBuffer | undefined;
      try {
        transfer = encodeLookImage(input.versionId, input.stepId, image.base64);
      } catch {
        throw invalidInput('This photo could not be read.');
      }
      const result = await invokeFunction<unknown>(
        client,
        'look',
        transfer ?? {
          versionId: input.versionId, stepId: input.stepId, jpeg: image.base64, consent: true,
        },
        mutationId ? { 'Idempotency-Key': mutationId } : undefined,
      );
      return mapLookAnswer(result);
    },

    async saveCook(cook: SaveCookInput): Promise<Id> {
      if (!cook || typeof cook.title !== 'string' || typeof cook.cookedAt !== 'string') {
        throw invalidInput('A cook needs a title and time.');
      }
      const mutationId = newId();
      try {
        const id = await cookTransport(cook, mutationId);
        invalidateQueries('cooks:', 'dishes:');
        return id;
      } catch (error) {
        mapSyncFailure(error);
      }
    },

    async propose(input: { cookId: Id; feedback: string; mutationId?: Id }): Promise<Proposal> {
      if (!input || typeof input.cookId !== 'string' || input.cookId.trim() === '') {
        throw invalidInput('Choose a finished cook first.');
      }
      if (typeof input.feedback !== 'string' || input.feedback.trim() === '') {
        throw invalidInput('Say one thing to change next time.');
      }
      const mutationId = optionalMutationId(input.mutationId);
      const result = await invokeFunction<unknown>(
        client,
        'propose',
        { cookId: input.cookId, feedback: input.feedback },
        mutationId ? { 'Idempotency-Key': mutationId } : undefined,
      );
      return mapProposal(result);
    },

    async acceptProposal(id: Id, edits?: Change[]): Promise<Version> {
      if (typeof id !== 'string' || id.trim() === '') throw invalidInput('Choose a proposal first.');
      const changes = edits ? edits.map(mapChange) : null;
      const result = await rpcOrThrow<unknown>(client, 'accept_recipe_proposal', {
        proposal: id,
        edits: changes,
      });
      const version = mapVersion(result);
      invalidateQueries('dishes:', 'dish:', 'versions:');
      return version;
    },

    async rejectProposal(id: Id): Promise<void> {
      if (typeof id !== 'string' || id.trim() === '') throw invalidInput('Choose a proposal first.');
      await rpcOrThrow<unknown>(client, 'reject_recipe_proposal', { proposal: id });
    },

    async cooks(month: string): Promise<Cook[]> {
      if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
        throw invalidInput('Use a month in YYYY-MM format.');
      }
      return await cachedQuery(`cooks:${month}`, async () => {
        const raw = await rpcOrThrow<unknown>(client, 'recipe_cooks', { household: householdId, month });
        const cooks = requireArray(raw, 'cook history').map(mapCook);
        return await attachCookPhotos(cooks);
      });
    },

    async people(): Promise<Person[]> {
      return await cachedQuery('people', async () => {
        const result = await client
          .from('people')
          .select('id, name, allergies, dislikes, loves')
          .eq('household_id', householdId)
          .order('name', { ascending: true });
        if (result?.error) throw fromRemoteError(result.error, 'Could not load the household table.');
        if (!Array.isArray(result?.data)) throw invalidResponse('people list', new Error('expected an array'));
        return result.data.map(mapPerson);
      });
    },

    async savePerson(person: SavePersonInput): Promise<Person> {
      if (!person || typeof person.name !== 'string' || person.name.trim() === '') {
        throw invalidInput('A person needs a name.');
      }
      const lists = [person.allergies, person.dislikes, person.loves];
      for (const list of lists) {
        if (!Array.isArray(list) || list.some((value) => typeof value !== 'string' || value.trim() === '')) {
          throw invalidInput('Preferences must be non-empty strings.');
        }
      }
      const result = await rpcOrThrow<unknown>(client, 'save_household_person', {
        household: householdId,
        person_name: person.name.trim(),
        person_allergies: person.allergies,
        person_dislikes: person.dislikes,
        person_loves: person.loves,
        person: person.id ?? null,
      });
      const saved = mapPerson(result);
      invalidateQueries('people');
      return saved;
    },

    async removePerson(id: Id): Promise<void> {
      if (typeof id !== 'string' || id.trim() === '') throw invalidInput('Choose a person first.');
      await rpcOrThrow<unknown>(client, 'remove_household_person', {
        household: householdId,
        person: id,
      });
      invalidateQueries('people');
      notifyList();
    },

    async list(): Promise<ListItem[]> {
      try {
        const entries = await requests.run(`list:${transportEpoch}`, () => listTransport.list());
        return entries.map((entry) => mapListItem(entry.item));
      } catch (error) {
        mapSyncFailure(error);
      }
    },

    async addDishToList(dishId: Id, scale = 1): Promise<void> {
      if (typeof dishId !== 'string' || dishId.trim() === '') throw invalidInput('Choose a dish first.');
      if (typeof scale !== 'number' || !Number.isFinite(scale) || scale <= 0 || scale > 20) {
        throw invalidInput('Choose a serving scale above 0 and up to 20.');
      }
      if (scale === 1) {
        await rpcOrThrow<unknown>(client, 'add_recipe_to_list', { household: householdId, dish: dishId });
      } else {
        await rpcOrThrow<unknown>(client, 'add_scaled_recipe_to_list', { household: householdId, dish: dishId, scale });
      }
      notifyList();
    },

    async addListItem(input: AddListItemInput): Promise<Id> {
      const clean = normalizeListItemInput(input);
      const amount = parseListItemAmount(clean.amount);
      const result = await rpcOrThrow<unknown>(client, 'add_shopping_list_item', {
        household: householdId,
        item_name: clean.name,
        quantity: amount.quantity,
        unit: amount.unit,
        estimated: amount.estimated,
        probably_have: clean.probablyHave === true,
        mutation_id: clean.mutationId ?? newId(),
      });
      const id = requireString(result, 'shopping item reply');
      notifyList();
      return id;
    },

    async addGroceryItem(input: GroceryAddInput): Promise<ListItem> {
      validateGroceryAdd(input);
      const mutationId = optionalMutationId(input.mutationId) ?? newId();
      try {
        const updated = await listTransport.addItem({
          name: input.name.trim(),
          quantity: input.quantity ?? null,
          unit: input.unit,
          estimated: input.estimated === true,
          probablyHave: input.probablyHave === true,
          ...(input.aisle ? { aisle: input.aisle } : {}),
          ...(input.matchNames ? { matchNames: input.matchNames } : {}),
        }, mutationId);
        notifyList();
        return mapListItem(updated.item);
      } catch (error) {
        mapSyncFailure(error);
      }
    },

    async undoGroceryItemAdd(input: GroceryUndoInput): Promise<void> {
      if (!input || typeof input.itemId !== 'string' || input.itemId.trim() === '') {
        throw invalidInput('Choose a list item to undo.');
      }
      const addMutationId = optionalMutationId(input.addMutationId);
      if (!addMutationId) throw invalidInput('The original request id must be a UUID.');
      try {
        await listTransport.undoAdd(input.itemId, addMutationId, input.restoreTicked === true);
        notifyList();
      } catch (error) {
        mapSyncFailure(error);
      }
    },

    async setGroceryItemAmount(input: GroceryEditInput): Promise<ListItem> {
      if (!input || typeof input.itemId !== 'string' || input.itemId.trim() === '') {
        throw invalidInput('Choose a list item first.');
      }
      if (input.quantity !== null && input.quantity !== undefined) {
        if (typeof input.quantity !== 'number' || !Number.isFinite(input.quantity)
            || input.quantity <= 0 || input.quantity > 1_000_000) {
          throw invalidInput('Quantity must be a positive number.');
        }
      }
      if (typeof input.unit !== 'string' || !validUnits.has(input.unit)) {
        throw invalidInput('Unknown unit.');
      }
      const mutationId = optionalMutationId(input.mutationId) ?? newId();
      try {
        const updated = await listTransport.setAmount(
          input.itemId,
          input.quantity ?? null,
          input.unit,
          input.estimated === true,
          mutationId,
        );
        notifyList();
        return mapListItem(updated.item);
      } catch (error) {
        mapSyncFailure(error);
      }
    },

    async saveRecipeVersion(input: SaveRecipeVersionInput): Promise<Version> {
      if (!input || typeof input.dishId !== 'string' || input.dishId.trim() === '') throw invalidInput('Choose a dish first.');
      if (typeof input.baseVersionId !== 'string' || input.baseVersionId.trim() === '') throw invalidInput('The base recipe version is required.');
      if (typeof input.name !== 'string' || input.name.trim() === '') throw invalidInput('Recipe name cannot be empty.');
      if (input.name.trim().length > 160) throw invalidInput('Recipe name is too long.');
      if (!Number.isInteger(input.servings) || input.servings < 1 || input.servings > 1000) throw invalidInput('Servings must be a whole number from 1 to 1000.');
      if (!Number.isInteger(input.minutes) || input.minutes < 1 || input.minutes > 1440) throw invalidInput('Minutes must be a whole number from 1 to 1440.');
      if (!Array.isArray(input.ingredients) || !Array.isArray(input.steps) || input.steps.length === 0) throw invalidInput('A recipe needs ingredients and at least one step.');
      const result = await rpcOrThrow<unknown>(client, 'save_recipe_version', {
        household: householdId,
        dish: input.dishId,
        base_version: input.baseVersionId,
        recipe_name: input.name.trim(),
        servings: input.servings,
        minutes: input.minutes,
        ingredients: input.ingredients,
        steps: input.steps,
        reason: input.reason?.trim() || null,
      });
      const version = mapVersion(result);
      invalidateQueries('dishes:', 'dish:', 'versions:');
      return version;
    },

    async deleteRecipe(dishId: Id): Promise<void> {
      if (typeof dishId !== 'string' || dishId.trim() === '') throw invalidInput('Choose a dish first.');
      await rpcOrThrow<unknown>(client, 'delete_recipe', { household: householdId, dish: dishId });
      invalidateQueries('dishes:', 'dish:', 'versions:');
    },

    async clearCheckedShopping(): Promise<number> {
      const result = await rpcOrThrow<unknown>(client, 'clear_checked_shopping_items', { household: householdId });
      if (typeof result !== 'number' || !Number.isInteger(result) || result < 0) {
        throw invalidResponse('shopping clear reply', new Error('expected a non-negative count'));
      }
      notifyList();
      return result;
    },

    async cookHistoryPage(options: CookHistoryPageOptions = {}): Promise<Cook[]> {
      const beforeAt = options.beforeAt;
      const beforeId = options.beforeId;
      if ((beforeAt === undefined) !== (beforeId === undefined)) {
        throw invalidInput('Send both cook-history cursor fields together.');
      }
      if (beforeAt !== undefined && (typeof beforeAt !== 'string' || Number.isNaN(Date.parse(beforeAt)))) {
        throw invalidInput('The cook-history cursor time is invalid.');
      }
      if (beforeId !== undefined && (typeof beforeId !== 'string' || beforeId.trim() === '')) {
        throw invalidInput('The cook-history cursor id is invalid.');
      }
      const pageSize = options.pageSize ?? 30;
      if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
        throw invalidInput('Cook-history page size must be from 1 to 100.');
      }
      const key = `cooks:history:${beforeAt ?? ''}:${beforeId ?? ''}:${pageSize}`;
      return await cachedQuery(key, async () => {
        const raw = await rpcOrThrow<unknown>(client, 'recipe_cook_history', {
          household: householdId,
          before_at: beforeAt ?? null,
          before_id: beforeId ?? null,
          page_size: pageSize,
        });
        const cooks = requireArray(raw, 'cook history').map(mapCook);
        return await attachCookPhotos(cooks);
      });
    },

    async provisionStarterRecipes(): Promise<number> {
      const result = await rpcOrThrow<unknown>(client, 'provision_starter_recipes', { household: householdId });
      if (typeof result !== 'number' || !Number.isInteger(result) || result < 0) {
        throw invalidResponse('starter recipe reply', new Error('expected a non-negative count'));
      }
      if (result > 0) invalidateQueries('dishes:', 'dish:');
      return result;
    },

    async listDishlists(): Promise<RemoteDishlist[]> {
      const raw = await rpcOrThrow<unknown>(client, 'get_dishlists', { household: householdId });
      return requireArray(raw, 'Dishlists').map((row) => mapRemoteDishlist(row));
    },

    async createDishlist(name: string): Promise<RemoteDishlist> {
      if (typeof name !== 'string' || name.trim() === '') throw invalidInput('Give the Dishlist a name.');
      if (name.trim().length > 80) throw invalidInput('Dishlist name is too long.');
      const raw = await rpcOrThrow<unknown>(client, 'create_dishlist', { household: householdId, list_name: name.trim() });
      return mapRemoteDishlist(raw);
    },

    async deleteDishlist(id: Id): Promise<void> {
      if (typeof id !== 'string' || id.trim() === '') throw invalidInput('Choose a Dishlist first.');
      await rpcOrThrow<unknown>(client, 'delete_dishlist', { household: householdId, dishlist: id });
    },

    async setDishlistDish(dishlistId: Id, dishId: Id, included: boolean): Promise<void> {
      if (typeof dishlistId !== 'string' || dishlistId.trim() === '' || typeof dishId !== 'string' || dishId.trim() === '') {
        throw invalidInput('Choose a Dishlist and recipe first.');
      }
      await rpcOrThrow<unknown>(client, 'set_dishlist_dish', {
        household: householdId,
        dishlist: dishlistId,
        dish: dishId,
        included: included === true,
      });
    },

    async tickItem(id: Id, ticked: boolean): Promise<void> {
      if (typeof id !== 'string' || id.trim() === '' || typeof ticked !== 'boolean') {
        throw invalidInput('Choose a list item first.');
      }
      const version = await rpcOrThrow<unknown>(client, 'tick_shopping_item', {
        item: id,
        ticked,
        expected_version: null,
        mutation_id: newId(),
      });
      if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
        throw invalidResponse('shopping tick reply', new Error('expected a version integer'));
      }
      notifyList();
    },

    async plan(): Promise<HouseholdPlan> {
      return await requests.run(`plan:${transportEpoch}`, async () => {
        const result = await rpcOrThrow<unknown>(client, 'household_plan', { target: householdId });
        return mapHouseholdPlan(result);
      });
    },

    async linkHouseholdSubscription(): Promise<void> {
      await rpcOrThrow<unknown>(client, 'link_household_subscription', { household: householdId });
    },

    async exportAccount(): Promise<Record<string, unknown>> {
      const result = await invokeFunction<unknown>(client, 'account-export', {});
      return rowRecord(result, 'account export');
    },

    async deleteAccount(): Promise<{ status: 'deleted' | 'processing' }> {
      const result = await invokeFunction<unknown>(client, 'account-delete', { confirm: true });
      const raw = rowRecord(result, 'account delete reply');
      if (raw.status !== 'deleted' && raw.status !== 'processing') {
        throw invalidResponse('account delete reply', new Error('unknown status'));
      }
      return { status: raw.status };
    },

    async uploadPhoto(uri: string): Promise<string> {
      return await photoService.uploadUri(householdId, uri);
    },

    subscribeList(listener: () => void): () => void {
      listListeners.add(listener);
      ensureListChannel();
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        listListeners.delete(listener);
        if (listListeners.size === 0) closeListChannel();
      };
    },

    dispose(): void {
      queryEpoch += 1;
      transportEpoch += 1;
      queryCache.clear();
      requests.clear();
      closeListChannel();
      listListeners.clear();
      photoService.clearCache?.();
    },
  };

  return api;
}
