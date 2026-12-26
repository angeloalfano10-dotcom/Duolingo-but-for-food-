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
  ListItem,
  LookAnswer,
  LookInput,
  Person,
  Proposal,
  SaveCookInput,
  SavePersonInput,
  TonightInput,
  TonightPick,
  Unit,
  Version,
} from '../../../packages/shared/src/types.ts';
import { SyncFailure } from './offline.ts';
import { cookRemote } from './cook-remote.ts';
import { listRemote } from './list-remote.ts';
import { DataError, fromRemoteError, invalidResponse } from './errors.ts';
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

export interface DishSummary {
  dish: Dish;
  minutes: number;
}

export interface AddListItemInput {
  name: string;
  amount?: string;
  probablyHave?: boolean;
  mutationId?: string;
}

export interface SupabaseApiOptions {
  client: DataClient | unknown;
  householdId: Id;
  newId?: () => Id;
  readPhoto?: PhotoReader;
  photoConsent?: boolean | (() => boolean);
  photoService?: PhotoService;
  storageBaseUrl?: string;
}

export interface SupabaseApi extends Api {
  dishes(query?: string): Promise<DishSummary[]>;
  versions(dishId: Id): Promise<Version[]>;
  restoreVersion(dishId: Id, versionId: Id): Promise<Version>;
  removePerson(id: Id): Promise<void>;
  addListItem(input: AddListItemInput): Promise<Id>;
  plan(): Promise<HouseholdPlan>;
  linkHouseholdSubscription(): Promise<void>;
  exportAccount(): Promise<Record<string, unknown>>;
  deleteAccount(): Promise<{ status: 'deleted' | 'processing' }>;
  uploadPhoto(uri: string): Promise<string>;
  subscribeList(listener: () => void): () => void;
}

function defaultNewId(): string {
  const crypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = (Math.random() * 16) | 0;
    const value = character === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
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

function mapSyncFailure(error: unknown): never {
  if (error instanceof DataError) throw error;
  if (error instanceof SyncFailure) {
    if (error.kind === 'conflict') throw new DataError('conflict', error.message, { status: 409 });
    if (error.kind === 'retry') throw new DataError('unavailable', error.message, { status: 0 });
    throw new DataError('invalid_input', error.message, { status: 422 });
  }
  throw fromRemoteError(error);
}

function parseNumber(raw: string): number | null {
  const cleaned = raw.trim();
  if (cleaned.includes('/')) {
    const [a, b] = cleaned.split('/').map((part) => Number(part.trim()));
    if (a === undefined || b === undefined || !Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
    return a / b;
  }
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** Parses the small free-text amount field from QuickAddRow into C8's quantity/unit fields. */
export function parseListItemAmount(raw?: string): {
  quantity: number | null;
  unit: Unit;
  estimated: boolean;
} {
  const value = (raw ?? '').trim().toLowerCase();
  if (value === '' || value === 'a bit' || value === 'some') {
    return { quantity: null, unit: 'piece', estimated: true };
  }
  if (value === 'to taste' || value === 'as needed') {
    return { quantity: null, unit: 'to_taste', estimated: false };
  }
  const mixed = /^(\d+)\s+(\d+)\s*\/\s*(\d+)\s*([a-z]+)?\.?$/.exec(value);
  let quantity: number | null = null;
  let suffix: string | undefined;
  let estimated = false;
  if (mixed) {
    const denominator = Number(mixed[3]);
    quantity = denominator === 0 ? null : Number(mixed[1]) + Number(mixed[2]) / denominator;
    suffix = mixed[4];
  } else {
    const simple = /^(\d+(?:\.\d+)?|\d+\s*\/\s*\d+)\s*([a-z]+)?\.?$/.exec(value);
    if (!simple) return { quantity: null, unit: 'piece', estimated: true };
    quantity = parseNumber(simple[1]!);
    suffix = simple[2];
  }
  if (quantity === null || !Number.isFinite(quantity) || quantity <= 0) {
    return { quantity: null, unit: 'piece', estimated: true };
  }

  const unitWord = (suffix ?? '').toLowerCase();
  let unit: Unit;
  switch (unitWord) {
    case '':
    case 'piece':
    case 'pieces':
    case 'pc':
    case 'x':
      unit = 'piece';
      break;
    case 'g':
      unit = 'g';
      break;
    case 'kg':
      unit = 'g';
      quantity *= 1000;
      estimated = true;
      break;
    case 'ml':
      unit = 'ml';
      break;
    case 'l':
    case 'litre':
    case 'litres':
    case 'liter':
    case 'liters':
      unit = 'ml';
      quantity *= 1000;
      estimated = true;
      break;
    case 'tsp':
    case 'teaspoon':
    case 'teaspoons':
      unit = 'tsp';
      break;
    case 'tbsp':
    case 'tablespoon':
    case 'tablespoons':
      unit = 'tbsp';
      break;
    case 'clove':
    case 'cloves':
      unit = 'clove';
      break;
    case 'pinch':
    case 'pinches':
      unit = 'pinch';
      break;
    case 'to':
    case 'to_taste':
      return { quantity: null, unit: 'to_taste', estimated: false };
    default:
      return { quantity: null, unit: 'piece', estimated: true };
  }
  return { quantity: Math.round(quantity * 1000) / 1000, unit, estimated };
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
  });

  const listListeners = new Set<() => void>();
  function notifyList(): void {
    for (const listener of [...listListeners]) {
      try {
        listener();
      } catch {
        // A screen listener must not break a successful backend mutation.
      }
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

  async function dishRows(): Promise<Array<{ id: string; photo_key?: string | null }>> {
    const result = await client.from('dishes').select('id, photo_key').eq('household_id', householdId);
    if (result?.error) throw fromRemoteError(result.error, 'Could not load dish photos.');
    if (!Array.isArray(result?.data)) return [];
    return result.data.filter((row: unknown): row is { id: string; photo_key?: string | null } =>
      Boolean(row && typeof row === 'object' && typeof (row as { id?: unknown }).id === 'string'));
  }

  async function enrichDishes(dishes: Dish[]): Promise<Dish[]> {
    if (dishes.length === 0) return dishes;
    const rows = await dishRows();
    const keyById = new Map<string, string>();
    for (const row of rows) {
      if (typeof row.photo_key === 'string' && row.photo_key !== '') keyById.set(row.id, row.photo_key);
    }
    const urls = await photoService.resolveMany(dishes.map((dish) => keyById.get(dish.id)));
    return dishes.map((dish) => {
      const key = keyById.get(dish.id);
      const photoUrl = key ? urls.get(key) : undefined;
      return photoUrl ? { ...dish, photoUrl } : dish;
    });
  }

  async function versionMinutes(ids: string[]): Promise<Map<string, number>> {
    const minutes = new Map<string, number>();
    for (let start = 0; start < ids.length; start += 100) {
      const batch = ids.slice(start, start + 100);
      const result = await client.from('recipe_versions').select('id, minutes').in('id', batch);
      if (result?.error) throw fromRemoteError(result.error, 'Could not load recipe times.');
      if (!Array.isArray(result?.data)) throw invalidResponse('recipe times', new Error('expected an array'));
      for (const row of result.data) {
        const raw = rowRecord(row, 'recipe time');
        if (typeof raw.id === 'string' && typeof raw.minutes === 'number') minutes.set(raw.id, raw.minutes);
      }
    }
    return minutes;
  }

  async function loadDishSummaries(query: string): Promise<DishSummary[]> {
    const rawList = await rpcOrThrow<unknown>(client, 'search_recipes', { household: householdId, query });
    const dishes = requireArray(rawList, 'dish search').map(mapDish);
    if (dishes.length === 0) return [];
    const enriched = await enrichDishes(dishes);
    const minutes = await versionMinutes(enriched.map((dish) => dish.currentVersionId));
    return enriched.map((dish) => {
      const value = minutes.get(dish.currentVersionId);
      if (value === undefined) throw invalidResponse('dish summary', new Error('missing version minutes'));
      return { dish, minutes: value };
    });
  }

  async function listVersions(dishId: string): Promise<Version[]> {
    if (typeof dishId !== 'string' || dishId.trim() === '') throw invalidInput('Choose a dish first.');
    const result = await client
      .from('recipe_versions')
      .select('id, dish_id, number, servings, minutes, ingredients, steps, reason, created_at')
      .eq('dish_id', dishId)
      .order('number', { ascending: true });
    if (result?.error) throw fromRemoteError(result.error, 'Could not load recipe versions.');
    if (!Array.isArray(result?.data)) throw invalidResponse('recipe versions', new Error('expected an array'));
    return result.data.map(mapVersionRow);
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

  const listTransport = listRemote({ household: householdId, rpc, versions: versionsForList });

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
      const body: Record<string, unknown> = { householdId };
      if (modes[0] === 'text') {
        body.text = input.text;
      } else if (modes[0] === 'url') {
        body.url = input.url;
      } else {
        const image = await readJpeg(input.photoUri!);
        const photoKey = await photoService.uploadImage(householdId, image);
        body.photoBase64 = image.base64;
        body.mediaType = image.mediaType;
        body.photoKey = photoKey;
      }
      const result = await invokeFunction<{ dishId?: unknown }>(client, 'import-recipe', body);
      const dishId = requireString(result?.dishId, 'import reply');
      notifyList();
      return dishId;
    },

    async getDish(id: Id): Promise<DishWithVersion> {
      if (typeof id !== 'string' || id.trim() === '') throw invalidInput('Choose a dish first.');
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
      return mapVersion(result);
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
    },

    async look(input: LookInput): Promise<LookAnswer> {
      if (!hasConsent()) {
        throw new DataError('consent_required', 'Allow photo processing before using Look.');
      }
      if (!input || typeof input.versionId !== 'string' || typeof input.stepId !== 'string') {
        throw invalidInput('Choose a recipe step first.');
      }
      const image = await readJpeg(input.photoUri);
      if (image.base64.length > 2_800_000) {
        throw invalidInput('That photo is too large for a Look check. Resize it and try again.');
      }
      const result = await invokeFunction<unknown>(client, 'look', {
        versionId: input.versionId,
        stepId: input.stepId,
        jpeg: image.base64,
        consent: true,
      });
      return mapLookAnswer(result);
    },

    async saveCook(cook: SaveCookInput): Promise<Id> {
      if (!cook || typeof cook.title !== 'string' || typeof cook.cookedAt !== 'string') {
        throw invalidInput('A cook needs a title and time.');
      }
      const mutationId = newId();
      const remote = cookRemote({
        household: householdId,
        rpc,
        photoKey: async (uri, id) => await photoService.uploadUri(householdId, uri, id),
      });
      try {
        return await remote(cook, mutationId);
      } catch (error) {
        mapSyncFailure(error);
      }
    },

    async propose(input: { cookId: Id; feedback: string }): Promise<Proposal> {
      if (!input || typeof input.cookId !== 'string' || input.cookId.trim() === '') {
        throw invalidInput('Choose a finished cook first.');
      }
      if (typeof input.feedback !== 'string' || input.feedback.trim() === '') {
        throw invalidInput('Say one thing to change next time.');
      }
      const result = await invokeFunction<unknown>(client, 'propose', {
        cookId: input.cookId,
        feedback: input.feedback,
      });
      return mapProposal(result);
    },

    async acceptProposal(id: Id, edits?: Change[]): Promise<Version> {
      if (typeof id !== 'string' || id.trim() === '') throw invalidInput('Choose a proposal first.');
      const changes = edits ? edits.map(mapChange) : null;
      const result = await rpcOrThrow<unknown>(client, 'accept_recipe_proposal', {
        proposal: id,
        edits: changes,
      });
      return mapVersion(result);
    },

    async rejectProposal(id: Id): Promise<void> {
      if (typeof id !== 'string' || id.trim() === '') throw invalidInput('Choose a proposal first.');
      await rpcOrThrow<unknown>(client, 'reject_recipe_proposal', { proposal: id });
    },

    async cooks(month: string): Promise<Cook[]> {
      if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
        throw invalidInput('Use a month in YYYY-MM format.');
      }
      const raw = await rpcOrThrow<unknown>(client, 'recipe_cooks', { household: householdId, month });
      const cooks = requireArray(raw, 'cook history').map(mapCook);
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
    },

    async people(): Promise<Person[]> {
      const result = await client
        .from('people')
        .select('id, name, allergies, dislikes, loves')
        .eq('household_id', householdId)
        .order('name', { ascending: true });
      if (result?.error) throw fromRemoteError(result.error, 'Could not load the household table.');
      if (!Array.isArray(result?.data)) throw invalidResponse('people list', new Error('expected an array'));
      return result.data.map(mapPerson);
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
      return mapPerson(result);
    },

    async removePerson(id: Id): Promise<void> {
      if (typeof id !== 'string' || id.trim() === '') throw invalidInput('Choose a person first.');
      // C2 currently exposes only select grants/policies on people; this works on deployments
      // that add a delete grant/RPC and surfaces a DataError otherwise.
      const result = await client
        .from('people')
        .delete()
        .eq('id', id)
        .eq('household_id', householdId);
      if (result?.error) throw fromRemoteError(result.error, 'Could not remove this person.');
      if (Array.isArray(result?.data) && result.data.length === 0) {
        throw new DataError('forbidden', 'Removing a person needs the C2 delete follow-up.');
      }
    },

    async list(): Promise<ListItem[]> {
      try {
        const entries = await listTransport.list();
        return entries.map((entry) => mapListItem(entry.item));
      } catch (error) {
        mapSyncFailure(error);
      }
    },

    async addDishToList(dishId: Id): Promise<void> {
      if (typeof dishId !== 'string' || dishId.trim() === '') throw invalidInput('Choose a dish first.');
      await rpcOrThrow<unknown>(client, 'add_recipe_to_list', { household: householdId, dish: dishId });
      notifyList();
    },

    async addListItem(input: AddListItemInput): Promise<Id> {
      if (!input || typeof input.name !== 'string' || input.name.trim() === '') {
        throw invalidInput('Type an item name first.');
      }
      const amount = parseListItemAmount(input.amount);
      const result = await rpcOrThrow<unknown>(client, 'add_shopping_list_item', {
        household: householdId,
        item_name: input.name.trim(),
        quantity: amount.quantity,
        unit: amount.unit,
        estimated: amount.estimated,
        probably_have: input.probablyHave === true,
        mutation_id: input.mutationId ?? newId(),
      });
      const id = requireString(result, 'shopping item reply');
      notifyList();
      return id;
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
      const result = await rpcOrThrow<unknown>(client, 'household_plan', { target: householdId });
      return mapHouseholdPlan(result);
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
      let channel: { on?: unknown; subscribe?: unknown; unsubscribe?: unknown } | null = null;
      try {
        if (typeof client.channel === 'function') {
          const built = client
            .channel(`shopping-list:${householdId}`)
            .on(
              'postgres_changes',
              {
                event: '*',
                schema: 'public',
                table: 'shopping_list_items',
                filter: `household_id=eq.${householdId}`,
              },
              () => notifyList(),
            )
            .subscribe();
          channel = built;
        }
      } catch {
        // Local notifications from this adapter still work if realtime is unavailable.
      }
      return () => {
        listListeners.delete(listener);
        if (!channel) return;
        try {
          if (typeof client.removeChannel === 'function') void client.removeChannel(channel);
          else if (typeof channel.unsubscribe === 'function') void channel.unsubscribe();
        } catch {
          // Already closed.
        }
      };
    },
  };

  return api;
}
