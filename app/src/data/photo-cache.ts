// User-scoped local photo storage for C9 offline cooks. Photos are persisted as JPEG files
// under <base>/butterthumb/<actor>/<household>/ so clearing one account removes all of that
// account's cached photos without touching another account on the same device.
export interface PhotoFileAdapter {
  baseDirectory: string;
  makeDirectory(uri: string): Promise<void>;
  copy(sourceUri: string, destinationUri: string): Promise<void>;
  writeBase64(uri: string, base64: string): Promise<void>;
  readBase64(uri: string): Promise<string>;
  delete(uri: string): Promise<void>;
}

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
}

/** Legacy expo-file-system module shape (`expo-file-system/legacy`). */
export interface LegacyExpoFileSystem {
  documentDirectory?: string | null;
  makeDirectoryAsync(uri: string, options?: any): Promise<void>;
  copyAsync(options: { from: string; to: string }): Promise<void>;
  readAsStringAsync(uri: string, options?: any): Promise<string>;
  writeAsStringAsync(uri: string, contents: string, options?: any): Promise<void>;
  deleteAsync(uri: string, options?: any): Promise<void>;
}

const JPEG_EXTENSION = '.jpg';
const PHOTO_ROOT = 'butterthumb/';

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

/** Adapts Expo's legacy FileSystem module to the adapter `createPhotoCache` needs. */
export function expoPhotoFiles(fs: LegacyExpoFileSystem, baseDirectory?: string | null): PhotoFileAdapter {
  const base = baseDirectory ?? fs.documentDirectory;
  if (!base) throw new Error('No document directory is available for cached photos.');
  return {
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
}

export function createPhotoCache({ actor, household, files, toJpeg }: PhotoCacheOptions): PhotoCache {
  const base = trailingSlash(files.baseDirectory);
  const root = base + PHOTO_ROOT;
  const actorDirectory = root + pathPart(actor) + '/';
  const scopeDirectory = actorDirectory + pathPart(household) + '/';

  return {
    actor,
    household,
    scopeDirectory,
    async persist(sourceUri, name) {
      if (typeof sourceUri !== 'string' || sourceUri.length === 0) {
        throw new Error('The selected photo has no file.');
      }
      // Remote URLs and already-persisted photos are returned unchanged.
      if (/^https?:\/\//i.test(sourceUri)) return sourceUri;
      if (sourceUri.startsWith(scopeDirectory)) return sourceUri;
      const target = scopeDirectory + fileName(name) + JPEG_EXTENSION;
      await files.makeDirectory(scopeDirectory);
      if (toJpeg) {
        const base64 = await toJpeg(sourceUri);
        if (typeof base64 !== 'string' || base64.length === 0) {
          throw new Error('The selected photo could not be prepared.');
        }
        await files.writeBase64(target, base64);
      } else {
        await files.copy(sourceUri, target);
      }
      return target;
    },
    async readBase64(uri) {
      return await files.readBase64(uri);
    },
    async clear() {
      await files.delete(scopeDirectory);
    },
    async clearActor(targetActor = actor) {
      await files.delete(root + pathPart(targetActor) + '/');
    },
  };
}
