import type {
  Api,
  Cook,
  Dish,
  DishWithVersion,
  ListItem,
  Person,
  SaveCookInput,
  SavePersonInput,
  TonightInput,
  TonightPick,
  Version,
} from '../../../packages/shared/src/types.ts';
import type { PhotoCache } from './photo-cache.ts';
import { SingleFlight } from './request-cache.ts';
import { normalizeListItemInput, parseListItemAmount, type AddListItemInput } from './list-input.ts';

export interface CachedDishSummary {
  dish: Dish;
  minutes: number;
}

export interface CachedHousehold {
  id: string;
  name: string;
  role: 'owner' | 'member';
}

export interface HouseholdCache {
  households: CachedHousehold[];
  selectedHouseholdId?: string;
}

export interface OfflineListAddInput {
  name: string;
  quantity: number | null;
  unit: string;
  estimated: boolean;
  probablyHave: boolean;
  aisle?: string;
  matchNames?: string[];
}

export interface OfflineListItemDraft extends Omit<ListItem, 'id'> {
  id?: string;
}

export type PendingMutation = {
  id: string;
  attempts: number;
  retryAt: number;
  blocked?: 'conflict' | 'rejected';
  /** Owner snapshot on newer entries; older draft entries omit it and belong to the scope. */
  actor?: string;
  household?: string;
} & (
  | { kind: 'cook'; cook: SaveCookInput }
  | { kind: 'tick'; item: string; ticked: boolean; expectedRevision: string }
  | { kind: 'add'; input: AddListItemInput }
  | {
    kind: 'list-add';
    input: OfflineListAddInput;
    optimistic: ListItem;
    targetId?: string;
  }
  | {
    kind: 'list-undo';
    itemId: string;
    addMutationId: string;
    restoreTicked: boolean;
    /** Previous item snapshot to restore, or null when the added item should disappear. */
    optimistic: ListItem | null;
  }
  | {
    kind: 'list-edit';
    itemId: string;
    quantity: number | null;
    unit: string;
    estimated: boolean;
    optimistic: ListItem;
  }
);

type Entry = PendingMutation;

export type VersionedItem = { item: ListItem; revision: string };
type Journal = {
  queue: Entry[];
  dishes: Record<string, DishWithVersion>;
  history: Record<string, Cook[]>;
  receipts: Record<string, Cook>;
  list?: VersionedItem[];
  /** Recent manual-add acknowledgements retain the server id across reconnect/retry. */
  listAddReceipts?: Record<string, { id: string; input: AddListItemInput }>;
  /** Last-loaded Cookbook summaries, used for offline cold start and search. */
  catalog?: CachedDishSummary[];
  /** Last-loaded people table for Tonight/Table offline cold start. */
  people?: Person[];
  /** Last successful Tonight picks, keyed by eaters/mode/exclude. */
  tonight?: Record<string, TonightPick>;
  /** Last-loaded version history per dish. */
  versions?: Record<string, Version[]>;
  /** Stored in the reserved actor cache scope, not a household journal. */
  households?: HouseholdCache;
};

type JournalSection = keyof Journal;

export interface JournalStore {
  read(scope: string, sections?: JournalSection[]): Promise<{ version: number; journal: Journal } | null>;
  write(scope: string, expectedVersion: number, journal: Journal, sections?: JournalSection[]): Promise<boolean>;
  removeScope?(scope: string): Promise<void>;
  removeActor?(actor: string): Promise<void>;
  /** Compatibility aliases used by the app data-service layer. */
  remove?(scope: string): Promise<void>;
  clearAll?(): Promise<void>;
}

async function removeScopeFrom(store: JournalStore, scope: string): Promise<void> {
  if (typeof store.removeScope === 'function') return await store.removeScope(scope);
  if (typeof store.remove === 'function') return await store.remove(scope);
  const current = await store.read(scope);
  if (current) await store.write(scope, current.version, empty());
}

async function removeActorFrom(store: JournalStore, actor: string): Promise<void> {
  if (typeof store.removeActor === 'function') return await store.removeActor(actor);
  if (typeof store.clearAll === 'function') return await store.clearAll();
  throw new Error('This journal store cannot clear an account.');
}

export interface SQLite {
  execAsync(sql: string): Promise<void>;
  getFirstAsync<T>(sql: string, ...parameters: string[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...parameters: string[]): Promise<T[]>;
  runAsync(sql: string, ...parameters: (string | number)[]): Promise<{ changes: number }>;
}

export async function sqliteJournalStore(db: SQLite): Promise<JournalStore> {
  // WAL keeps short durable writes from blocking reads and avoids rewriting rollback journals.
  await db.execAsync('PRAGMA journal_mode = WAL');
  await db.execAsync('PRAGMA synchronous = FULL');
  // Overwrite deleted rows so cleared journals and cached URLs do not linger in free pages.
  await db.execAsync('PRAGMA secure_delete = ON');
  // The header's JSON is a transient change packet consumed in the same SQLite statement.
  // Legacy journals are converted in place by the trigger without advancing their version.
  await db.execAsync(`
    create table if not exists butterthumb_journals (
      scope text primary key, version integer not null, journal text not null
    );
    create table if not exists butterthumb_journal_parts (
      scope text not null, section text not null, payload text not null,
      primary key (scope, section)
    ) without rowid;

    create trigger if not exists bt_journal_clear after delete on butterthumb_journals
    begin
      delete from butterthumb_journal_parts where scope = old.scope;
    end;

    ${['insert', 'update'].map((action) => `
      create trigger if not exists bt_journal_apply_${action}
      after ${action} on butterthumb_journals when new.journal <> '{}'
      begin
        delete from butterthumb_journal_parts where scope = new.scope and (
          json_type(new.journal, '$.sections') is null or
          section in (select value from json_each(new.journal, '$.sections'))
        );
        insert into butterthumb_journal_parts (scope, section, payload)
        select new.scope, key, value
        from json_each(case when json_type(new.journal, '$.sections') is null
                            then new.journal else json_extract(new.journal, '$.values') end)
        where value is not null;
        update butterthumb_journals set journal = '{}' where scope = new.scope;
      end;
    `).join('')}

    update butterthumb_journals set journal = journal where journal <> '{}';
  `);
  async function checkpoint() {
    try {
      await db.execAsync('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch {
      // Databases that are not in WAL mode have nothing to checkpoint.
    }
  }
  return {
    async read(scope, sections) {
      const rows = sections
        ? await db.getAllAsync<{ version: number; section: JournalSection | null; payload: string | null }>(
            `select h.version, p.section, p.payload
             from butterthumb_journals h left join butterthumb_journal_parts p
               on p.scope = h.scope and p.section in (select value from json_each(?))
             where h.scope = ?`,
            JSON.stringify(sections), scope,
          )
        : await db.getAllAsync<{ version: number; section: JournalSection | null; payload: string | null }>(
            `select h.version, p.section, p.payload
             from butterthumb_journals h left join butterthumb_journal_parts p
               on p.scope = h.scope
             where h.scope = ?`,
            scope,
          );
      if (rows.length === 0) return null;
      const journal = empty();
      const wanted = sections ? new Set(sections) : null;
      for (const row of rows) {
        if (row.section !== null && row.payload !== null &&
            (!wanted || wanted.has(row.section))) {
          Object.defineProperty(journal, row.section, {
            value: JSON.parse(row.payload), writable: true, enumerable: true, configurable: true,
          });
        }
      }
      return { version: rows[0]!.version, journal };
    },
    async write(scope, expectedVersion, journal, sections) {
      const payload = sections
        ? JSON.stringify({ sections, values: Object.fromEntries(sections.map((key) => [key, journal[key]])) })
        : JSON.stringify(journal);
      const result = expectedVersion === 0
        ? await db.runAsync('insert into butterthumb_journals values (?, 1, ?) on conflict do nothing', scope, payload)
        : await db.runAsync(
            'update butterthumb_journals set version = version + 1, journal = ? where scope = ? and version = ?',
            payload, scope, expectedVersion,
          );
      return result.changes === 1;
    },
    async removeScope(scope) {
      await db.runAsync('delete from butterthumb_journals where scope = ?', scope);
      await checkpoint();
    },
    async remove(scope) {
      await db.runAsync('delete from butterthumb_journals where scope = ?', scope);
      await checkpoint();
    },
    async removeActor(actor) {
      await db.runAsync(
        `delete from butterthumb_journals
         where (case when json_valid(scope) then json_extract(scope, '$[0]') end) = ?`,
        actor,
      );
      await checkpoint();
    },
    async clearAll() {
      await db.runAsync('delete from butterthumb_journals');
      await checkpoint();
    },
  };
}

export class SyncFailure extends Error {
  readonly kind: 'retry' | 'conflict' | 'rejected';
  readonly status?: number;

  constructor(kind: 'retry' | 'conflict' | 'rejected', message: string, status?: number) {
    super(message);
    this.kind = kind;
    if (status !== undefined) this.status = status;
  }
}

function isRetryable(error: unknown): boolean {
  if (error instanceof SyncFailure) return error.kind === 'retry';
  // Recognises the app data layer's DataError codes without importing that module.
  const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
  return code === 'unavailable' || code === 'offline';
}

export interface OfflineAddItemInput {
  input: OfflineListAddInput;
  optimistic: OfflineListItemDraft;
  targetId?: string;
  /** Optional durable id; generated when omitted so retries reuse the same journal entry. */
  mutationId?: string;
}

export interface OfflineUndoItemAddInput {
  itemId: string;
  addMutationId: string;
  restoreTicked?: boolean;
  optimistic?: ListItem | null;
}

export interface OfflineSetItemAmountInput {
  itemId: string;
  quantity: number | null;
  unit: string;
  estimated?: boolean;
  optimistic: ListItem;
}

export type OfflineSourceApi = Api & {
  /** Extended by SupabaseApi/DataService so Cookbook summaries can be cached with minutes. */
  dishes?(query?: string): Promise<CachedDishSummary[]>;
  versions?(dishId: string): Promise<Version[]>;
};

export type OfflineApi = OfflineSourceApi & {
  addItem(input: OfflineAddItemInput): Promise<ListItem>;
  undoItemAdd(input: OfflineUndoItemAddInput): Promise<void>;
  setItemAmount(input: OfflineSetItemAmountInput): Promise<void>;
};

export interface OfflineOptions {
  actor: string;
  household: string;
  store: JournalStore;
  api: OfflineSourceApi;
  online(): boolean;
  newId(): string;
  now?: () => number;
  photos?: PhotoCache;
  /** Fires after a durable local list change or sync acknowledgement. */
  onListChange?: () => void;
  /**
   * Returns the currently signed-in actor. When it no longer matches `actor`, queued sends stop
   * so a signed-out session cannot replay its mutations under another account.
   */
  sessionActor?: () => string | null;
  remote: {
    saveCook(cook: SaveCookInput, mutationId: string): Promise<string>;
    list(): Promise<VersionedItem[]>;
    add?(input: AddListItemInput, mutationId: string): Promise<VersionedItem>;
    tick(item: string, ticked: boolean, expectedRevision: string, mutationId: string): Promise<VersionedItem>;
    /** Smart grocery additions/undos/amount edits; optional for compatibility with older hosts. */
    addItem?(input: OfflineListAddInput, mutationId: string): Promise<VersionedItem>;
    undoAdd?(itemId: string, mutationId: string, restoreTicked: boolean): Promise<VersionedItem | null>;
    setAmount?(
      itemId: string,
      quantity: number | null,
      unit: string,
      estimated: boolean,
      mutationId: string,
    ): Promise<VersionedItem>;
  };
}

export type OfflineData = ReturnType<typeof offlineData>;

const empty = (): Journal => ({ queue: [], dishes: {}, history: {}, receipts: {} });

function protectedPhotoUris(journal: Journal): Set<string> {
  const uris = new Set<string>();
  for (const entry of journal.queue ?? []) {
    if (entry.kind === 'cook' && typeof entry.cook?.photoUrl === 'string' && entry.cook.photoUrl !== '') {
      uris.add(entry.cook.photoUrl);
    }
  }
  for (const cook of Object.values(journal.receipts ?? {})) {
    if (cook && typeof cook.photoUrl === 'string' && cook.photoUrl !== '') uris.add(cook.photoUrl);
  }
  for (const cooks of Object.values(journal.history ?? {})) {
    if (!Array.isArray(cooks)) continue;
    for (const cook of cooks) {
      if (cook && typeof cook.photoUrl === 'string' && cook.photoUrl !== '') uris.add(cook.photoUrl);
    }
  }
  return uris;
}

const MAX_CACHED_DISHES = 100;
const MAX_CACHED_VERSION_LISTS = 50;
const MAX_CACHED_HISTORY_MONTHS = 24;

function setBounded<T>(
  record: Record<string, T> | undefined,
  key: string,
  value: T,
  limit: number,
): Record<string, T> {
  const next = record ?? {};
  delete next[key];
  next[key] = value;
  const keys = Object.keys(next);
  if (keys.length > limit) {
    for (const old of keys.slice(0, keys.length - limit)) delete next[old];
  }
  return next;
}

const HOUSEHOLD_CACHE_KEY = '__households__';

function householdCacheScope(actor: string): string {
  return JSON.stringify([actor, HOUSEHOLD_CACHE_KEY]);
}

function parseHouseholdCache(value: unknown): HouseholdCache | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as { households?: unknown; selectedHouseholdId?: unknown };
  if (!Array.isArray(raw.households)) return null;
  const households: CachedHousehold[] = [];
  for (const entry of raw.households) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
    const item = entry as { id?: unknown; name?: unknown; role?: unknown };
    if (typeof item.id !== 'string' || item.id === '' || typeof item.name !== 'string'
        || (item.role !== 'owner' && item.role !== 'member')) return null;
    households.push({ id: item.id, name: item.name, role: item.role });
  }
  const cache: HouseholdCache = { households };
  if (typeof raw.selectedHouseholdId === 'string' && raw.selectedHouseholdId !== '') {
    cache.selectedHouseholdId = raw.selectedHouseholdId;
  }
  return cache;
}

/** Reads the actor's cached household list used to start the app while offline. */
export async function readHouseholdCache(store: JournalStore, actor: string): Promise<HouseholdCache | null> {
  try {
    const row = await store.read(householdCacheScope(actor));
    return row ? parseHouseholdCache(row.journal.households) : null;
  } catch {
    return null;
  }
}

function sameHouseholdCache(left: HouseholdCache, right: HouseholdCache): boolean {
  if (left.selectedHouseholdId !== right.selectedHouseholdId) return false;
  if (left.households.length !== right.households.length) return false;
  for (let index = 0; index < left.households.length; index += 1) {
    const a = left.households[index]!;
    const b = right.households[index]!;
    if (a.id !== b.id || a.name !== b.name || a.role !== b.role) return false;
  }
  return true;
}

/** Persists the actor's household list/selection in the journal store without clearing on sign-in. */
export async function writeHouseholdCache(
  store: JournalStore,
  actor: string,
  cache: HouseholdCache,
): Promise<void> {
  const validated = parseHouseholdCache(cache);
  if (!validated) throw new Error('The household cache is invalid.');
  const scope = householdCacheScope(actor);
  const journal: Journal = { queue: [], dishes: {}, history: {}, receipts: {}, households: validated };
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const current = await store.read(scope);
    const existing = current ? parseHouseholdCache(current.journal.households) : null;
    if (existing && sameHouseholdCache(existing, validated)) return;
    if (await store.write(scope, current?.version ?? 0, journal)) return;
  }
  throw new Error('Could not save the household cache.');
}

type ActiveSession = { actor: string; household: string; dispose: () => void };
const activeSessions = new WeakMap<JournalStore, Set<ActiveSession>>();

function registerSession(store: JournalStore, session: ActiveSession): void {
  let sessions = activeSessions.get(store);
  if (!sessions) {
    sessions = new Set();
    activeSessions.set(store, sessions);
  }
  sessions.add(session);
}

function unregisterSession(store: JournalStore, session: ActiveSession): void {
  const sessions = activeSessions.get(store);
  if (!sessions) return;
  sessions.delete(session);
  if (sessions.size === 0) activeSessions.delete(store);
}

/**
 * Clears every local journal scope and photo directory for one actor. Active offlineData
 * instances for the actor are disposed first, so callers do not need to remember to stop them
 * before signing out, switching accounts or finishing account deletion.
 */
export async function clearAccountLocalData({ actor, store, photos }: {
  actor: string;
  store: JournalStore;
  photos?: PhotoCache;
}): Promise<void> {
  const sessions = activeSessions.get(store);
  if (sessions) {
    for (const session of [...sessions]) {
      if (session.actor === actor) session.dispose();
    }
  }
  let firstError: unknown;
  try {
    await removeActorFrom(store, actor);
  } catch (error) {
    firstError = error;
  }
  if (photos) {
    try {
      await photos.clearActor(actor);
    } catch (error) {
      if (firstError === undefined) firstError = error;
    }
  }
  if (firstError !== undefined) throw firstError;
}

export function offlineData(options: OfflineOptions) {
  const scope = JSON.stringify([options.actor, options.household]);
  const now = options.now ?? Date.now;
  const inflight = new SingleFlight();
  let running: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watching = false;
  let unsubscribeWatching: (() => void) | undefined;
  let disposed = false;
  let listEpoch = 0;
  let tonightEpoch = 0;
  function notifyListChange() {
    try { options.onListChange?.(); } catch { /* A UI listener cannot break committed journal writes. */ }
  }

  if (options.photos?.setProtectedProvider) {
    options.photos.setProtectedProvider(async () => {
      const current = await options.store.read(scope, ['queue', 'receipts', 'history']);
      return current ? protectedPhotoUris(current.journal) : [];
    });
  }

  function sessionIsCurrent(): boolean {
    if (disposed) return false;
    if (!options.sessionActor) return true;
    return options.sessionActor() === options.actor;
  }

  function owns(entry: Entry): boolean {
    return (!entry.actor || entry.actor === options.actor)
      && (!entry.household || entry.household === options.household);
  }

  function assertSession(): void {
    if (!sessionIsCurrent()) throw new SyncFailure('rejected', 'This offline session has ended.');
  }

  async function read(sections?: JournalSection[]) {
    assertSession();
    const row = await options.store.read(scope, sections);
    assertSession();
    return row ?? { version: 0, journal: empty() };
  }

  async function update<T>(
    operation: (journal: Journal) => T,
    sections?: JournalSection[],
    writes = sections,
  ): Promise<T> {
    assertSession();
    for (let attempt = 0; attempt < 20; attempt++) {
      const { version, journal } = await read(sections);
      assertSession();
      const result = operation(journal);
      assertSession();
      if (await options.store.write(scope, version, journal, writes)) return result;
    }
    throw new Error('Could not save an offline change. Try again.');
  }

  function upsertItem(journal: Journal, received: VersionedItem) {
    if (!journal.list) return;
    const index = journal.list.findIndex((entry) => entry.item.id === received.item.id);
    if (index >= 0) journal.list[index] = received;
    else journal.list = [...journal.list, received];
  }

  function replaceItem(journal: Journal, received: VersionedItem) {
    const current = journal.list ?? [];
    const position = current.findIndex((entry) => entry.item.id === received.item.id);
    if (position < 0) current.push(received);
    else current[position] = received;
    journal.list = current;
  }

  function removeCachedItem(journal: Journal, itemId: string) {
    if (!journal.list) return;
    journal.list = journal.list.filter((entry) => entry.item.id !== itemId);
  }

  /** After an add is confirmed, later queued operations target the real row and revision. */
  function remapQueuedItem(queue: Entry[], optimisticId: string, received: VersionedItem) {
    for (const queued of queue) {
      if (queued.kind === 'tick') {
        if (queued.item === optimisticId) {
          queued.item = received.item.id;
          queued.expectedRevision = received.revision;
        }
      } else if (queued.kind === 'list-undo') {
        if (queued.itemId === optimisticId) queued.itemId = received.item.id;
        if (queued.optimistic && queued.optimistic.id === optimisticId) {
          queued.optimistic = { ...queued.optimistic, id: received.item.id };
        }
      } else if (queued.kind === 'list-edit') {
        if (queued.itemId === optimisticId) queued.itemId = received.item.id;
        if (queued.optimistic.id === optimisticId) queued.optimistic = { ...queued.optimistic, id: received.item.id };
      } else if (queued.kind === 'list-add' && queued.optimistic.id === optimisticId) {
        queued.optimistic = { ...queued.optimistic, id: received.item.id };
        if (queued.targetId === optimisticId) queued.targetId = received.item.id;
      }
    }
  }

  function entryItemKeys(entry: Entry): string[] {
    if (entry.kind === 'cook' || entry.kind === 'add') return [];
    if (entry.kind === 'tick') return [entry.item];
    if (entry.kind === 'list-add') {
      return entry.targetId && entry.targetId !== entry.optimistic.id
        ? [entry.optimistic.id, entry.targetId]
        : [entry.optimistic.id];
    }
    return [entry.itemId];
  }

  function* readyEntries(queue: Entry[]) {
    const pendingKeys = new Set<string>();
    for (const entry of queue) {
      const keys = entryItemKeys(entry);
      const dependsOnEarlier = keys.some((key) => pendingKeys.has(key));
      for (const key of keys) pendingKeys.add(key);
      if (dependsOnEarlier) continue;
      if (!entry.blocked && owns(entry)) yield entry;
    }
  }

  async function sync() {
    while (sessionIsCurrent() && options.online()) {
      const current = (await read(['queue'])).journal;
      if (!sessionIsCurrent()) return;
      let selected: Entry | undefined;
      const deadline = now();
      for (const candidate of readyEntries(current.queue)) {
        if (candidate.retryAt <= deadline) {
          selected = candidate;
          break;
        }
      }
      const entry = selected;
      if (!entry) return;
      try {
        if (entry.kind === 'cook') {
          const id = await options.remote.saveCook(entry.cook, entry.id);
          if (!sessionIsCurrent()) return;
          await update((journal) => {
            journal.receipts[entry.id] = { ...entry.cook, id };
            journal.queue = journal.queue.filter((queued) => queued.id !== entry.id);
          }, ['queue', 'receipts']);
        } else if (entry.kind === 'add') {
          if (!options.remote.add) throw new SyncFailure('rejected', 'Manual list additions are unavailable.');
          const received = await options.remote.add(entry.input, entry.id);
          if (!sessionIsCurrent()) return;
          listEpoch++;
          await update((journal) => {
            replaceItem(journal, received);
            journal.listAddReceipts = setBounded(journal.listAddReceipts, entry.id,
              { id: received.item.id, input: entry.input }, 100);
            journal.queue = journal.queue.filter((queued) => queued.id !== entry.id);
          }, ['queue', 'list', 'listAddReceipts']);
          notifyListChange();
        } else if (entry.kind === 'tick') {
          const revision = await options.remote.tick(entry.item, entry.ticked, entry.expectedRevision, entry.id);
          if (!sessionIsCurrent()) return;
          listEpoch++;
          await update((journal) => {
            replaceItem(journal, revision);
            journal.queue = journal.queue.filter((queued) => queued.id !== entry.id);
            const next = journal.queue.find((queued) => queued.kind === 'tick' && queued.item === entry.item);
            if (next?.kind === 'tick') next.expectedRevision = revision.revision;
          }, ['queue', 'list']);
          notifyListChange();
        } else if (entry.kind === 'list-add') {
          if (!options.remote.addItem) {
            throw new SyncFailure('rejected', 'This offline session cannot add list items.');
          }
          const revision = await options.remote.addItem(entry.input, entry.id);
          if (!sessionIsCurrent()) return;
          listEpoch++;
          await update((journal) => {
            upsertItem(journal, revision);
            journal.queue = journal.queue.filter((queued) => queued.id !== entry.id);
            remapQueuedItem(journal.queue, entry.optimistic.id, revision);
          }, ['queue', 'list']);
          notifyListChange();
        } else if (entry.kind === 'list-undo') {
          if (!options.remote.undoAdd) {
            throw new SyncFailure('rejected', 'This offline session cannot undo list items.');
          }
          const revision = await options.remote.undoAdd(
            entry.itemId, entry.addMutationId, entry.restoreTicked,
          );
          if (!sessionIsCurrent()) return;
          listEpoch++;
          await update((journal) => {
            if (revision) upsertItem(journal, revision);
            else removeCachedItem(journal, entry.itemId);
            journal.queue = journal.queue.filter((queued) => queued.id !== entry.id);
          }, ['queue', 'list']);
          notifyListChange();
        } else {
          if (!options.remote.setAmount) {
            throw new SyncFailure('rejected', 'This offline session cannot edit list amounts.');
          }
          const revision = await options.remote.setAmount(
            entry.itemId, entry.quantity, entry.unit, entry.estimated, entry.id,
          );
          if (!sessionIsCurrent()) return;
          listEpoch++;
          await update((journal) => {
            upsertItem(journal, revision);
            journal.queue = journal.queue.filter((queued) => queued.id !== entry.id);
          }, ['queue', 'list']);
          notifyListChange();
        }
      } catch (error) {
        if (!sessionIsCurrent()) return;
        await update((journal) => {
          const queued = journal.queue.find((item) => item.id === entry.id);
          if (!queued) return;
          if (error instanceof SyncFailure && error.kind !== 'retry') {
            queued.blocked = error.kind;
          } else {
            queued.attempts++;
            queued.retryAt = now() + Math.min(60_000, 1000 * 2 ** Math.min(queued.attempts - 1, 6));
          }
        }, ['queue']);
        if (entry.kind !== 'cook' && error instanceof SyncFailure && error.kind !== 'retry') notifyListChange();
      }
    }
  }

  function flush(): Promise<void> {
    if (!sessionIsCurrent()) return Promise.resolve();
    running ??= sync().finally(() => { running = undefined; });
    return running;
  }

  function kick() {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (!sessionIsCurrent() || !options.online()) return;
    void flush().then(async () => {
      if (disposed || !watching || !sessionIsCurrent() || !options.online()) return;
      const { queue } = (await read(['queue'])).journal;
      let nextRetry = Infinity;
      for (const entry of readyEntries(queue)) nextRetry = Math.min(nextRetry, entry.retryAt);
      if (Number.isFinite(nextRetry)) {
        timer = setTimeout(() => {
          timer = undefined;
          kick();
        }, Math.max(25, nextRetry - now()));
      }
    }).catch(() => {
      // Persistence errors leave queued writes intact. Reconnect or resume can retry.
    });
  }

  async function cached<T>(key: string, section: JournalSection, load: () => Promise<T>,
    get: (journal: Journal) => T | undefined, put: (journal: Journal, value: T) => void): Promise<T> {
    assertSession();
    return await inflight.run(key, async () => {
      if (options.online()) {
        try {
          const fresh = await load();
          await update((journal) => put(journal, fresh), [section]);
          return fresh;
        } catch (error) {
          if (!isRetryable(error)) throw error;
        }
      }
      const value = get((await read([section])).journal);
      if (value === undefined) throw new SyncFailure('retry', 'This has not been saved for offline use.');
      return value;
    });
  }

  async function catalog(query = ''): Promise<CachedDishSummary[]> {
    assertSession();
    const needle = query.trim().toLowerCase();
    return await inflight.run(`catalog:${needle}`, async () => {
      if (options.online() && typeof options.api.dishes === 'function') {
        try {
          const fresh = await options.api.dishes(query);
          await update((journal) => {
            if (needle === '') {
              journal.catalog = fresh;
            } else {
              const existing = new Map((journal.catalog ?? []).map((entry) => [entry.dish.id, entry]));
              for (const entry of fresh) existing.set(entry.dish.id, entry);
              journal.catalog = [...existing.values()];
            }
          }, ['catalog']);
          return fresh;
        } catch (error) {
          if (!isRetryable(error)) throw error;
        }
      }
      const cachedCatalog = (await read(['catalog'])).journal.catalog;
      if (!cachedCatalog) throw new SyncFailure('retry', 'The cookbook has not been saved for offline use.');
      if (needle === '') return cachedCatalog;
      return cachedCatalog.filter(({ dish }) => dish.name.toLowerCase().includes(needle));
    });
  }

  function tonightCacheKey(input: TonightInput): string {
    const eaters = Array.isArray(input?.eaterIds) ? [...input.eaterIds].sort() : [];
    const exclude = Array.isArray(input?.exclude) ? [...input.exclude].sort() : [];
    return JSON.stringify([eaters, input?.mode ?? '', exclude]);
  }

  async function loadVersions(dishId: string): Promise<Version[]> {
    if (typeof options.api.versions === 'function') {
      return await cached(`versions:${dishId}`, 'versions', () => options.api.versions!(dishId),
        (journal) => journal.versions?.[dishId],
        (journal, list) => {
          journal.versions = setBounded(journal.versions, dishId, list, MAX_CACHED_VERSION_LISTS);
        });
    }
    throw new SyncFailure('retry', 'Recipe history is unavailable offline.');
  }

  async function loadTonight(input: TonightInput): Promise<TonightPick> {
    assertSession();
    const key = tonightCacheKey(input);
    const epoch = tonightEpoch;
    return await inflight.run(`tonight:${epoch}:${key}`, async () => {
      if (options.online()) {
        try {
          const fresh = await options.api.tonight(input);
          if (epoch !== tonightEpoch) throw new SyncFailure('rejected', 'Tonight changed. Refresh the pick.');
          await update((journal) => {
            if (epoch !== tonightEpoch) throw new SyncFailure('rejected', 'Tonight changed. Refresh the pick.');
            const cache = journal.tonight ?? {};
            cache[key] = fresh;
            const keys = Object.keys(cache);
            if (keys.length > 20) {
              for (const old of keys.slice(0, keys.length - 20)) delete cache[old];
            }
            journal.tonight = cache;
          }, ['tonight']);
          if (epoch !== tonightEpoch) throw new SyncFailure('rejected', 'Tonight changed. Refresh the pick.');
          return fresh;
        } catch (error) {
          if (!isRetryable(error)) throw error;
        }
      }
      const cachedPick = (await read(['tonight'])).journal.tonight?.[key];
      if (epoch !== tonightEpoch) throw new SyncFailure('rejected', 'Tonight changed. Refresh the pick.');
      if (!cachedPick) throw new SyncFailure('retry', 'Tonight has not been saved for offline use.');
      return cachedPick;
    });
  }

  const api: OfflineApi & { addListItem(input: AddListItemInput): Promise<string> } = {
    ...options.api,
    addListItem,
    async getDish(id) {
      return await cached(`dish:${id}`, 'dishes', () => options.api.getDish(id), (journal) => journal.dishes[id],
        (journal, dish) => {
          journal.dishes = setBounded(journal.dishes, id, dish, MAX_CACHED_DISHES);
        });
    },
    async searchDishes(query) {
      if (typeof options.api.dishes === 'function') {
        return (await catalog(query)).map((entry) => entry.dish);
      }
      return options.api.searchDishes(query);
    },
    async people() {
      return await cached('people', 'people', () => options.api.people(), (journal) => journal.people,
        (journal, people) => { journal.people = people; });
    },
    async savePerson(person: SavePersonInput) {
      assertSession();
      const saved = await options.api.savePerson(person);
      tonightEpoch++;
      await update((journal) => {
        // A previous pick may now clash with a newly saved allergy.
        journal.tonight = {};
        if (!journal.people) return;
        const index = journal.people.findIndex((entry) => entry.id === saved.id);
        if (index >= 0) journal.people[index] = saved;
        else journal.people.push(saved);
      }, ['people', 'tonight']);
      return saved;
    },
    async tonight(input) {
      return await loadTonight(input);
    },
    async acceptProposal(id, edits) {
      assertSession();
      const version = await options.api.acceptProposal(id, edits);
      await invalidateRecipe(version.dishId);
      return version;
    },
    async saveCook(cook) {
      assertSession();
      const id = options.newId();
      let queued = cook;
      let releasePhoto: (() => void) | undefined;
      if (cook.photoUrl && options.photos) {
        let photoUrl: string;
        try {
          photoUrl = await options.photos.persist(cook.photoUrl, id);
        } catch (error) {
          if (error instanceof SyncFailure) throw error;
          throw new SyncFailure('retry',
            error instanceof Error ? error.message : 'The photo could not be saved on this phone.');
        }
        releasePhoto = options.photos.retain?.(photoUrl);
        queued = { ...cook, photoUrl };
      }
      try {
        await update((journal) => {
          journal.queue.push({
            kind: 'cook', id, actor: options.actor, household: options.household,
            cook: queued, attempts: 0, retryAt: 0,
          });
        }, ['queue']);
      } finally {
        releasePhoto?.();
      }
      kick();
      return id;
    },
    async cooks(month) {
      assertSession();
      const server = await inflight.run(`cooks:${month}`, async () => {
        if (options.online()) {
          try {
            const fetched = await options.api.cooks(month);
            await update((journal) => {
              journal.history = setBounded(journal.history, month, fetched, MAX_CACHED_HISTORY_MONTHS);
            }, ['history']);
            return fetched;
          } catch (error) {
            if (!isRetryable(error)) throw error;
          }
        }
        return (await read(['history'])).journal.history[month] ?? [];
      });
      const { journal } = await read(['queue', 'receipts']);
      const posted = Object.values(journal.receipts).filter((cook) => cook.cookedAt.startsWith(month));
      const pending = journal.queue.flatMap((entry) => entry.kind === 'cook' && owns(entry)
        && entry.cook.cookedAt.startsWith(month) ? [{ ...entry.cook, id: entry.id }] : []);
      const unique = new Map([...posted, ...server, ...pending].map((cook) => [cook.id, cook]));
      return [...unique.values()].sort((a, b) => Date.parse(b.cookedAt) - Date.parse(a.cookedAt));
    },
    async propose({ cookId, feedback, mutationId }) {
      const { journal } = await read(['queue', 'receipts']);
      if (journal.queue.some((entry) => entry.kind === 'cook' && entry.id === cookId)) {
        throw new SyncFailure('retry', 'Save this cook online before asking for changes.');
      }
      return options.api.propose({
        cookId: journal.receipts[cookId]?.id ?? cookId,
        feedback,
        ...(mutationId ? { mutationId } : {}),
      });
    },
    async list() {
      assertSession();
      const epoch = listEpoch;
      let entries = await inflight.run('list:' + epoch, async () => {
        if (options.online()) {
          try {
            const fresh = await options.remote.list();
            await update((journal) => {
              if (epoch === listEpoch) journal.list = fresh;
            }, ['list']);
            if (epoch === listEpoch) return fresh;
          } catch (error) {
            if (!isRetryable(error)) throw error;
          }
        }
        return (await read(['list'])).journal.list;
      });
      let { journal } = await read(['queue']);
      if (epoch !== listEpoch) {
        ({ journal } = await read(['queue', 'list']));
        entries = journal.list;
      }
      const pending = new Map(journal.queue.flatMap((entry) => entry.kind === 'tick' && owns(entry) && !entry.blocked
        ? [[entry.item, entry.ticked] as const] : []));
      let items: ListItem[] = (entries ?? []).map(({ item }) => ({ ...item }));
      let hasPendingListOp = false;
      const replaceOrPush = (item: ListItem) => {
        const index = items.findIndex((existing) => existing.id === item.id);
        if (index >= 0) items[index] = item;
        else items.push(item);
      };
      for (const entry of journal.queue) {
        if (!owns(entry) || entry.blocked) continue;
        if (entry.kind === 'list-add') {
          hasPendingListOp = true;
          const targetId = entry.targetId ?? entry.optimistic.id;
          const existing = items.find((item) => item.id === targetId || item.id === entry.optimistic.id);
          replaceOrPush({ ...entry.optimistic, id: existing?.id ?? targetId });
        } else if (entry.kind === 'list-edit') {
          hasPendingListOp = true;
          replaceOrPush({ ...entry.optimistic, id: entry.itemId });
        } else if (entry.kind === 'list-undo') {
          hasPendingListOp = true;
          if (entry.optimistic) replaceOrPush({ ...entry.optimistic, id: entry.itemId });
          else items = items.filter((item) => item.id !== entry.itemId);
        }
      }
      // Pending additions get a provisional id, not a fabricated server id/aisle/merged amount.
      // Once acknowledged the real server snapshot atomically replaces the pending row.
      const additions: ListItem[] = journal.queue.flatMap((entry) => {
        if (entry.kind !== 'add' || !owns(entry) || entry.blocked) return [];
        const amount = parseListItemAmount(entry.input.amount);
        return [{
          id: entry.id,
          name: entry.input.name,
          amount: amount.quantity === null ? (amount.unit === 'to_taste' ? 'to taste' : 'a bit') : entry.input.amount ?? '',
          aisle: 'Other',
          forDishes: [],
          probablyHave: entry.input.probablyHave === true,
          ticked: false,
        }];
      });
      if (entries === undefined && additions.length === 0 && !hasPendingListOp) {
        throw new SyncFailure('retry', 'This has not been saved for offline use.');
      }
      const merged = items.map((item) => ({ ...item, ticked: pending.get(item.id) ?? item.ticked }));
      return [...merged, ...additions];
    },

    async tickItem(item, ticked) {
      const id = options.newId();
      await update((journal) => {
        if (journal.queue.some((entry) => entry.kind === 'add' && owns(entry) && entry.id === item)) {
          throw new SyncFailure('retry', 'This item is waiting to sync before it can be checked.');
        }
        const current = journal.list?.find((entry) => entry.item.id === item);
        let expectedRevision = current?.revision ?? '';
        if (!current) {
          const pendingAdd = journal.queue.find((entry) =>
            entry.kind === 'list-add' && owns(entry) && !entry.blocked
            && (entry.optimistic.id === item || entry.targetId === item));
          if (!pendingAdd) {
            throw new SyncFailure('rejected', 'This item has not been saved for offline use.');
          }
          expectedRevision = '';
        }
        journal.queue.push({
          kind: 'tick', id, item, ticked, expectedRevision,
          actor: options.actor, household: options.household, attempts: 0, retryAt: 0,
        });
      }, ['queue', 'list'], ['queue']);
      notifyListChange();
      kick();
    },
    async addItem(input: OfflineAddItemInput): Promise<ListItem> {
      assertSession();
      const mutationId = input.mutationId ?? options.newId();
      const id = input.targetId ?? input.optimistic.id ?? 'pending:' + mutationId;
      const optimistic: ListItem = {
        id,
        name: input.optimistic.name,
        amount: input.optimistic.amount,
        aisle: input.optimistic.aisle,
        forDishes: [...(input.optimistic.forDishes ?? [])],
        probablyHave: input.optimistic.probablyHave === true,
        ticked: input.optimistic.ticked === true,
        ...(input.optimistic.tickedByName ? { tickedByName: input.optimistic.tickedByName } : {}),
      };
      await update((journal) => {
        journal.queue.push({
          kind: 'list-add',
          id: mutationId,
          input: {
            ...input.input,
            ...(input.input.matchNames ? { matchNames: [...input.input.matchNames] } : {}),
          },
          optimistic,
          ...(input.targetId ? { targetId: input.targetId } : {}),
          actor: options.actor,
          household: options.household,
          attempts: 0,
          retryAt: 0,
        });
      }, ['queue']);
      notifyListChange();
      kick();
      return optimistic;
    },
    async undoItemAdd(input: OfflineUndoItemAddInput): Promise<void> {
      assertSession();
      const id = options.newId();
      await update((journal) => {
        journal.queue.push({
          kind: 'list-undo',
          id,
          itemId: input.itemId,
          addMutationId: input.addMutationId,
          restoreTicked: input.restoreTicked === true,
          optimistic: input.optimistic ? { ...input.optimistic } : null,
          actor: options.actor,
          household: options.household,
          attempts: 0,
          retryAt: 0,
        });
      }, ['queue']);
      notifyListChange();
      kick();
    },
    async setItemAmount(input: OfflineSetItemAmountInput): Promise<void> {
      assertSession();
      const id = options.newId();
      await update((journal) => {
        journal.queue.push({
          kind: 'list-edit',
          id,
          itemId: input.itemId,
          quantity: input.quantity,
          unit: input.unit,
          estimated: input.estimated === true,
          optimistic: { ...input.optimistic, id: input.itemId },
          actor: options.actor,
          household: options.household,
          attempts: 0,
          retryAt: 0,
        });
      }, ['queue']);
      notifyListChange();
      kick();
    },
  };

  async function addListItem(raw: AddListItemInput): Promise<string> {
    if (!sessionIsCurrent()) throw new SyncFailure('rejected', 'This offline session has ended.');
    if (!options.remote.add) throw new SyncFailure('rejected', 'Manual list additions are unavailable.');
    const { mutationId, ...input } = normalizeListItemInput(raw);
    const id = mutationId ?? options.newId();
    const immediate = await update((journal) => {
      const receipt = journal.listAddReceipts?.[id];
      const queued = journal.queue.find((entry) => entry.id === id);
      const previous = receipt?.input ?? (queued?.kind === 'add' && owns(queued) ? queued.input : undefined);
      if (receipt || queued) {
        if (!previous || JSON.stringify(previous) !== JSON.stringify(input)) {
          throw new SyncFailure('conflict', 'This list addition was already requested with different data.');
        }
        if (queued?.blocked) throw new SyncFailure(queued.blocked, 'This addition could not be synced.');
        return receipt?.id;
      }
      journal.queue.push({
        kind: 'add', id, input, actor: options.actor, household: options.household, attempts: 0, retryAt: 0,
      });
      return undefined;
    }, ['queue', 'listAddReceipts'], ['queue']);
    if (immediate) return immediate;
    notifyListChange();
    kick();
    if (options.online()) {
      await flush();
      const { journal } = await read(['queue', 'listAddReceipts']);
      const queued = journal.queue.find((entry) => entry.id === id && owns(entry));
      if (queued?.blocked) throw new SyncFailure(queued.blocked, 'This addition could not be synced.');
      return journal.listAddReceipts?.[id]?.id ?? id;
    }
    return id;
  }

  async function discardBlockedListAdd(id: string): Promise<void> {
    if (!sessionIsCurrent()) throw new SyncFailure('rejected', 'This offline session has ended.');
    await update((journal) => {
      const entry = journal.queue.find((queued) => queued.id === id && owns(queued));
      if (entry?.kind !== 'add' || !entry.blocked) {
        throw new SyncFailure('rejected', 'Only a blocked addition can be discarded.');
      }
      journal.queue = journal.queue.filter((queued) => queued.id !== id);
    }, ['queue']);
    notifyListChange();
  }

  async function invalidateRecipe(dishId: string): Promise<void> {
    tonightEpoch++;
    await update((journal) => {
      delete journal.dishes[dishId];
      if (journal.versions) delete journal.versions[dishId];
      journal.tonight = {};
    }, ['tonight', 'dishes', 'versions']);
  }

  async function invalidatePerson(personId: string): Promise<void> {
    tonightEpoch++;
    await update((journal) => {
      if (journal.people) journal.people = journal.people.filter((person) => person.id !== personId);
      journal.tonight = {};
    }, ['people', 'tonight']);
  }

  function stopWatching() {
    watching = false;
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (unsubscribeWatching) {
      const unsubscribe = unsubscribeWatching;
      unsubscribeWatching = undefined;
      try {
        unsubscribe();
      } catch {
        // Subscription cleanup is best effort.
      }
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopWatching();
    options.photos?.setProtectedProvider?.(null);
    inflight.clear();
    unregisterSession(options.store, session);
  }

  const session: ActiveSession = {
    actor: options.actor,
    household: options.household,
    dispose() {
      dispose();
    },
  };

  async function clearLocalData(): Promise<void> {
    const sessions = activeSessions.get(options.store);
    if (sessions) {
      for (const active of [...sessions]) {
        if (active.actor === options.actor && active.household === options.household) active.dispose();
      }
    }
    let firstError: unknown;
    try {
      await removeScopeFrom(options.store, scope);
    } catch (error) {
      firstError = error;
    }
    if (options.photos) {
      try {
        await options.photos.clear();
      } catch (error) {
        if (firstError === undefined) firstError = error;
      }
    }
    if (firstError !== undefined) throw firstError;
  }

  registerSession(options.store, session);

  return {
    api,
    dishes: catalog,
    versions: loadVersions,
    addListItem,
    discardBlockedListAdd,
    invalidateRecipe,
    invalidatePerson,
    flush,
    start(subscribe: (wake: () => void) => () => void) {
      if (disposed) throw new Error('This offline session has ended.');
      if (watching) throw new Error('Offline sync is already started.');
      watching = true;
      const unsubscribe = subscribe(() => {
        if (sessionIsCurrent()) kick();
      });
      unsubscribeWatching = unsubscribe;
      kick();
      return () => {
        if (watching) stopWatching();
      };
    },
    pending: async () => sessionIsCurrent() ? (await read(['queue'])).journal.queue.filter(owns) : [],
    async resolveTick(id: string, resolution: 'use-server' | 'retry') {
      if (!sessionIsCurrent()) throw new SyncFailure('retry', 'This offline session has ended.');
      const fresh = await options.remote.list();
      if (!sessionIsCurrent()) throw new SyncFailure('retry', 'This offline session has ended.');
      await update((journal) => {
        const entry = journal.queue.find((queued) => queued.id === id && owns(queued));
        if (entry?.kind !== 'tick' || !entry.blocked) throw new Error('This list update has no pending conflict.');
        journal.list = fresh;
        const current = fresh.find(({ item }) => item.id === entry.item);
        const newer = journal.queue.filter((queued): queued is Extract<Entry, { kind: 'tick' }> =>
          queued.kind === 'tick' && owns(queued) && queued.item === entry.item);
        journal.queue = journal.queue.filter((queued) => queued.kind !== 'tick' || queued.item !== entry.item);
        if (resolution === 'retry' && current) {
          const latest = newer.at(-1);
          if (latest) {
            journal.queue.push({ ...latest, id: options.newId(), expectedRevision: current.revision,
              actor: latest.actor ?? options.actor,
              household: latest.household ?? options.household,
              blocked: undefined, attempts: 0, retryAt: 0 });
          }
        }
      }, ['queue', 'list']);
      notifyListChange();
      kick();
    },
    dispose,
    clearLocalData,
    /** Compatibility alias for clearing the current household scope. */
    clear: clearLocalData,
    /** Clears every scope and cached photo for this actor (logout / account deletion). */
    async clearAll() {
      await clearAccountLocalData({ actor: options.actor, store: options.store, photos: options.photos });
    },
  };
}
