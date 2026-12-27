import { SyncFailure } from './offline.ts';

export interface RemoteError {
  code?: string;
  message: string;
  status?: number;
}

export interface RemoteResponse {
  data: unknown;
  error?: RemoteError;
}

/** Classifies a failed Supabase RPC/query response for the offline outbox. */
export function remoteFailure(error: RemoteError): SyncFailure {
  const conflict = error.code === '40001' || error.code === '23505';
  const retry = error.status === 401 || error.code === 'PGRST301' || !error.code
    || error.status === 429 || error.code === 'PT429' || (error.status ?? 0) >= 500;
  return new SyncFailure(
    conflict ? 'conflict' : retry ? 'retry' : 'rejected',
    error.message,
    error.status,
  );
}

/** Wraps a transport call so a thrown network error stays queued for retry. */
export async function remoteRequest<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (error instanceof SyncFailure) throw error;
    throw new SyncFailure(
      'retry',
      error instanceof Error ? error.message : 'The network is unavailable.',
    );
  }
}
