// Prepare a photo-import image for the vision provider without location metadata.
// The C11 JPEG sanitizer removes EXIF/GPS/XMP/comments and trailing bytes while preserving the
// compressed pixels and scan data. Photos are sent as JPEG (the mobile client converts and
// bakes orientation first), so non-JPEG formats are refused rather than sent with metadata.

import { decodeBase64, encodeBase64 } from '../_shared/base64.mjs';
import { stripJpegMetadata } from '../_shared/jpeg.mjs';

const maxPhotoBase64Chars = 15_000_000;

export class PhotoMetadataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PhotoMetadataError';
  }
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
