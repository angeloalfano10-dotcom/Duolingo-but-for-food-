// Prepare a photo-import image for the vision provider without location metadata.
// The C11 JPEG sanitizer removes EXIF/GPS/XMP/comments and trailing bytes while preserving the
// compressed pixels and scan data. Photos are sent as JPEG (the mobile client converts and
// bakes orientation first), so non-JPEG formats are refused rather than sent with metadata.

import { decodeBase64, encodeBase64 } from '../_shared/base64.mjs';
import { stripJpegMetadata } from '../_shared/jpeg.mjs';

const maxPhotoBase64Chars = 15_000_000;
const maxStoredPhotoBytes = 12_000_000;
const photoKeyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/i;
const householdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class PhotoMetadataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PhotoMetadataError';
  }
}

export function cleanImportPhotoBytes(bytes: Uint8Array): string {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    throw new PhotoMetadataError('Send a JPEG photo.');
  }
  if (bytes.length > maxStoredPhotoBytes) {
    throw new PhotoMetadataError('That photo is too large.');
  }
  let cleaned: Uint8Array;
  try {
    cleaned = stripJpegMetadata(bytes);
  } catch {
    throw new PhotoMetadataError('That JPEG could not be read.');
  }
  return encodeBase64(cleaned);
}

export function cleanImportPhoto(base64: string, mediaType: string): string {
  if (!/^image\/(jpeg|jpg)$/i.test(mediaType)) {
    throw new PhotoMetadataError('Send a JPEG photo so location data can be removed first.');
  }
  if (typeof base64 !== 'string' || base64.length === 0) {
    throw new PhotoMetadataError('Send a JPEG photo.');
  }
  if (base64.length > maxPhotoBase64Chars) {
    throw new PhotoMetadataError('That photo is too large.');
  }
  let bytes: Uint8Array;
  try {
    bytes = decodeBase64(base64);
  } catch {
    throw new PhotoMetadataError('Send a JPEG photo.');
  }
  let cleaned: Uint8Array;
  try {
    cleaned = stripJpegMetadata(bytes);
  } catch {
    throw new PhotoMetadataError('That JPEG could not be read.');
  }
  return encodeBase64(cleaned);
}

interface StoredPhotoDownload {
  data: unknown | null;
  error?: unknown;
}

/** True when the key is a photo-upload object key scoped to the given household UUID. */
export function isHouseholdPhotoKey(householdId: string, photoKey: string): boolean {
  return typeof householdId === 'string'
    && householdPattern.test(householdId)
    && typeof photoKey === 'string'
    && photoKeyPattern.test(photoKey)
    && photoKey.toLowerCase().startsWith(householdId.toLowerCase() + '/');
}

/** Reads a photo already sanitized by photo-upload, validating the household-scoped object key. */
export async function readStoredImportPhoto(
  download: (key: string) => Promise<StoredPhotoDownload>,
  householdId: string,
  photoKey: string,
): Promise<string> {
  if (!isHouseholdPhotoKey(householdId, photoKey)) {
    throw new PhotoMetadataError('Use a saved household photo.');
  }
  let result: StoredPhotoDownload;
  try {
    result = await download(photoKey);
  } catch {
    throw new PhotoMetadataError('That photo could not be read.');
  }
  if (result?.error || !result?.data) {
    throw new PhotoMetadataError('That photo could not be read.');
  }
  let bytes: Uint8Array;
  try {
    const data = result.data as { arrayBuffer?: () => Promise<ArrayBuffer> };
    if (result.data instanceof Uint8Array) bytes = result.data;
    else if (typeof data.arrayBuffer === 'function') bytes = new Uint8Array(await data.arrayBuffer());
    else throw new Error('missing bytes');
  } catch {
    throw new PhotoMetadataError('That photo could not be read.');
  }
  return cleanImportPhotoBytes(bytes);
}
