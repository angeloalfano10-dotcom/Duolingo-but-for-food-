export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function handler(action) {
  return async (request) => {
    try {
      if (request.method !== 'POST') throw new RequestError(405, 'Use POST.');
      const result = await action(request);
      return result instanceof Response ? result : Response.json(result, { headers: { 'cache-control': 'no-store' } });
    } catch (error) {
      const status = error instanceof RequestError ? error.status : 500;
      if (status === 500) console.error('Butterthumb request failed', error instanceof Error ? error.name : 'unknown error');
      return Response.json({ error: status === 500 ? 'Something went wrong.' : error.message }, {
        status,
        headers: { 'cache-control': 'no-store' },
      });
    }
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

export function supabaseRequest({ url, publicKey, serviceKey, fetcher = fetch }) {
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
      const status = error.code === '40001' ? 409 : response.status;
      throw new RequestError(status, status === 409 ? 'The recipe has changed. Refresh it and try again.' : 'This operation is unavailable.');
    }
    return response.status === 204 ? null : response.json();
  }

  return {
    async authenticate(incoming) {
      const authorization = incoming.headers.get('authorization');
      if (!/^Bearer \S+$/i.test(authorization ?? '')) throw new RequestError(401, 'Sign in first.');
      const actor = await request('/auth/v1/user', { authorization });
      if (!uuid.test(actor?.id ?? '')) throw new RequestError(401, 'Sign in first.');
      return { actor: actor.id, authorization };
    },
    request,
    rpc(name, body, credentials) {
      return request('/rest/v1/rpc/' + name, { ...credentials, method: 'POST', body });
    },
  };
}
