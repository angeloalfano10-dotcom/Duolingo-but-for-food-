// Private household photos: every new upload goes through C11's sanitized photo-upload Edge
// Function (EXIF/GPS stripped, object key <household>/<upload>.jpg) and is read back through a
// short-lived signed URL. Nothing in the app talks to the private bucket directly.

import { DataError, fromRemoteError, invalidResponse } from './errors.ts';
import { SyncFailure } from './offline.ts';
import type { PhotoUploader } from './photo-upload.ts';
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
}

export interface PhotoService {
  uploadImage(householdId: string, image: LocalPhoto, uploadId?: string): Promise<string>;
  uploadUri(householdId: string, uri: string, uploadId?: string): Promise<string>;
  resolve(objectKey?: string | null): Promise<string | undefined>;
  resolveMany(objectKeys: readonly (string | null | undefined)[]): Promise<Map<string, string>>;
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
  const newId = options.newId ?? (() => {
    if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
    throw new DataError('invalid_input', 'A newId generator is required on this runtime.');
  });
  const expiresIn = options.signedUrlSeconds ?? 900;

  async function resolve(objectKey?: string | null): Promise<string | undefined> {
    if (typeof objectKey !== 'string' || objectKey.trim() === '') return undefined;
    try {
      const result = await client.storage.from(BUCKET).createSignedUrl(objectKey, expiresIn);
      const signedUrl = result?.data?.signedUrl;
      if (result?.error || typeof signedUrl !== 'string' || signedUrl === '') return undefined;
      return absoluteSignedUrl(signedUrl, options.storageBaseUrl);
    } catch {
      return undefined;
    }
  }

  async function resolveMany(objectKeys: readonly (string | null | undefined)[]): Promise<Map<string, string>> {
    const keys = [...new Set(objectKeys.filter((key): key is string => typeof key === 'string' && key !== ''))];
    const resolved = new Map<string, string>();
    if (keys.length === 0) return resolved;

    try {
      const bucket = client.storage.from(BUCKET);
      if (typeof bucket.createSignedUrls === 'function') {
        const result = await bucket.createSignedUrls(keys, expiresIn);
        if (!result?.error && Array.isArray(result?.data)) {
          for (const entry of result.data) {
            if (entry && typeof entry.path === 'string' && typeof entry.signedUrl === 'string' && entry.signedUrl !== '') {
              resolved.set(entry.path, absoluteSignedUrl(entry.signedUrl, options.storageBaseUrl));
            }
          }
          if (resolved.size > 0) return resolved;
        }
      }
    } catch {
      // Fall back to individual signed URLs below.
    }

    await Promise.all(
      keys.map(async (key) => {
        const url = await resolve(key);
        if (url) resolved.set(key, url);
      }),
    );
    return resolved;
  }

  async function uploadImage(householdId: string, image: LocalPhoto, uploadId?: string): Promise<string> {
    const jpeg = requireJpeg(image);
    const id = uploadId && uploadId.trim() !== '' ? uploadId : newId();
    try {
      const result = await invokeFunction<{ objectKey?: unknown }>(client, 'photo-upload', {
        householdId,
        uploadId: id,
        jpeg,
      });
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
    if (options.uploader) {
      try {
        return await options.uploader.upload(uri, id);
      } catch (error) {
        if (error instanceof DataError) throw error;
        if (error instanceof SyncFailure) {
          if (error.kind === 'conflict') throw new DataError('conflict', error.message, { status: 409 });
          if (error.kind === 'retry') throw new DataError('unavailable', error.message, { status: 0 });
          throw new DataError('photo_required', error.message, { status: 422 });
        }
        throw fromRemoteError(error, 'The photo could not be uploaded.');
      }
    }
    if (!options.readPhoto) {
      throw new DataError('photo_required', 'No photo reader is configured on this device.');
    }
    const image = await options.readPhoto(uri);
    return uploadImage(householdId, image, id);
  }

  return { uploadImage, uploadUri, resolve, resolveMany };
}
