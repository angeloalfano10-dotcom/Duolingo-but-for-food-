import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

export function loadStatus(file = process.env.SUPABASE_STATUS_ENV ?? process.argv[2]) {
  if (!file) {
    throw new Error('Set SUPABASE_STATUS_ENV to the file written by `supabase status -o env`.');
  }
  const values = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed);
    if (!match) continue;
    let value = match[2].trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }

  const apiUrl = values.API_URL ?? values.SUPABASE_URL ?? values.API_EXTERNAL_URL;
  const anonKey =
    values.ANON_KEY ??
    values.SUPABASE_ANON_KEY ??
    values.PUBLISHABLE_KEY ??
    values.SUPABASE_PUBLISHABLE_KEY;
  const serviceKey =
    values.SERVICE_ROLE_KEY ??
    values.SUPABASE_SERVICE_ROLE_KEY ??
    values.SECRET_KEY ??
    values.SUPABASE_SECRET_KEY;

  if (!apiUrl || !anonKey || !serviceKey) {
    throw new Error(
      `Could not read local Supabase settings from ${file}. Keys found: ${Object.keys(values).join(', ')}`,
    );
  }
  return {
    apiUrl: apiUrl.replace(/\/+$/, ''),
    anonKey,
    serviceKey,
  };
}

export function connect() {
  const status = loadStatus();

  async function request(path, options = {}) {
    const {
      method = 'GET',
      token,
      key = status.anonKey,
      body,
      rawBody,
      headers = {},
    } = options;
    const finalHeaders = { ...headers };
    if (key) finalHeaders.apikey = key;
    if (token) finalHeaders.Authorization = `Bearer ${token}`;
    let payload;
    if (rawBody !== undefined) {
      payload = rawBody;
    } else if (body !== undefined) {
      if (!finalHeaders['Content-Type'] && !finalHeaders['content-type']) {
        finalHeaders['Content-Type'] = 'application/json';
      }
      payload = JSON.stringify(body);
    }
    const response = await fetch(`${status.apiUrl}${path}`, {
      method,
      headers: finalHeaders,
      body: payload,
    });
    const text = await response.text();
    let json = null;
    try {
      json = text === '' ? null : JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: response.status, ok: response.ok, text, json };
  }

  function rpc(name, { token, key = status.anonKey, body } = {}) {
    return request(`/rest/v1/rpc/${name}`, { method: 'POST', token, key, body });
  }

  return { ...status, request, rpc };
}

export function expect(condition, message) {
  if (!condition) throw new Error(message);
}

export function expectStatus(response, allowed, label) {
  const statuses = Array.isArray(allowed) ? allowed : [allowed];
  if (!statuses.includes(response.status)) {
    throw new Error(
      `${label}: expected HTTP ${statuses.join(' or ')}, got ${response.status}: ${response.text.slice(0, 500)}`,
    );
  }
}

export async function createConfirmedUser(client, email) {
  const password = `qa-${randomUUID()}`;
  const response = await client.request('/auth/v1/admin/users', {
    method: 'POST',
    key: client.serviceKey,
    token: client.serviceKey,
    body: { email, password, email_confirm: true },
  });
  expectStatus(response, [200, 201], `Auth admin create user ${email}`);
  const user = response.json?.user ?? response.json;
  expect(user && typeof user.id === 'string', `Auth admin create returned no user id: ${response.text}`);
  return { id: user.id, email, password };
}

export async function signIn(client, email, password) {
  const response = await client.request('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: { email, password },
  });
  expectStatus(response, 200, `Auth password sign-in for ${email}`);
  expect(
    typeof response.json?.access_token === 'string' && response.json.access_token !== '',
    `Auth sign-in returned no access token for ${email}`,
  );
  return response.json.access_token;
}

export { randomUUID };
