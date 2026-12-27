import {
  logEvent,
  nowMs,
  recordRequest,
  requestIdFor,
  safeRoute,
  withRequestId,
} from './observability.mjs';

export class RequestError extends Error {
  constructor(status, message, code, retryAfter) {
    super(message);
    this.status = status;
    if (code !== undefined) this.code = code;
    if (retryAfter !== undefined) this.retryAfter = retryAfter;
  }
}

const STATUS_ERROR_CODES = new Map([
  [400, 'bad_request'],
  [401, 'unauthorized'],
  [403, 'forbidden'],
  [404, 'not_found'],
  [405, 'method_not_allowed'],
  [408, 'timeout'],
  [409, 'conflict'],
  [410, 'gone'],
  [413, 'payload_too_large'],
  [415, 'unsupported_media_type'],
  [422, 'invalid_input'],
  [425, 'too_early'],
  [429, 'rate_limited'],
  [500, 'server_error'],
  [501, 'not_implemented'],
  [502, 'provider_failed'],
  [503, 'unavailable'],
  [504, 'timeout'],
]);

const UPSTREAM_ERROR_CODES = new Map([
  ['PT402', 'limit_reached'],
  ['PT409', 'conflict'],
  ['PT429', 'rate_limited'],
  ['PT503', 'ai_unavailable'],
  ['40001', 'conflict'],
  ['42501', 'forbidden'],
  ['23505', 'conflict'],
  ['22023', 'invalid_input'],
  ['22P02', 'invalid_input'],
  ['PGRST116', 'not_found'],
  ['PGRST301', 'unauthorized'],
]);

/** Stable machine-readable code for the app, while logs keep the upstream code. */
export function stableErrorCode(error, status) {
  if (error instanceof RequestError && typeof error.code === 'string' && error.code.trim() !== '') {
    const mapped = UPSTREAM_ERROR_CODES.get(error.code);
    if (mapped) return mapped;
    if (/^[a-z][a-z0-9_]{1,40}$/.test(error.code)) return error.code;
  }
  return STATUS_ERROR_CODES.get(status)
    ?? (status >= 500 ? 'server_error' : 'request_failed');
}

export async function enforceRateLimit(
  db,
  bucket,
  maxRequests,
  windowSeconds,
  message = 'Too many requests. Try again shortly.',
) {
  if (!db || typeof db.consumeRateLimit !== 'function') return;
  const limit = await db.consumeRateLimit(bucket, maxRequests, windowSeconds);
  if (!limit || limit.allowed !== false) return;
  const retryAfter = Number.isInteger(limit.retryAfter) && limit.retryAfter > 0
    ? limit.retryAfter
    : windowSeconds;
  throw new RequestError(429, message, 'PT429', retryAfter);
}

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function handler(action, options = {}) {
  const logging = options.logging !== false;
  return async (request) => {
    const startedAt = nowMs();
    const requestId = requestIdFor(request);
    const route = options.route ?? safeRoute(request);
    let response;
    let status = 200;
    let errorCode;
    let errorType;
    try {
      if (request.method !== 'POST') throw new RequestError(405, 'Use POST.');
      const result = await action(request);
      response = result instanceof Response ? result : Response.json(result, { headers: { 'cache-control': 'no-store' } });
      status = response.status;
    } catch (error) {
      status = error instanceof RequestError ? error.status : 500;
      if (error instanceof RequestError) errorCode = error.code;
      errorType = error instanceof Error ? error.name : typeof error;
      const headers = { 'cache-control': 'no-store' };
      if (error instanceof RequestError && Number.isInteger(error.retryAfter) && error.retryAfter > 0) {
        headers['retry-after'] = String(error.retryAfter);
      }
      response = Response.json({
        error: stableErrorCode(error, status),
        message: status === 500 ? 'Something went wrong.' : error.message,
      }, {
        status,
        headers,
      });
    }
    response = withRequestId(response, requestId);
    if (logging) {
      recordRequest({
        requestId,
        route,
        method: request.method,
        status,
        startedAt,
        errorCode,
        errorType,
      });
    }
    return response;
  };
}

export async function input(request, maxBytes = 4096) {
  if (!request.body) throw new RequestError(400, 'Send a JSON object.');
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let raw = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new RequestError(413, 'This request is too large.');
      }
      raw += decoder.decode(value, { stream: true });
    }
    const parsed = JSON.parse(raw + decoder.decode());
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, 'Send a JSON object.');
  } finally {
    reader.releaseLock();
  }
}

function serverMessage(error) {
  return typeof error.message === 'string' && error.message.length > 0 && error.message.length <= 240
    ? error.message
    : null;
}

export function supabaseRequest({
  url,
  publicKey,
  serviceKey,
  fetcher = fetch,
  authCacheTtlMs = 30_000,
  authCacheMaxEntries = 128,
  now = () => Date.now(),
}) {
  const authCache = new Map();
  function readCachedAuth(authorization) {
    if (!(authCacheTtlMs > 0) || !(authCacheMaxEntries > 0)) return null;
    const entry = authCache.get(authorization);
    if (!entry) return null;
    if (entry.expiresAt <= now()) {
      authCache.delete(authorization);
      return null;
    }
    return entry.actor;
  }
  function storeCachedAuth(authorization, actor) {
    if (!(authCacheTtlMs > 0) || !(authCacheMaxEntries > 0)) return;
    authCache.delete(authorization);
    authCache.set(authorization, { actor, expiresAt: now() + authCacheTtlMs });
    while (authCache.size > authCacheMaxEntries) {
      const oldest = authCache.keys().next().value;
      if (oldest === undefined) break;
      authCache.delete(oldest);
    }
  }
  async function request(path, { authorization, service = false, method = 'GET', body, contentType } = {}) {
    const key = service ? serviceKey : publicKey;
    const response = await fetcher(url + path, {
      method,
      headers: {
        apikey: key,
        authorization: service ? 'Bearer ' + serviceKey : authorization,
        ...(body === undefined ? {} : { 'content-type': contentType ?? 'application/json' }),
      },
      body: body === undefined || contentType ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      const code = typeof error.code === 'string' ? error.code : null;
      const storageCode = typeof error.statusCode === 'string' ? error.statusCode : null;
      const hint = typeof error.hint === 'string' ? error.hint.trim() : null;
      const message = serverMessage(error);
      const metering = /\/rpc\/(?:reserve|finish)_ai_request(?:$|\?)/.test(path);
      const duplicate = storageCode === '409'
        || /already exists/i.test(typeof error.message === 'string' ? error.message : '');
      let status = response.status;
      let text = 'This operation is unavailable.';
      let retryAfter;
      if (code === '40001') {
        status = 409;
        text = 'The recipe has changed. Refresh it and try again.';
      } else if (code === 'PT402') {
        status = 429;
        text = message ?? 'AI allowance reached.';
      } else if (code === 'PT429') {
        status = 429;
        text = message ?? 'Too many requests. Try again shortly.';
        if (hint !== null && /^\d+$/.test(hint)) retryAfter = Number(hint);
      } else if (code === 'PT503') {
        status = 503;
        text = message ?? 'AI is temporarily unavailable.';
      } else if (code === '42501') {
        status = 403;
        text = message ?? 'Not allowed.';
      } else if (metering && (code === 'PGRST202' || code === '42883')) {
        // Metering is mandatory: a missing C10 RPC fails closed before a provider is called.
        status = 503;
        text = 'AI metering is temporarily unavailable.';
        throw new RequestError(status, text, 'ai_unavailable');
      } else if (/^PT\d{3}$/.test(code ?? '')) {
        status = Number(code.slice(2));
      } else if (duplicate) {
        status = 409;
      }
      throw new RequestError(status, text, code ?? storageCode ?? undefined, retryAfter);
    }
    if (response.status === 204) return null;
    const text = await response.text();
    return text === '' ? null : JSON.parse(text);
  }

  return {
    async authenticate(incoming, options = {}) {
      const authorization = incoming.headers.get('authorization');
      if (!/^Bearer \S+$/i.test(authorization ?? '')) throw new RequestError(401, 'Sign in first.');
      const bypassCache = options.bypassCache === true;
      const cachedActor = bypassCache ? null : readCachedAuth(authorization);
      if (cachedActor) return { actor: cachedActor, authorization };
      let actor;
      try {
        actor = await request('/auth/v1/user', { authorization });
      } catch (error) {
        if (error instanceof RequestError && (error.status === 401 || error.status === 403)) {
          throw new RequestError(401, 'Sign in first.');
        }
        throw error;
      }
      if (!uuid.test(actor?.id ?? '')) throw new RequestError(401, 'Sign in first.');
      if (!bypassCache) storeCachedAuth(authorization, actor.id);
      return { actor: actor.id, authorization };
    },
    request,
    rpc(name, body, credentials) {
      return request('/rest/v1/rpc/' + name, { ...credentials, method: 'POST', body });
    },
    async consumeRateLimit(bucket, maxRequests, windowSeconds) {
      try {
        const result = await request('/rest/v1/rpc/consume_rate_limit', {
          service: true,
          method: 'POST',
          body: { rate_bucket: bucket, max_requests: maxRequests, window_seconds: windowSeconds },
        });
        if (!result || typeof result !== 'object') return { allowed: true, retryAfter: 0 };
        if (result.allowed === false) {
          const retry = Number(result.retryAfter);
          return {
            allowed: false,
            retryAfter: Number.isFinite(retry) && retry > 0 ? Math.ceil(retry) : windowSeconds,
          };
        }
        return { allowed: true, retryAfter: 0 };
      } catch (error) {
        // Rate limiting is abusive-traffic protection, not correctness; keep serving if the
        // limiter RPC is unavailable and let the caller's own database checks decide.
        logEvent('error', 'rate_limiter_unavailable', {
          error_type: error instanceof Error ? error.name : 'unknown',
        });
        return { allowed: true, retryAfter: 0 };
      }
    },
  };
}
