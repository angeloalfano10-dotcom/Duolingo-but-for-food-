export const STORAGE_KEY = 'butterthumb_state_v1';

export type BackendSyncStatus = 'local-only' | 'ready';

export interface BackendSyncInfo {
  status: BackendSyncStatus;
  label: string;
}

interface KeyValueStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

const memoryFallback = new Map<string, string>();

function getStorage(): KeyValueStorage | null {
  try {
    const candidate = (globalThis as { localStorage?: KeyValueStorage }).localStorage;
    if (
      candidate &&
      typeof candidate.getItem === 'function' &&
      typeof candidate.setItem === 'function' &&
      typeof candidate.removeItem === 'function'
    ) {
      return candidate;
    }
  } catch {
    // Accessing localStorage can throw in restricted contexts.
  }
  return null;
}

export function loadPersistedState<T>(fallback: T): T {
  try {
    const storage = getStorage();
    const raw = storage ? storage.getItem(STORAGE_KEY) : memoryFallback.get(STORAGE_KEY) ?? null;
    if (!raw) return fallback;

    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return fallback;

    return { ...fallback, ...(parsed as Partial<T>) };
  } catch {
    return fallback;
  }
}

export function savePersistedState<T>(state: T): boolean {
  try {
    const serialized = JSON.stringify(state);
    const storage = getStorage();
    if (storage) {
      storage.setItem(STORAGE_KEY, serialized);
    } else {
      memoryFallback.set(STORAGE_KEY, serialized);
    }
    return true;
  } catch {
    return false;
  }
}

export function clearPersistedState(): void {
  try {
    const storage = getStorage();
    if (storage) {
      storage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage cleanup errors.
  }
  memoryFallback.delete(STORAGE_KEY);
}

/**
 * Reports whether the app is running purely on local device state or has
 * Supabase environment configuration ready for cloud sync.
 */
export function getBackendSyncStatus(): BackendSyncInfo {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env;
  const supabaseUrl = env?.EXPO_PUBLIC_SUPABASE_URL?.trim();

  if (supabaseUrl && supabaseUrl.length > 0) {
    return {
      status: 'ready',
      label: 'Ready to connect Supabase sync.',
    };
  }

  return {
    status: 'local-only',
    label: 'Saved on this device · ready to connect Supabase sync when keys are added.',
  };
}
