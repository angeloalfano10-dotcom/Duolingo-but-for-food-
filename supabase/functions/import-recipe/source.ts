// Validates an optional source link supplied alongside pasted text, a device transcription or a
// photo. Without this, the text/photo branches could store javascript:, data: or unbounded
// strings in dishes.source_url even though the link itself was never fetched.

import {
  MAX_IMPORT_URL_LENGTH,
  UnsafeUrlError,
  checkImportUrl,
} from '@butterthumb/ai/import/web';

export type SourceUrlResult =
  | { ok: true; sourceUrl?: string }
  | { ok: false; status: 400 | 422; error: 'bad_request' | 'unsafe_url'; message: string };

export function readSourceUrl(value: unknown): SourceUrlResult {
  if (value === undefined || value === null) return { ok: true };
  if (typeof value !== 'string') {
    return { ok: false, status: 400, error: 'bad_request', message: 'url must be a string.' };
  }
  const candidate = value.trim();
  if (candidate === '') return { ok: true };
  if (candidate.length > MAX_IMPORT_URL_LENGTH) {
    return { ok: false, status: 422, error: 'unsafe_url', message: 'This link is too long.' };
  }
  try {
    checkImportUrl(candidate);
  } catch (error) {
    if (error instanceof UnsafeUrlError) {
      return { ok: false, status: 422, error: 'unsafe_url', message: error.message };
    }
    throw error;
  }
  return { ok: true, sourceUrl: candidate };
}
