// User-scoped local photo storage for C9 offline cooks. Photos are persisted as JPEG files
// under <base>/butterthumb/<actor>/<household>/ so clearing one account removes all of that
// account's cached photos without touching another account on the same device.
// Each household keeps a small manifest of managed photos in LRU order and evicts the least
// recently used unprotected files when configurable count/byte limits are exceeded.
import { decodeBase64Bytes, encodeBase64Bytes } from './photo-wire.ts';

export interface PhotoFileEntry {
  uri: string;
  bytes?: number;
  modifiedAt?: number;
}

export interface PhotoFileAdapter {
  baseDirectory: string;
  makeDirectory(uri: string): Promise<void>;
  copy(sourceUri: string, destinationUri: string): Promise<void>;
  writeBase64(uri: string, base64: string): Promise<void>;
  readBase64(uri: string): Promise<string>;
  delete(uri: string): Promise<void>;
  /** Optional directory listing used to reconcile the manifest and discover stray files. */
  list?(directoryUri: string): Promise<PhotoFileEntry[]>;
  /** Optional file size lookup for copied photos and byte-limit eviction. */
  stat?(uri: string): Promise<PhotoFileEntry | null>;
}

export type ProtectedPhotoProvider = () => Iterable<string> | Promise<Iterable<string>>;

export interface PhotoCache {
  readonly actor: string;
  readonly household: string;
  readonly scopeDirectory: string;
  /** Copies (or converts to JPEG and writes) a selected photo into durable app storage. */
  persist(sourceUri: string, name: string): Promise<string>;
  readBase64(uri: string): Promise<string>;
  /** Removes this actor+household's cached photo files. */
  clear(): Promise<void>;
  /** Removes every cached photo directory belonging to this actor (all households). */
  clearActor(actor?: string): Promise<void>;
  /** Holds a photo in memory/on disk while an upload or active cook is using it. */
  retain?(uri: string): () => void;
  /** Replaces the explicit set of protected URIs (for example pending mutation photos). */
  setProtectedUris?(uris: Iterable<string>): void;
  /** Registers a live source of protected URIs; eviction skips when it cannot be checked. */
  setProtectedProvider?(provider: ProtectedPhotoProvider | null): void;
  /** Runs LRU eviction immediately. */
  prune?(): Promise<void>;
}

/** Legacy expo-file-system module shape (`expo-file-system/legacy`). */
export interface LegacyExpoFileSystem {
  documentDirectory?: string | null;
  makeDirectoryAsync(uri: string, options?: any): Promise<void>;
  copyAsync(options: { from: string; to: string }): Promise<void>;
  readAsStringAsync(uri: string, options?: any): Promise<string>;
  writeAsStringAsync(uri: string, contents: string, options?: any): Promise<void>;
  deleteAsync(uri: string, options?: any): Promise<void>;
  readDirectoryAsync?(uri: string): Promise<string[]>;
  getInfoAsync?(uri: string, options?: any): Promise<{
    exists?: boolean;
    size?: number;
    modificationTime?: number;
  }>;
}

const JPEG_EXTENSION = '.jpg';
const PHOTO_ROOT = 'butterthumb/';
const MANIFEST_NAME = '.photo-cache.json';

export const DEFAULT_PHOTO_CACHE_MAX_FILES = 200;
export const DEFAULT_PHOTO_CACHE_MAX_BYTES = 64 * 1024 * 1024;

function trailingSlash(uri: string): string {
  return uri.endsWith('/') ? uri : uri + '/';
}

function pathPart(value: string): string {
  return encodeURIComponent(value).replace(/\./g, '%2E');
}

function fileName(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '');
  return (cleaned || 'photo').slice(0, 80);
}

function normalizeLimit(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (value === Infinity) return Infinity;
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.floor(value);
}

function base64ByteLength(base64: string): number {
  let symbols = 0;
  let padding = 0;
  for (let index = 0; index < base64.length; index += 1) {
    const code = base64.charCodeAt(index);
    if (code === 9 || code === 10 || code === 13 || code === 32) continue;
    if (code === 61) padding += 1;
    else symbols += 1;
  }
  return Math.max(0, Math.floor((symbols * 6) / 8) - padding);
}

function encodeText(text: string): Uint8Array {
  if (typeof TextEncoder === 'function') return new TextEncoder().encode(text);
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index += 1) {
    bytes[index] = text.charCodeAt(index) & 0xff;
  }
  return bytes;
}

function decodeText(bytes: Uint8Array): string {
  if (typeof TextDecoder === 'function') return new TextDecoder().decode(bytes);
  let text = '';
  for (let index = 0; index < bytes.length; index += 1) {
    text += String.fromCharCode(bytes[index]!);
  }
  return text;
}

/** Adapts Expo's legacy FileSystem module to the adapter `createPhotoCache` needs. */
export function expoPhotoFiles(fs: LegacyExpoFileSystem, baseDirectory?: string | null): PhotoFileAdapter {
  const base = baseDirectory ?? fs.documentDirectory;
  if (!base) throw new Error('No document directory is available for cached photos.');
  const adapter: PhotoFileAdapter = {
    baseDirectory: trailingSlash(base),
    async makeDirectory(uri) {
      await fs.makeDirectoryAsync(uri, { intermediates: true });
    },
    async copy(sourceUri, destinationUri) {
      await fs.copyAsync({ from: sourceUri, to: destinationUri });
    },
    async writeBase64(uri, base64) {
      await fs.writeAsStringAsync(uri, base64, { encoding: 'base64' });
    },
    async readBase64(uri) {
      return await fs.readAsStringAsync(uri, { encoding: 'base64' });
    },
    async delete(uri) {
      await fs.deleteAsync(uri, { idempotent: true });
    },
  };
  if (typeof fs.getInfoAsync === 'function') {
    adapter.stat = async (uri) => {
      try {
        const info = await fs.getInfoAsync!(uri);
        if (!info?.exists) return null;
        return {
          uri,
          ...(typeof info.size === 'number' ? { bytes: info.size } : {}),
          ...(typeof info.modificationTime === 'number' ? { modifiedAt: info.modificationTime } : {}),
        };
      } catch {
        return null;
      }
    };
  }
  if (typeof fs.readDirectoryAsync === 'function') {
    adapter.list = async (directoryUri) => {
      const names = await fs.readDirectoryAsync!(directoryUri);
      const entries: PhotoFileEntry[] = [];
      for (const name of names) {
        const uri = trailingSlash(directoryUri) + name;
        const info = adapter.stat ? await adapter.stat(uri) : null;
        entries.push({ uri, ...(info?.bytes !== undefined ? { bytes: info.bytes } : {}) });
      }
      return entries;
    };
  }
  return adapter;
}

export interface PhotoCacheOptions {
  actor: string;
  household: string;
  files: PhotoFileAdapter;
  /**
   * Optional conversion to base64 JPEG before persistence. Use this to convert HEIC/PNG and
   * bake EXIF orientation into the pixels (C11's upload endpoint strips all metadata).
   * Without it the source bytes are copied unchanged and must already be JPEG.
   */
  toJpeg?: (sourceUri: string) => Promise<string>;
  /** Maximum managed photo files kept in this household scope. Defaults to 200. */
  maxFiles?: number;
  /** Maximum managed photo bytes kept in this household scope. Defaults to 64 MiB. */
  maxBytes?: number;
}

export function createPhotoCache({
  actor,
  household,
  files,
  toJpeg,
  maxFiles: requestedMaxFiles,
  maxBytes: requestedMaxBytes,
}: PhotoCacheOptions): PhotoCache {
  const base = trailingSlash(files.baseDirectory);
  const root = base + PHOTO_ROOT;
  const actorDirectory = root + pathPart(actor) + '/';
  const scopeDirectory = actorDirectory + pathPart(household) + '/';
  const manifestUri = scopeDirectory + MANIFEST_NAME;
  const maxFiles = normalizeLimit(requestedMaxFiles, DEFAULT_PHOTO_CACHE_MAX_FILES);
  const maxBytes = normalizeLimit(requestedMaxBytes, DEFAULT_PHOTO_CACHE_MAX_BYTES);

  let entries = new Map<string, { bytes: number }>();
  let loaded = false;
  let loading: Promise<void> | null = null;
  let manifestDirty = false;
  let directoryReady = false;
  let chain: Promise<unknown> = Promise.resolve();
  const protectedUris = new Set<string>();
  const leases = new Map<string, number>();
  let protectedProvider: ProtectedPhotoProvider | null = null;

  function serialize<T>(operation: () => Promise<T>): Promise<T> {
    const run = chain.then(operation, operation);
    chain = run.then(() => undefined, () => undefined);
    return run;
  }

  function isManagedPhoto(uri: string): boolean {
    if (typeof uri !== 'string' || !uri.startsWith(scopeDirectory)) return false;
    const relative = uri.slice(scopeDirectory.length);
    return relative.length > 0
      && !relative.includes('/')
      && relative !== MANIFEST_NAME
      && relative.endsWith(JPEG_EXTENSION);
  }

  async function saveManifest(): Promise<void> {
    if (!directoryReady) {
      try {
        await files.makeDirectory(scopeDirectory);
        directoryReady = true;
      } catch {
        return;
      }
    }
    const payload = {
      version: 1,
      entries: [...entries.entries()].map(([uri, entry]) => ({ uri, bytes: entry.bytes })),
    };
    try {
      const text = JSON.stringify(payload);
      await files.writeBase64(manifestUri, encodeBase64Bytes(encodeText(text)));
      manifestDirty = false;
    } catch {
      // Metadata is best effort; the photos remain usable if a manifest write fails.
    }
  }

  async function ensureLoaded(): Promise<void> {
    if (loaded) return;
    let pending = loading;
    if (!pending) {
      pending = (async () => {
        const loadedEntries = new Map<string, { bytes: number }>();
        try {
          const base64 = await files.readBase64(manifestUri);
          const parsed = JSON.parse(decodeText(decodeBase64Bytes(base64))) as {
            entries?: Array<{ uri?: unknown; bytes?: unknown }>;
          };
          if (parsed && Array.isArray(parsed.entries)) {
            for (const raw of parsed.entries) {
              if (!raw || typeof raw.uri !== 'string' || !isManagedPhoto(raw.uri)) continue;
              const bytes = typeof raw.bytes === 'number' && Number.isFinite(raw.bytes) && raw.bytes >= 0
                ? raw.bytes
                : 0;
              loadedEntries.set(raw.uri, { bytes });
            }
          }
        } catch {
          // No manifest yet, or it was cleared with the directory.
        }
        const listFiles = files.list ? files.list.bind(files) : undefined;
        if (listFiles) {
          try {
            const listed = await listFiles(scopeDirectory);
            const actual = new Map<string, PhotoFileEntry>();
            for (const entry of listed ?? []) {
              if (entry && isManagedPhoto(entry.uri)) actual.set(entry.uri, entry);
            }
            const reconciled = new Map<string, { bytes: number }>();
            for (const [uri, entry] of actual) {
              if (!loadedEntries.has(uri)) {
                const bytes = typeof entry.bytes === 'number' && Number.isFinite(entry.bytes) && entry.bytes >= 0
                  ? entry.bytes
                  : 0;
                reconciled.set(uri, { bytes });
                manifestDirty = true;
              }
            }
            for (const [uri, known] of loadedEntries) {
              const actualEntry = actual.get(uri);
              if (!actualEntry) {
                manifestDirty = true;
                continue;
              }
              const bytes = typeof actualEntry.bytes === 'number' && Number.isFinite(actualEntry.bytes)
                && actualEntry.bytes >= 0
                ? actualEntry.bytes
                : known.bytes;
              if (bytes !== known.bytes) manifestDirty = true;
              reconciled.set(uri, { bytes });
            }
            entries = reconciled;
            loaded = true;
            return;
          } catch {
            // Fall back to the manifest when directory listing is unavailable or fails.
          }
        }
        entries = loadedEntries;
        loaded = true;
      })();
      loading = pending;
      const started = pending;
      const clearLoading = () => {
        if (loading === started) loading = null;
      };
      started.then(clearLoading, clearLoading);
    }
    await pending;
  }

  async function measure(uri: string, sourceUri: string): Promise<number> {
    try {
      const direct = await files.stat?.(uri);
      if (direct && typeof direct.bytes === 'number' && Number.isFinite(direct.bytes) && direct.bytes >= 0) {
        return direct.bytes;
      }
      const source = await files.stat?.(sourceUri);
      if (source && typeof source.bytes === 'number' && Number.isFinite(source.bytes) && source.bytes >= 0) {
        return source.bytes;
      }
      if (files.list) {
        const listed = await files.list!.call(files, scopeDirectory);
        const found = listed?.find((entry) => entry.uri === uri);
        if (found && typeof found.bytes === 'number' && Number.isFinite(found.bytes) && found.bytes >= 0) {
          return found.bytes;
        }
      }
    } catch {
      // Unknown size falls back to file-count limiting.
    }
    return 0;
  }

  async function collectProtected(): Promise<Set<string> | null> {
    const protectedSet = new Set(protectedUris);
    for (const [uri, count] of leases) {
      if (count > 0) protectedSet.add(uri);
    }
    if (protectedProvider) {
      try {
        for (const uri of await protectedProvider()) {
          if (typeof uri === 'string' && uri.length > 0) protectedSet.add(uri);
        }
      } catch {
        // Strict protection: if pending mutation references cannot be checked, do not evict.
        return null;
      }
    }
    return protectedSet;
  }

  async function evict(currentUri?: string): Promise<void> {
    const totalBytes = () => {
      let bytes = 0;
      for (const entry of entries.values()) bytes += entry.bytes;
      return bytes;
    };
    const overLimit = () => entries.size > maxFiles || totalBytes() > maxBytes;
    if (overLimit()) {
      const protectedSet = await collectProtected();
      if (protectedSet === null) {
        if (manifestDirty) await saveManifest();
        return;
      }
      if (currentUri) protectedSet.add(currentUri);
      for (const uri of [...entries.keys()]) {
        if (!overLimit()) break;
        if (protectedSet.has(uri)) continue;
        try {
          await files.delete(uri);
        } catch {
          continue;
        }
        entries.delete(uri);
        manifestDirty = true;
      }
    }
    if (manifestDirty) await saveManifest();
  }

  async function touch(uri: string, base64?: string): Promise<void> {
    await serialize(async () => {
      await ensureLoaded();
      const existing = entries.get(uri);
      if (base64 !== undefined) {
        const bytes = base64ByteLength(base64);
        entries.delete(uri);
        entries.set(uri, { bytes });
        manifestDirty = true;
        await saveManifest();
        return;
      }
      if (!existing) {
        entries.set(uri, { bytes: 0 });
        manifestDirty = true;
      } else {
        const last = [...entries.keys()].at(-1);
        if (last !== uri) {
          entries.delete(uri);
          entries.set(uri, existing);
          manifestDirty = true;
        }
      }
      if (manifestDirty) await saveManifest();
    });
  }

  return {
    actor,
    household,
    scopeDirectory,
    async persist(sourceUri, name) {
      if (typeof sourceUri !== 'string' || sourceUri.length === 0) {
        throw new Error('The selected photo has no file.');
      }
      // Remote URLs and already-persisted photos are returned unchanged (touching LRU order).
      if (/^https?:\/\//i.test(sourceUri)) return sourceUri;
      if (sourceUri.startsWith(scopeDirectory)) {
        if (isManagedPhoto(sourceUri)) await touch(sourceUri);
        return sourceUri;
      }
      const target = scopeDirectory + fileName(name) + JPEG_EXTENSION;
      return await serialize(async () => {
        await ensureLoaded();
        await files.makeDirectory(scopeDirectory);
        directoryReady = true;
        let bytes: number;
        if (toJpeg) {
          const base64 = await toJpeg(sourceUri);
          if (typeof base64 !== 'string' || base64.length === 0) {
            throw new Error('The selected photo could not be prepared.');
          }
          await files.writeBase64(target, base64);
          bytes = base64ByteLength(base64);
        } else {
          await files.copy(sourceUri, target);
          bytes = await measure(target, sourceUri);
        }
        entries.delete(target);
        entries.set(target, { bytes });
        manifestDirty = true;
        await evict(target);
        return target;
      });
    },
    async readBase64(uri) {
      const base64 = await files.readBase64(uri);
      if (isManagedPhoto(uri)) await touch(uri, base64);
      return base64;
    },
    async clear() {
      await serialize(async () => {
        entries = new Map();
        loaded = true;
        manifestDirty = false;
        directoryReady = false;
        await files.delete(scopeDirectory);
      });
    },
    async clearActor(targetActor = actor) {
      await serialize(async () => {
        await files.delete(root + pathPart(targetActor) + '/');
        if (targetActor === actor) {
          entries = new Map();
          loaded = true;
          manifestDirty = false;
          directoryReady = false;
        }
      });
    },
    retain(uri) {
      let released = false;
      leases.set(uri, (leases.get(uri) ?? 0) + 1);
      return () => {
        if (released) return;
        released = true;
        const remaining = (leases.get(uri) ?? 1) - 1;
        if (remaining <= 0) leases.delete(uri);
        else leases.set(uri, remaining);
      };
    },
    setProtectedUris(uris) {
      protectedUris.clear();
      for (const uri of uris) {
        if (typeof uri === 'string' && uri.length > 0) protectedUris.add(uri);
      }
    },
    setProtectedProvider(provider) {
      protectedProvider = provider;
    },
    async prune() {
      await serialize(async () => {
        await ensureLoaded();
        manifestDirty = true;
        await evict();
      });
    },
  };
}
