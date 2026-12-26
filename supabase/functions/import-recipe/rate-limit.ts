// Fixed-window abuse limits for the unmetered import paths (text, link and photo requests
// before provider work). The database owns the shared counter so concurrent Edge workers see
// the same bucket per signed-in user. If the limiter RPC is not deployed yet, imports keep
// working: rate limiting is best-effort abuse protection, not correctness or metering.

import type { RpcAdmin } from './metering.ts';

export interface RateLimitResult {
  allowed: boolean;
  retryAfter: number;
}

export async function limitImportRequest(
  admin: RpcAdmin,
  bucket: string,
  maxRequests: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  try {
    const { data, error } = await admin.rpc('consume_rate_limit', {
      rate_bucket: bucket,
      max_requests: maxRequests,
      window_seconds: windowSeconds,
    });
    if (error || !data || typeof data !== 'object') return { allowed: true, retryAfter: 0 };
    const record = data as { allowed?: unknown; retryAfter?: unknown };
    if (record.allowed !== false) return { allowed: true, retryAfter: 0 };
    const retry = Number(record.retryAfter);
    return {
      allowed: false,
      retryAfter: Number.isFinite(retry) && retry > 0 ? Math.ceil(retry) : windowSeconds,
    };
  } catch (error) {
    console.warn('Import rate limiter unavailable', error instanceof Error ? error.name : 'unknown error');
    return { allowed: true, retryAfter: 0 };
  }
}
