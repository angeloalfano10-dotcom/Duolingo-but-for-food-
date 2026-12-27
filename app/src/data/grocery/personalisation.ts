// Bounded, household-isolated local purchase history for personalised suggestions.
// No network calls, no AI and no personal information: only catalogue ids, names, counters and
// timestamps. Keys include both actor and household so switching households or accounts never
// leaks history between them; clearing helpers remove every scope for an actor.

import { getCatalogueItem } from './catalogue.ts';
import { clampNumber, normalizeTerm } from './normalize.ts';
import type { GroceryHistoryEntry, GroceryItem, GroceryPersonalisationData } from './types.ts';

const KEY_PREFIX = 'butterthumb_grocery_personal_v1';
const MAX_ENTRIES = 120;
const MAX_CUSTOM_CATEGORIES = 80;
const MAX_COUNT = 999;
const DECAY_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export interface KeyValueLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  /** Optional enumeration for clearing every actor scope. */
  key?(index: number): string | null;
  length?: number;
}

const memoryKeys = new Map<string, string>();

function browserStorage(): KeyValueLike | null {
  try {
    const candidate = (globalThis as { localStorage?: KeyValueLike }).localStorage;
    if (
      candidate
      && typeof candidate.getItem === 'function'
      && typeof candidate.setItem === 'function'
      && typeof candidate.removeItem === 'function'
    ) {
      return candidate;
    }
  } catch {
    // Restricted contexts fall back to bounded in-memory storage.
  }
  return null;
}

function makeDefaultStorage(): KeyValueLike {
  const local = browserStorage();
  if (local) return local;
  return {
    getItem: (key) => memoryKeys.get(key) ?? null,
    setItem: (key, value) => { memoryKeys.set(key, value); },
    removeItem: (key) => { memoryKeys.delete(key); },
    key: (index) => [...memoryKeys.keys()][index] ?? null,
    get length() { return memoryKeys.size; },
  };
}

export function personalisationKey(actorId: string, householdId: string): string {
  return `${KEY_PREFIX}:${encodeURIComponent(actorId || 'local')}:${encodeURIComponent(householdId || 'local')}`;
}

interface StoredData extends GroceryPersonalisationData {
  customCategories?: Record<string, string>;
}

function emptyData(): StoredData {
  return { version: 1, entries: [], customCategories: {} };
}

function sanitize(raw: unknown): StoredData {
  if (!raw || typeof raw !== 'object') return emptyData();
  const value = raw as { version?: unknown; entries?: unknown; customCategories?: unknown };
  if (value.version !== 1 || !Array.isArray(value.entries)) return emptyData();
  const entries: GroceryHistoryEntry[] = [];
  for (const candidate of value.entries.slice(0, MAX_ENTRIES)) {
    if (!candidate || typeof candidate !== 'object') continue;
    const entry = candidate as Partial<GroceryHistoryEntry>;
    if (typeof entry.itemId !== 'string' || entry.itemId === '') continue;
    if (typeof entry.name !== 'string' || entry.name.trim() === '') continue;
    entries.push({
      itemId: entry.itemId.slice(0, 120),
      name: entry.name.trim().slice(0, 120),
      count: clampNumber(Number(entry.count) || 0, 0, MAX_COUNT),
      lastAddedAt: clampNumber(Number(entry.lastAddedAt) || 0, 0, Number.MAX_SAFE_INTEGER),
      ...(Number.isFinite(entry.lastTickedAt) ? { lastTickedAt: clampNumber(Number(entry.lastTickedAt), 0, Number.MAX_SAFE_INTEGER) } : {}),
      checkouts: clampNumber(Number(entry.checkouts) || 0, 0, MAX_COUNT),
    });
  }
  const customCategories: Record<string, string> = {};
  if (value.customCategories && typeof value.customCategories === 'object' && !Array.isArray(value.customCategories)) {
    for (const [key, aisle] of Object.entries(value.customCategories as Record<string, unknown>).slice(0, MAX_CUSTOM_CATEGORIES)) {
      if (typeof key === 'string' && typeof aisle === 'string' && key.trim() && aisle.trim()) {
        customCategories[key.slice(0, 120)] = aisle.slice(0, 40);
      }
    }
  }
  return { version: 1, entries, customCategories };
}

export interface PersonalisationStoreOptions {
  actorId: string;
  householdId: string;
  storage?: KeyValueLike;
  now?: () => number;
}

export interface PersonalisationStore {
  readonly key: string;
  snapshot(): GroceryPersonalisationData;
  customCategories(): Record<string, string>;
  recordAdd(item: { itemId: string; name: string }, quantity?: number | null): void;
  recordChecked(itemId: string): void;
  setCustomCategory(name: string, aisle: string): void;
  boosts(): Map<string, number>;
  /** Returns the top items from purchase history, most relevant first. */
  historySuggestions(limit?: number): GroceryHistoryEntry[];
  clear(): void;
}

export function createPersonalisationStore(options: PersonalisationStoreOptions): PersonalisationStore {
  const storage = options.storage ?? makeDefaultStorage();
  const now = options.now ?? Date.now;
  const key = personalisationKey(options.actorId, options.householdId);
  let cache: StoredData | null = null;

  function load(): StoredData {
    if (cache) return cache;
    try {
      const raw = storage.getItem(key);
      cache = raw ? sanitize(JSON.parse(raw) as unknown) : emptyData();
    } catch {
      cache = emptyData();
    }
    return cache;
  }

  function save(data: StoredData): void {
    cache = data;
    try {
      storage.setItem(key, JSON.stringify(data));
    } catch {
      // Persistence is best-effort; the in-memory cache still powers this session.
    }
  }

  function trim(data: StoredData): StoredData {
    if (data.entries.length > MAX_ENTRIES) {
      const sorted = [...data.entries].sort((a, b) => scoreEntry(b, now()) - scoreEntry(a, now()));
      data.entries = sorted.slice(0, MAX_ENTRIES);
    }
    const categoryKeys = Object.keys(data.customCategories ?? {});
    if (categoryKeys.length > MAX_CUSTOM_CATEGORIES) {
      const keep = categoryKeys.slice(-MAX_CUSTOM_CATEGORIES);
      const next: Record<string, string> = {};
      for (const categoryKey of keep) next[categoryKey] = data.customCategories![categoryKey]!;
      data.customCategories = next;
    }
    return data;
  }

  return {
    key,
    snapshot() {
      const data = load();
      return { version: 1, entries: data.entries.map((entry) => ({ ...entry })) };
    },
    customCategories() {
      return { ...(load().customCategories ?? {}) };
    },
    recordAdd(item, quantity) {
      const cleanId = (item.itemId ?? '').trim();
      const cleanName = (item.name ?? '').trim();
      if (!cleanId || !cleanName) return;
      const data = load();
      const timestamp = now();
      const existing = data.entries.find((entry) => entry.itemId === cleanId);
      const increment = quantity === null || quantity === undefined ? 1 : Math.max(1, Math.min(3, Math.ceil(quantity / 3)));
      if (existing) {
        existing.count = Math.min(MAX_COUNT, existing.count + increment);
        existing.lastAddedAt = timestamp;
        existing.name = cleanName.slice(0, 120);
      } else {
        data.entries.push({
          itemId: cleanId.slice(0, 120),
          name: cleanName.slice(0, 120),
          count: increment,
          lastAddedAt: timestamp,
          checkouts: 0,
        });
      }
      save(trim(data));
    },
    recordChecked(itemId) {
      const data = load();
      const entry = data.entries.find((candidate) => candidate.itemId === itemId);
      if (!entry) return;
      entry.checkouts = Math.min(MAX_COUNT, entry.checkouts + 1);
      entry.lastTickedAt = now();
      save(trim(data));
    },
    setCustomCategory(name, aisle) {
      const normalized = normalizeTerm(name);
      if (!normalized || !aisle.trim()) return;
      const data = load();
      const next = { ...(data.customCategories ?? {}) };
      delete next[normalized];
      next[normalized.slice(0, 120)] = aisle.trim().slice(0, 40);
      data.customCategories = next;
      save(trim(data));
    },
    boosts() {
      const data = load();
      const timestamp = now();
      const boosts = new Map<string, number>();
      for (const entry of data.entries) {
        if (!getCatalogueItem(entry.itemId)) continue;
        // 0..1 relevance from frequency, recency and repeat purchases. The search layer scales
        // this to a bounded bonus far below any match-quality tier.
        const frequency = Math.min(1, entry.count / 10);
        const recency = Math.exp(-Math.max(0, timestamp - entry.lastAddedAt) / DECAY_WINDOW_MS);
        const repeat = Math.min(1, entry.checkouts / 5);
        const score = clampNumber(frequency * 0.45 + recency * 0.4 + repeat * 0.15, 0, 1);
        boosts.set(entry.itemId, score);
      }
      return boosts;
    },
    historySuggestions(limit = 8) {
      const data = load();
      const timestamp = now();
      return [...data.entries]
        .filter((entry) => Boolean(getCatalogueItem(entry.itemId)))
        .sort((a, b) => scoreEntry(b, timestamp) - scoreEntry(a, timestamp))
        .slice(0, Math.max(1, limit))
        .map((entry) => ({ ...entry }));
    },
    clear() {
      cache = emptyData();
      try {
        storage.removeItem(key);
      } catch {
        // Ignore storage removal failures.
      }
    },
  };
}

function scoreEntry(entry: GroceryHistoryEntry, timestamp: number): number {
  const frequency = Math.min(1, entry.count / 8);
  const recency = Math.exp(-Math.max(0, timestamp - entry.lastAddedAt) / DECAY_WINDOW_MS);
  const repeat = Math.min(1, entry.checkouts / 4);
  return frequency * 0.5 + recency * 0.35 + repeat * 0.15;
}

/** Clears every household scope for an actor (sign-out or account deletion). */
export function clearGroceryPersonalisationActor(actorId: string, storage?: KeyValueLike): void {
  const prefix = `${KEY_PREFIX}:${encodeURIComponent(actorId || 'local')}:`;
  const target = storage ?? makeDefaultStorage();
  try {
    if (typeof target.key === 'function' && typeof target.length === 'number') {
      const keys: string[] = [];
      for (let index = 0; index < target.length; index += 1) {
        const key = target.key(index);
        if (key && key.startsWith(prefix)) keys.push(key);
      }
      for (const key of keys) target.removeItem(key);
    }
  } catch {
    // Best effort.
  }
  // Memory fallback as well when the browser/device storage is a separate implementation.
  for (const key of [...memoryKeys.keys()]) {
    if (key.startsWith(prefix)) memoryKeys.delete(key);
  }
}

/** Clears one household's history for an actor. */
export function clearGroceryPersonalisationHousehold(
  actorId: string,
  householdId: string,
  storage?: KeyValueLike,
): void {
  const key = personalisationKey(actorId, householdId);
  const target = storage ?? makeDefaultStorage();
  try {
    target.removeItem(key);
  } catch {
    // Best effort.
  }
  memoryKeys.delete(key);
}

/** Curated household staples shown before a household has history. */
export function defaultStapleIds(): string[] {
  return [
    'grocery:milk', 'grocery:egg', 'grocery:bread', 'grocery:banana', 'grocery:apple',
    'grocery:tomato', 'grocery:onion', 'grocery:potato', 'grocery:chicken-breast',
    'grocery:pasta', 'grocery:rice', 'grocery:olive-oil', 'grocery:butter', 'grocery:cheese',
    'grocery:yoghurt', 'grocery:coffee', 'grocery:tea', 'grocery:toilet-roll', 'grocery:kitchen-roll',
    'grocery:washing-up-liquid', 'grocery:carrot', 'grocery:garlic', 'grocery:lemon',
    'grocery:canned-chopped-tomatoes', 'grocery:frozen-peas', 'grocery:baked-beans',
  ];
}

export function catalogueItemForEntry(entry: GroceryHistoryEntry): GroceryItem | undefined {
  return getCatalogueItem(entry.itemId);
}
