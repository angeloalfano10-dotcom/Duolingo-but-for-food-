// Private household photos: every new upload goes through C11's sanitized photo-upload Edge
// Function (EXIF/GPS stripped, object key <household>/<upload>.jpg) and is read back through a
// short-lived signed URL. Nothing in the app talks to the private bucket directly.

import { DataError, fromRemoteError, invalidResponse } from './errors.ts';
import { defaultNewId } from './ids.ts';
import { SyncFailure } from './offline.ts';
import type { PhotoUploader } from './photo-upload.ts';
import { encodePhotoUpload } from './photo-wire.ts';
import { BoundedCache, mapWithConcurrency, SingleFlight } from './request-cache.ts';
import { type DataClient, invokeFunction } from './supabase-client.ts';

export interface LocalPhoto {
  /** Base64 JPEG bytes. HEIC/PNG conversion and orientation baking happen in the app reader. */
  base64: string;
  mediaType: string;
}

export type PhotoReader = (uri: string) => Promise<LocalPhoto>;

export interface PhotoServiceOptions {
  newId?: () => string;
  readPhoto?: PhotoReader;
  storageBaseUrl?: string;
  signedUrlSeconds?: number;
  /** C9's account-switch-safe uploader; when supplied it is preferred for URI uploads. */
  uploader?: PhotoUploader;
  now?: () => number;
  maxCachedUrls?: number;
  /** Keeps a local photo file alive while its upload is in flight. */
  retainPhoto?: (uri: string) => (() => void) | undefined;
}

export interface PhotoService {
  uploadImage(householdId: string, image: LocalPhoto, uploadId?: string): Promise<string>;
  uploadUri(householdId: string, uri: string, uploadId?: string): Promise<string>;
  resolve(objectKey?: string | null): Promise<string | undefined>;
  resolveMany(objectKeys: readonly (string | null | undefined)[]): Promise<Map<string, string>>;
  /** Drops cached signed URLs; called on sign-out/account switch. */
  clearCache(): void;
}

const BUCKET = 'household-photos';
const MAX_UPLOAD_BASE64_CHARS = 14_000_000;

function requireJpeg(image: LocalPhoto): string {
  if (!image || typeof image.base64 !== 'string' || image.base64.length === 0) {
    throw new DataError('photo_required', 'Choose a photo first.');
  }
  if (!/^image\/(jpeg|jpg)$/i.test(image.mediaType ?? '')) {
    throw new DataError('photo_required', 'Convert the photo to JPEG before uploading.');
  }
  if (image.base64.length > MAX_UPLOAD_BASE64_CHARS) {
    throw new DataError('invalid_input', 'That photo is too large. Resize it and try again.');
  }
  return image.base64;
}

function absoluteSignedUrl(value: string, storageBaseUrl?: string): string {
  if (!storageBaseUrl) return value;
  if (/^https?:\/\//i.test(value)) return value;
  const base = storageBaseUrl.replace(/\/+$/, '');
  if (value.startsWith('/storage/v1/')) return base + value;
  if (value.startsWith('/object/')) return base + '/storage/v1' + value;
  if (value.startsWith('/')) return base + value;
  return base + '/storage/v1/object/sign/' + value;
}

export function createPhotoService(client: DataClient, options: PhotoServiceOptions = {}): PhotoService {
  const newId = options.newId ?? defaultNewId;
  const requestedSeconds = options.signedUrlSeconds;
  const expiresIn = typeof requestedSeconds === 'number' && Number.isFinite(requestedSeconds) && requestedSeconds > 0
    ? Math.max(1, Math.floor(requestedSeconds))
    : 900;
  const cacheSeconds = Math.max(0, expiresIn - Math.min(60, Math.floor(expiresIn * 0.2)));
  const signedUrls = new BoundedCache<string>(
    cacheSeconds * 1000,
    options.maxCachedUrls ?? 500,
    options.now ?? Date.now,
  );
  const signing = new SingleFlight();
  let cacheEpoch = 0;

  function clearCache(): void {
    cacheEpoch += 1;
    signedUrls.clear();
    signing.clear();
  }

  async function fetchSignedUrl(objectKey: string, epoch: number): Promise<string | undefined> {
    try {
      const result = await client.storage.from(BUCKET).createSignedUrl(objectKey, expiresIn);
      const signedUrl = result?.data?.signedUrl;
      if (result?.error || typeof signedUrl !== 'string' || signedUrl === '') return undefined;
      const url = absoluteSignedUrl(signedUrl, options.storageBaseUrl);
      if (epoch === cacheEpoch) signedUrls.set(objectKey, url);
      return url;
    } catch {
      return undefined;
    }
  }

  async function resolve(objectKey?: string | null): Promise<string | undefined> {
    if (typeof objectKey !== 'string' || objectKey.trim() === '') return undefined;
    const cached = signedUrls.get(objectKey);
    if (cached) return cached;
    const epoch = cacheEpoch;
    return await signing.run(`url:${epoch}:${objectKey}`, async () => {
      const hit = signedUrls.get(objectKey);
      if (hit) return hit;
      return await fetchSignedUrl(objectKey, epoch);
    });
  }

  async function resolveMissing(keys: readonly string[], epoch: number): Promise<Map<string, string>> {
    const resolved = new Map<string, string>();
    try {
      const bucket = client.storage.from(BUCKET);
      if (typeof bucket.createSignedUrls === 'function') {
        const result = await bucket.createSignedUrls(keys, expiresIn);
        if (!result?.error && Array.isArray(result?.data)) {
          for (const entry of result.data) {
            if (entry && typeof entry.path === 'string' && typeof entry.signedUrl === 'string' && entry.signedUrl !== '') {
              const url = absoluteSignedUrl(entry.signedUrl, options.storageBaseUrl);
              resolved.set(entry.path, url);
              if (epoch === cacheEpoch) signedUrls.set(entry.path, url);
            }
          }
          if (resolved.size > 0) return resolved;
        }
      }
    } catch {
      // Fall back to individually signed URLs below with bounded concurrency.
    }

    await mapWithConcurrency(keys, 4, async (key) => {
      const url = await resolve(key);
      if (url) resolved.set(key, url);
    });
    return resolved;
  }

  async function resolveMany(objectKeys: readonly (string | null | undefined)[]): Promise<Map<string, string>> {
    const keys = [...new Set(objectKeys.filter((key): key is string => typeof key === 'string' && key !== ''))];
    const resolved = new Map<string, string>();
    if (keys.length === 0) return resolved;

    const missing: string[] = [];
    for (const key of keys) {
      const cached = signedUrls.get(key);
      if (cached) resolved.set(key, cached);
      else missing.push(key);
    }
    if (missing.length === 0) return resolved;

    const epoch = cacheEpoch;
    const fresh = await signing.run(`batch:${epoch}:${missing.join('\n')}`, async () => {
      const stillMissing = missing.filter((key) => !signedUrls.get(key));
      if (stillMissing.length === 0) return new Map<string, string>();
      const batch = await resolveMissing(stillMissing, epoch);
      const viaCache = new Map<string, string>();
      for (const key of stillMissing) {
        const cached = signedUrls.get(key);
        if (cached) viaCache.set(key, cached);
        else if (batch.has(key)) viaCache.set(key, batch.get(key)!);
      }
      return viaCache;
    });
    for (const [key, url] of fresh) {
      if (!resolved.has(key)) resolved.set(key, url);
    }
    return resolved;
  }

  async function uploadImage(householdId: string, image: LocalPhoto, uploadId?: string): Promise<string> {
    const jpeg = requireJpeg(image);
    const id = uploadId && uploadId.trim() !== '' ? uploadId : newId();
    let body: ArrayBuffer;
    try {
      body = encodePhotoUpload(householdId, id, jpeg);
    } catch {
      throw new DataError('invalid_input', 'The photo could not be read.');
    }
    try {
      const result = await invokeFunction<{ objectKey?: unknown }>(client, 'photo-upload', body);
      if (typeof result?.objectKey !== 'string' || result.objectKey.trim() === '') {
        throw invalidResponse('photo upload reply', new Error('objectKey missing'));
      }
      return result.objectKey;
    } catch (error) {
      if (error instanceof DataError) throw error;
      throw fromRemoteError(error, 'The photo could not be uploaded.');
    }
  }

  async function uploadUri(householdId: string, uri: string, uploadId?: string): Promise<string> {
    if (typeof uri !== 'string' || uri.trim() === '') {
      throw new DataError('photo_required', 'Choose a photo first.');
    }
    const id = uploadId && uploadId.trim() !== '' ? uploadId : newId();
    const release = options.retainPhoto?.(uri);
    try {
      if (options.uploader) {
        try {
          return await options.uploader.upload(uri, id);
        } catch (error) {
          if (error instanceof DataError) throw error;
          if (error instanceof SyncFailure) {
            if (error.kind === 'conflict') throw new DataError('conflict', error.message, { status: 409 });
            if (error.kind === 'retry') {
              if (error.status === 401) throw new DataError('unauthenticated', error.message, { status: 401 });
              throw new DataError('unavailable', error.message, { status: error.status ?? 0 });
            }
            throw new DataError('photo_required', error.message, { status: 422 });
          }
          throw fromRemoteError(error, 'The photo could not be uploaded.');
        }
      }
      if (!options.readPhoto) {
        throw new DataError('photo_required', 'No photo reader is configured on this device.');
      }
      const image = await options.readPhoto(uri);
      return await uploadImage(householdId, image, id);
    } finally {
      release?.();
    }
  }

  return { uploadImage, uploadUri, resolve, resolveMany, clearCache };
}
