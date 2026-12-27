// Structured JSON request logging with correlation IDs.
// Logs only safe operational fields (route, status, duration, error code/type, request id):
// never request bodies, photos, tokens, emails or household/user identifiers.

const SAFE_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

function newRequestId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function requestIdFor(request) {
  const raw = request?.headers?.get('x-request-id') ?? request?.headers?.get('x-correlation-id');
  const value = typeof raw === 'string' ? raw.trim() : '';
  return SAFE_REQUEST_ID.test(value) ? value : newRequestId();
}

export function safeRoute(request) {
  try {
    const path = new URL(request.url).pathname;
    return path.length > 160 ? path.slice(0, 160) : path;
  } catch {
    return 'unknown';
  }
}

export function elapsedMs(startedAt) {
  const now = typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
  return Math.max(0, Math.round((now - startedAt) * 10) / 10);
}

export function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function logEvent(level, event, fields = {}) {
  const entry = { ts: new Date().toISOString(), level, event };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) entry[key] = value;
  }
  const line = JSON.stringify(entry);
  if (level === 'error') console.error(line);
  else console.log(line);
}

export function recordRequest({
  requestId, route, method, status, startedAt, errorCode, errorType,
}) {
  const level = status >= 500 ? 'error' : 'info';
  logEvent(level, 'http_request', {
    request_id: requestId,
    route,
    method,
    status,
    duration_ms: elapsedMs(startedAt),
    error_code: errorCode,
    error_type: errorType,
  });
}

export function withRequestId(response, requestId) {
  try {
    response.headers.set('x-request-id', requestId);
    return response;
  } catch {
    const headers = new Headers(response.headers);
    headers.set('x-request-id', requestId);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
}

// Wrap an entry point that does not use backend.mjs handler() (import-recipe currently has its
// own CORS/body flow). Adds a correlation header and one structured request log line.
export function observe(route, action, { logging = true } = {}) {
  return async (request) => {
    const startedAt = nowMs();
    const requestId = requestIdFor(request);
    let response;
    let errorCode;
    let errorType;
    try {
      response = await action(request);
    } catch (error) {
      errorCode = error && typeof error === 'object' && typeof error.code === 'string'
        ? error.code
        : undefined;
      errorType = error instanceof Error ? error.name : typeof error;
      if (logging) {
        recordRequest({
          requestId,
          route,
          method: request.method,
          status: 500,
          startedAt,
          errorCode,
          errorType,
        });
      }
      throw error;
    }
    const status = response?.status ?? 200;
    const finalResponse = withRequestId(response, requestId);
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
    return finalResponse;
  };
}
