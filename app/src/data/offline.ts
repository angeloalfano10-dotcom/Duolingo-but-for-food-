import type { Api, Cook, DishWithVersion, ListItem, SaveCookInput } from '../../../packages/shared/src/types.ts';
import { DataError } from './errors.ts';

type Entry = {
  id: string;
  attempts: number;
  retryAt: number;
  blocked?: 'conflict' | 'rejected';
} & (
  | { kind: 'cook'; cook: SaveCookInput }
  | { kind: 'tick'; item: string; ticked: boolean; expectedRevision: string }
);

export type VersionedItem = { item: ListItem; revision: string };
type Journal = {
  queue: Entry[];
  dishes: Record<string, DishWithVersion>;
  history: Record<string, Cook[]>;
  receipts: Record<string, Cook>;
  list?: VersionedItem[];
};

export interface JournalStore {
  read(scope: string): Promise<{ version: number; journal: Journal } | null>;
  write(scope: string, expectedVersion: number, journal: Journal): Promise<boolean>;
  /** Optional server/logout wipe used to remove cached recipes and pending personal data. */
  remove?(scope: string): Promise<void>;
  /** Optional shared-device wipe removing every cached actor/household scope. */
  clearAll?(): Promise<void>;
}

interface SQLite {
  execAsync(sql: string): Promise<void>;
  getFirstAsync<T>(sql: string, ...parameters: string[]): Promise<T | null>;
  runAsync(sql: string, ...parameters: (string | number)[]): Promise<{ changes: number }>;
}

export async function sqliteJournalStore(db: SQLite): Promise<JournalStore> {
  await db.execAsync(`create table if not exists butterthumb_journals (
    scope text primary key, version integer not null, journal text not null
  )`);
  return {
    async read(scope) {
      const row = await db.getFirstAsync<{ version: number; journal: string }>(
        'select version, journal from butterthumb_journals where scope = ?', scope,
      );
      return row && { version: row.version, journal: JSON.parse(row.journal) };
    },
    async write(scope, expectedVersion, journal) {
      const payload = JSON.stringify(journal);
      const result = expectedVersion === 0
        ? await db.runAsync('insert into butterthumb_journals values (?, 1, ?) on conflict do nothing', scope, payload)
        : await db.runAsync(
            'update butterthumb_journals set version = version + 1, journal = ? where scope = ? and version = ?',
            payload, scope, expectedVersion,
          );
      return result.changes === 1;
    },
    async remove(scope) {
      await db.runAsync('delete from butterthumb_journals where scope = ?', scope);
    },
    async clearAll() {
      await db.runAsync('delete from butterthumb_journals');
    },
  };
}

function isRetryable(error: unknown): boolean {
  if (error instanceof SyncFailure) return error.kind === 'retry';
  return error instanceof DataError && (error.code === 'unavailable' || error.code === 'offline');
}

export class SyncFailure extends Error {
  readonly kind: 'retry' | 'conflict' | 'rejected';

  constructor(kind: 'retry' | 'conflict' | 'rejected', message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface OfflineOptions {
  actor: string;
  household: string;
  store: JournalStore;
  api: Api;
  online(): boolean;
  newId(): string;
  now?: () => number;
  remote: {
    saveCook(cook: SaveCookInput, mutationId: string): Promise<string>;
    list(): Promise<VersionedItem[]>;
    tick(item: string, ticked: boolean, expectedRevision: string, mutationId: string): Promise<VersionedItem>;
  };
}

const empty = (): Journal => ({ queue: [], dishes: {}, history: {}, receipts: {} });

export function offlineData(options: OfflineOptions) {
  const scope = JSON.stringify([options.actor, options.household]);
  const now = options.now ?? Date.now;
  let running: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watching = false;

  async function read() {
    return await options.store.read(scope) ?? { version: 0, journal: empty() };
  }

  async function update<T>(operation: (journal: Journal) => T): Promise<T> {
    for (let attempt = 0; attempt < 20; attempt++) {
      const { version, journal } = await read();
      const result = operation(journal);
      if (await options.store.write(scope, version, journal)) return result;
    }
    throw new Error('Could not save an offline change. Try again.');
  }

  function replaceItem(journal: Journal, received: VersionedItem) {
    if (!journal.list) return;
    journal.list = journal.list.map((entry) => entry.item.id === received.item.id ? received : entry);
  }

  async function sync() {
    while (options.online()) {
      const current = (await read()).journal;
      const entry = current.queue.find((candidate, index) => !candidate.blocked && candidate.retryAt <= now() &&
        (candidate.kind !== 'tick' || !current.queue.slice(0, index).some(
          (older) => older.kind === 'tick' && older.item === candidate.item,
        )));
      if (!entry) return;
      try {
        if (entry.kind === 'cook') {
          const id = await options.remote.saveCook(entry.cook, entry.id);
          await update((journal) => {
            journal.receipts[entry.id] = { ...entry.cook, id };
            journal.queue = journal.queue.filter((queued) => queued.id !== entry.id);
          });
        } else {
          const revision = await options.remote.tick(entry.item, entry.ticked, entry.expectedRevision, entry.id);
          await update((journal) => {
            replaceItem(journal, revision);
            journal.queue = journal.queue.filter((queued) => queued.id !== entry.id);
            const next = journal.queue.find((queued) => queued.kind === 'tick' && queued.item === entry.item);
            if (next?.kind === 'tick') next.expectedRevision = revision.revision;
          });
        }
      } catch (error) {
        await update((journal) => {
          const queued = journal.queue.find((item) => item.id === entry.id);
          if (!queued) return;
          if (error instanceof SyncFailure && error.kind !== 'retry') {
            queued.blocked = error.kind;
          } else {
            queued.attempts++;
            queued.retryAt = now() + Math.min(60_000, 1000 * 2 ** Math.min(queued.attempts - 1, 6));
          }
        });
      }
    }
  }

  function flush(): Promise<void> {
    running ??= sync().finally(() => { running = undefined; });
    return running;
  }

  function kick() {
    if (timer !== undefined) clearTimeout(timer);
    if (!options.online()) return;
    void flush().then(async () => {
      if (!watching || !options.online()) return;
      const { queue } = (await read()).journal;
      const ready = queue.filter((candidate, index) => !candidate.blocked &&
        (candidate.kind !== 'tick' || !queue.slice(0, index).some(
          (older) => older.kind === 'tick' && older.item === candidate.item,
        )));
      if (ready.length) timer = setTimeout(kick, Math.max(25, Math.min(...ready.map((entry) => entry.retryAt)) - now()));
    }).catch(() => {
      // Persistence errors leave queued writes intact. Reconnect or resume can retry.
    });
  }

  async function cached<T>(load: () => Promise<T>, get: (journal: Journal) => T | undefined,
    put: (journal: Journal, value: T) => void): Promise<T> {
    if (options.online()) {
      try {
        const fresh = await load();
        await update((journal) => put(journal, fresh));
        return fresh;
      } catch (error) {
        if (!isRetryable(error)) throw error;
      }
    }
    const value = get((await read()).journal);
    if (value === undefined) throw new SyncFailure('retry', 'This has not been saved for offline use.');
    return value;
  }

  const api: Api = {
    ...options.api,
    async getDish(id) {
      return cached(() => options.api.getDish(id), (journal) => journal.dishes[id],
        (journal, dish) => { journal.dishes[id] = dish; });
    },
    async saveCook(cook) {
      const id = options.newId();
      await update((journal) => {
        journal.queue.push({ kind: 'cook', id, cook, attempts: 0, retryAt: 0 });
      });
      kick();
      return id;
    },
    async cooks(month) {
      if (options.online()) {
        try {
          const fetched = await options.api.cooks(month);
          await update((journal) => { journal.history[month] = fetched; });
        } catch (error) {
          if (!isRetryable(error)) throw error;
        }
      }
      const { journal } = await read();
      const server = journal.history[month] ?? [];
      const posted = Object.values(journal.receipts).filter((cook) => cook.cookedAt.startsWith(month));
      const pending = journal.queue.flatMap((entry) => entry.kind === 'cook' && entry.cook.cookedAt.startsWith(month)
        ? [{ ...entry.cook, id: entry.id }] : []);
      const unique = new Map([...posted, ...server, ...pending].map((cook) => [cook.id, cook]));
      return [...unique.values()].sort((a, b) => Date.parse(b.cookedAt) - Date.parse(a.cookedAt));
    },
    async propose({ cookId, feedback }) {
      const { journal } = await read();
      if (journal.queue.some((entry) => entry.kind === 'cook' && entry.id === cookId)) {
        throw new SyncFailure('retry', 'Save this cook online before asking for changes.');
      }
      return options.api.propose({ cookId: journal.receipts[cookId]?.id ?? cookId, feedback });
    },
    async list() {
      await cached(() => options.remote.list(), (journal) => journal.list,
        (journal, list) => { journal.list = list; });
      const { journal } = await read();
      const pending = new Map(journal.queue.flatMap((entry) => entry.kind === 'tick' && !entry.blocked
        ? [[entry.item, entry.ticked] as const] : []));
      return (journal.list ?? []).map(({ item }) => ({ ...item, ticked: pending.get(item.id) ?? item.ticked }));
    },
    async tickItem(item, ticked) {
      const id = options.newId();
      await update((journal) => {
        const current = journal.list?.find((entry) => entry.item.id === item);
        if (!current) throw new SyncFailure('rejected', 'This item has not been saved for offline use.');
        journal.queue.push({ kind: 'tick', id, item, ticked, expectedRevision: current.revision, attempts: 0, retryAt: 0 });
      });
      kick();
    },
  };

  return {
    api,
    flush,
    start(subscribe: (wake: () => void) => () => void) {
      if (watching) throw new Error('Offline sync is already started.');
      watching = true;
      const unsubscribe = subscribe(kick);
      kick();
      return () => {
        watching = false;
        if (timer !== undefined) clearTimeout(timer);
        unsubscribe();
      };
    },
    pending: async () => (await read()).journal.queue,
    /** Clears the current actor/household cache and pending queue (logout or account deletion). */
    async clear() {
      if (options.store.remove) {
        await options.store.remove(scope);
        return;
      }
      const { version } = await read();
      await options.store.write(scope, version, empty());
    },
    /** Clears every journal scope stored on this device for a shared-device sign-out. */
    async clearAll() {
      if (options.store.clearAll) {
        await options.store.clearAll();
        return;
      }
      if (options.store.remove) {
        await options.store.remove(scope);
        return;
      }
      throw new DataError('unavailable', 'This journal store cannot be cleared.');
    },
    async resolveTick(id: string, resolution: 'use-server' | 'retry') {
      const fresh = await options.remote.list();
      await update((journal) => {
        const entry = journal.queue.find((queued) => queued.id === id);
        if (entry?.kind !== 'tick' || !entry.blocked) throw new Error('This list update has no pending conflict.');
        journal.list = fresh;
        const current = fresh.find(({ item }) => item.id === entry.item);
        const newer = journal.queue.filter((queued): queued is Extract<Entry, { kind: 'tick' }> => queued.kind === 'tick' && queued.item === entry.item);
        journal.queue = journal.queue.filter((queued) => queued.kind !== 'tick' || queued.item !== entry.item);
        if (resolution === 'retry' && current) {
          const latest = newer.at(-1)!;
          journal.queue.push({ ...latest, id: options.newId(), expectedRevision: current.revision,
            blocked: undefined, attempts: 0, retryAt: 0 });
        }
      });
      kick();
    },
  };
}
