// Shared error model for the real Supabase data layer.
// Screens can distinguish auth, permission, conflict, AI-limit and offline failures without
// parsing raw PostgREST/Edge Function errors.

export type DataErrorCode =
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'limit_reached'
  | 'ai_disabled'
  | 'invalid_input'
  | 'invalid_response'
  | 'unavailable'
  | 'consent_required'
  | 'photo_required'
  | 'no_household'
  | 'no_pick'
  | 'offline'
  | 'unknown';

export interface DataErrorOptions {
  status?: number;
  remoteCode?: string;
  cause?: unknown;
}

export class DataError extends Error {
  readonly code: DataErrorCode;
  readonly status?: number;
  readonly remoteCode?: string;
  readonly cause?: unknown;

  constructor(code: DataErrorCode, message: string, options: DataErrorOptions = {}) {
    super(message);
    this.name = 'DataError';
    this.code = code;
    if (options.status !== undefined) this.status = options.status;
    if (options.remoteCode !== undefined) this.remoteCode = options.remoteCode;
    if (options.cause !== undefined) this.cause = options.cause;
  }
}

export interface ErrorLike {
  code?: unknown;
  message?: unknown;
  status?: unknown;
  context?: { status?: unknown } | null;
}

function numeric(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function errorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const value = error as ErrorLike;
  return numeric(value.status) ?? numeric(value.context?.status);
}

export function errorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const value = (error as ErrorLike).code;
  return typeof value === 'string' ? value : undefined;
}

export function errorMessage(error: unknown, fallback = 'Something went wrong.'): string {
  if (error instanceof Error && error.message.trim() !== '') return error.message;
  if (error && typeof error === 'object') {
    const message = (error as ErrorLike).message;
    if (typeof message === 'string' && message.trim() !== '') return message;
  }
  if (typeof error === 'string' && error.trim() !== '') return error;
  return fallback;
}

export function fromRemoteError(error: unknown, fallback = 'Something went wrong.'): DataError {
  if (error instanceof DataError) return error;
  const status = errorStatus(error);
  const remoteCode = errorCode(error);
  const message = errorMessage(error, fallback);

  if (
    remoteCode === 'PT402' || remoteCode === 'limit_reached'
    || remoteCode === 'PT429' || remoteCode === 'rate_limited'
    || status === 429
  ) {
    return new DataError('limit_reached', message, { status: 429, remoteCode, cause: error });
  }
  if (remoteCode === 'PT503' || remoteCode === 'ai_unavailable' || remoteCode === 'ai_disabled') {
    return new DataError('ai_disabled', message, { status: 503, remoteCode, cause: error });
  }
  if (remoteCode === '42501' || remoteCode === 'forbidden' || status === 403) {
    return new DataError('forbidden', message, { status: 403, remoteCode, cause: error });
  }
  if (
    remoteCode === '40001' || remoteCode === '23505' || remoteCode === 'PT409'
    || remoteCode === 'conflict' || status === 409
  ) {
    return new DataError('conflict', message, { status: 409, remoteCode, cause: error });
  }
  if (remoteCode === 'PGRST116' || remoteCode === 'not_found' || status === 404) {
    return new DataError('not_found', message, { status: 404, remoteCode, cause: error });
  }
  if (status === 401 || remoteCode === 'PGRST301' || remoteCode === 'unauthorized') {
    return new DataError('unauthenticated', message, { status: 401, remoteCode, cause: error });
  }
  if (
    remoteCode === '22023' || remoteCode === '22P02' || remoteCode === 'bad_request'
    || remoteCode === 'invalid_input' || remoteCode === 'invalid_photo'
    || remoteCode === 'photo_unreadable' || remoteCode === 'photo_too_large'
    || remoteCode === 'unsafe_url' || remoteCode === 'payload_too_large'
    || status === 400 || status === 422
  ) {
    return new DataError('invalid_input', message, { status: status ?? 400, remoteCode, cause: error });
  }
  if (status === 413) {
    return new DataError('invalid_input', message, { status: 413, remoteCode, cause: error });
  }
  if (status === 0 || status === undefined || status >= 500) {
    return new DataError('unavailable', message, { status, remoteCode, cause: error });
  }
  return new DataError('unknown', message, { status, remoteCode, cause: error });
}

/** Wraps validator failures from packages/shared so bad backend payloads never reach a screen. */
export function invalidResponse(what: string, cause: unknown): DataError {
  const detail = errorMessage(cause, '');
  return new DataError(
    'invalid_response',
    detail ? `The server sent an unexpected ${what}: ${detail}` : `The server sent an unexpected ${what}.`,
    { cause },
  );
}
