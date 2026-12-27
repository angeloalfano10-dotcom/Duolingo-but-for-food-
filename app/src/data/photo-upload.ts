// Sanitized photo upload boundary for offline cooks (C9 + C11).
// The app converts the selected photo to JPEG and bakes orientation before persistence; this
// client uploads the same bytes under the cook's durable mutation ID so retries are idempotent
// and C11's photo-upload endpoint strips metadata before storing the object.
import { SyncFailure } from './offline.ts';
import { encodePhotoUpload } from './photo-wire.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OBJECT_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/i;

export interface PhotoUploaderOptions {
  /** Full Edge Function URL, e.g. https://<project>.supabase.co/functions/v1/photo-upload */
  endpoint: string;
  householdId: string;
  /** User access token (JWT) for the active session, or a getter bound to that session. */
  accessToken: string | (() => string | Promise<string>);
  /** Reads the persisted local JPEG as base64 (e.g. photoCache.readBase64). */
  readBase64: (uri: string) => Promise<string>;
  anonKey?: string;
  fetchImpl?: typeof fetch;
  /** Optional account-switch guard: pass both actor and currentActor to abort stale uploads. */
  actor?: string;
  currentActor?: () => string | null;
  /** Holds a cached local photo alive while this upload reads and sends it. */
  retain?: (uri: string) => (() => void) | undefined;
}

export interface PhotoUploader {
  /** Uploads a local photo for the durable mutation ID and returns the Storage object key. */
  upload(photoUri: string, uploadId: string): Promise<string>;
  /** Function shaped for `cookRemote({ photoKey })`. */
  photoKey(photoUri: string, mutationId: string): Promise<string>;
}

function statusFailure(status: number, code?: unknown, message?: unknown): SyncFailure {
  const stable = typeof code === 'string' && /^[a-z][a-z0-9_]{1,40}$/.test(code) ? code : undefined;
  const detail = typeof message === 'string' && message.length > 0 ? message : undefined;
  if (status === 409 || stable === 'conflict') {
    return new SyncFailure('conflict', detail ?? 'This photo upload key is already in use.', status);
  }
  if (
    status === 400 || status === 403 || status === 413
    || stable === 'photo_unreadable' || stable === 'photo_too_large' || stable === 'invalid_input'
  ) {
    return new SyncFailure('rejected', detail ?? 'This photo could not be uploaded.', status);
  }
  if (status === 401 || status === 408 || status === 425 || status === 429 || status >= 500 || status === 0) {
    return new SyncFailure('retry', detail ?? 'Photo upload is unavailable right now.', status);
  }
  return new SyncFailure('retry', detail ?? 'This photo could not be uploaded.', status);
}

export function createPhotoUploader(options: PhotoUploaderOptions): PhotoUploader {
  const fetchImpl = options.fetchImpl ?? fetch;

  function sessionIsCurrent(): boolean {
    if (!options.currentActor) return true;
    const current = options.currentActor();
    return options.actor === undefined ? current !== null : current === options.actor;
  }

  async function readToken(): Promise<string> {
    const token = typeof options.accessToken === 'function'
      ? await options.accessToken()
      : options.accessToken;
    if (typeof token !== 'string' || token.length === 0) {
      throw new SyncFailure('retry', 'Sign in to upload this photo.');
    }
    return token;
  }

  async function upload(photoUri: string, uploadId: string): Promise<string> {
    if (typeof options.householdId !== 'string' || !UUID.test(options.householdId)) {
      throw new SyncFailure('rejected', 'A valid household is required to upload a photo.');
    }
    if (typeof uploadId !== 'string' || !UUID.test(uploadId)) {
      throw new SyncFailure('rejected', 'A durable UUID save key is required for a photo.');
    }
    if (typeof photoUri !== 'string' || photoUri.length === 0) {
      throw new SyncFailure('rejected', 'The selected photo is unavailable.');
    }
    if (OBJECT_KEY.test(photoUri)) {
      if (!photoUri.toLowerCase().startsWith(options.householdId.toLowerCase() + '/')) {
        throw new SyncFailure('rejected', 'That photo belongs to another household.');
      }
      return photoUri;
    }
    if (!sessionIsCurrent()) {
      throw new SyncFailure('retry', 'The account changed while uploading this photo.');
    }

    const release = options.retain?.(photoUri);
    try {
      let base64: string;
      try {
        base64 = await options.readBase64(photoUri);
      } catch {
        throw new SyncFailure('rejected', 'The saved photo could not be read.');
      }
      if (typeof base64 !== 'string' || base64.length === 0) {
        throw new SyncFailure('rejected', 'The saved photo could not be read.');
      }
      let requestBody: ArrayBuffer;
      try {
        requestBody = encodePhotoUpload(options.householdId, uploadId, base64);
      } catch {
        throw new SyncFailure('rejected', 'The saved photo could not be read.');
      }
      const token = await readToken();
      if (!sessionIsCurrent()) {
        throw new SyncFailure('retry', 'The account changed while uploading this photo.');
      }

      const headers: Record<string, string> = {
        'content-type': 'application/octet-stream',
        authorization: `Bearer ${token}`,
      };
      if (options.anonKey) headers.apikey = options.anonKey;

      let response: Response;
      try {
        response = await fetchImpl(options.endpoint, {
          method: 'POST',
          headers,
          body: requestBody,
        });
      } catch {
        throw new SyncFailure('retry', 'The photo could not be uploaded right now.');
      }
      if (!sessionIsCurrent()) {
        throw new SyncFailure('retry', 'The account changed while uploading this photo.');
      }

      let body: any = null;
      try {
        const text = await response.text();
        body = text === '' ? null : JSON.parse(text);
      } catch {
        body = null;
      }
      if (response.status !== 200) {
        const code = body?.code ?? body?.error;
        const message = typeof body?.message === 'string' ? body.message
          : (typeof body?.error === 'string' && !/^[a-z][a-z0-9_]{1,40}$/.test(body.error) ? body.error : undefined);
        throw statusFailure(response.status, code, message);
      }
      const objectKey = body?.objectKey;
      if (typeof objectKey !== 'string' || objectKey.length === 0 || objectKey.length > 300
          || !OBJECT_KEY.test(objectKey)
          || !objectKey.toLowerCase().startsWith(options.householdId.toLowerCase() + '/')) {
        throw new SyncFailure('retry', 'The photo upload could not be confirmed.');
      }
      return objectKey;
    } finally {
      release?.();
    }
  }

  return {
    upload,
    photoKey: (photoUri, mutationId) => upload(photoUri, mutationId),
  };
}
