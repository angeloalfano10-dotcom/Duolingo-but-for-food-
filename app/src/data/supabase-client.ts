// Structural boundary around a configured, authenticated Supabase client.
// The app creates one real @supabase/supabase-js client (anon key + persisted session) and
// passes it in; app/src/data never stores keys or imports its own copy of the SDK.

import { DataError, errorCode, errorMessage, errorStatus, fromRemoteError } from './errors.ts';

export interface RemoteError {
  code?: string;
  message: string;
  status?: number;
  details?: string;
  hint?: string;
  context?: {
    status?: number;
    json?: () => Promise<unknown>;
    text?: () => Promise<string>;
  } | null;
}

export interface RemoteResponse<T = unknown> {
  data: T | null;
  error?: RemoteError;
}

export interface DataClient {
  rpc(...args: any[]): any;
  from(...args: any[]): any;
  storage: { from(bucket: string): any };
  functions: { invoke(...args: any[]): any };
  auth: any;
  channel(...args: any[]): any;
  removeChannel?(channel: unknown): unknown;
}

export function asDataClient(client: unknown): DataClient {
  if (!client || typeof client !== 'object') {
    throw new DataError('invalid_input', 'A Supabase client is required.');
  }
  const candidate = client as Partial<DataClient>;
  if (
    typeof candidate.rpc !== 'function' ||
    typeof candidate.from !== 'function' ||
    typeof candidate.functions?.invoke !== 'function' ||
    typeof candidate.storage?.from !== 'function'
  ) {
    throw new DataError('invalid_input', 'The object passed as a Supabase client is incomplete.');
  }
  return candidate as DataClient;
}

function normalizeError(error: unknown): RemoteError {
  const status = errorStatus(error);
  const message = errorMessage(error, 'The network is unavailable.');
  const raw = error && typeof error === 'object' ? (error as { code?: unknown; details?: unknown; hint?: unknown }) : {};
  return {
    message,
    ...(typeof raw.code === 'string' ? { code: raw.code } : {}),
    ...(typeof raw.details === 'string' ? { details: raw.details } : {}),
    ...(typeof raw.hint === 'string' ? { hint: raw.hint } : {}),
    ...(status !== undefined ? { status } : {}),
  };
}

export type RpcInvoker = (name: string, args: Record<string, unknown>) => Promise<RemoteResponse>;

/** Raw RPC invoker for cookRemote/listRemote: responses stay in `{ data, error }` form. */
export function createRpc(client: DataClient): RpcInvoker {
  return async (name, args) => {
    try {
      const result = await client.rpc(name, args);
      const error = result?.error;
      return {
        data: result?.data ?? null,
        ...(error ? { error: normalizeError(error) } : {}),
      };
    } catch (error) {
      return { data: null, error: normalizeError(error) };
    }
  };
}

export async function rpcOrThrow<T>(
  client: DataClient,
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  let result: { data?: unknown; error?: unknown };
  try {
    result = await client.rpc(name, args);
  } catch (error) {
    throw fromRemoteError(error, `${name} failed.`);
  }
  if (result?.error) throw fromRemoteError(result.error, `${name} failed.`);
  return (result?.data ?? null) as T;
}

function isMachineCode(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_.:-]{1,63}$/.test(value);
}

function bodyErrorCode(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const value = body as { code?: unknown; error?: unknown };
  if (isMachineCode(value.code)) return value.code;
  if (isMachineCode(value.error)) return value.error;
  return undefined;
}

function bodyErrorMessage(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const value = body as { error?: unknown; message?: unknown };
  if (typeof value.message === 'string' && value.message.trim() !== '') return value.message;
  if (typeof value.error === 'string' && value.error.trim() !== '' && !isMachineCode(value.error)) {
    return value.error;
  }
  return undefined;
}

async function readErrorBody(error: RemoteError): Promise<unknown> {
  const context = error.context;
  if (!context) return undefined;
  try {
    if (typeof context.json === 'function') {
      const source = typeof (context as { clone?: () => unknown }).clone === 'function'
        ? ((context as { clone: () => typeof context }).clone() as typeof context)
        : context;
      return await source.json?.();
    }
    if (typeof context.text === 'function') {
      const text = await context.text();
      try {
        return JSON.parse(text);
      } catch {
        return undefined;
      }
    }
  } catch {
    // A non-JSON error body still maps through its HTTP status.
  }
  return undefined;
}

export async function invokeFunction<T>(
  client: DataClient,
  name: string,
  body: Record<string, unknown> | ArrayBuffer = {},
  headers?: Record<string, string>,
): Promise<T> {
  let result: { data?: unknown; error?: unknown };
  try {
    result = await client.functions.invoke(name, headers ? { body, headers } : { body });
  } catch (error) {
    throw fromRemoteError(error, `The ${name} request failed.`);
  }

  if (result?.error) {
    const raw = result.error;
    const error = normalizeError(raw);
    const detail = await readErrorBody(raw as RemoteError);
    const remoteCode = bodyErrorCode(detail) ?? (raw as { code?: string }).code;
    const message = bodyErrorMessage(detail) ?? error.message;
    const mapped = fromRemoteError(
      {
        code: remoteCode ?? error.code,
        message,
        status: error.status ?? errorStatus(raw),
      },
      `The ${name} request failed.`,
    );
    if (remoteCode && !mapped.remoteCode) {
      throw new DataError(mapped.code, mapped.message, {
        status: mapped.status,
        remoteCode,
        cause: raw,
      });
    }
    throw mapped;
  }

  let data = result?.data;
  if (typeof Response !== 'undefined' && data instanceof Response) {
    const contentType = data.headers.get('content-type') ?? '';
    if (contentType.includes('json') || name === 'account-export') {
      try {
        data = await data.json();
      } catch {
        throw new DataError('invalid_response', `The ${name} response was not JSON.`);
      }
    } else {
      data = await data.text();
    }
  }
  if (typeof data === 'string' && data.trim() !== '') {
    try {
      data = JSON.parse(data);
    } catch {
      // account-export-like raw JSON strings are expected to parse; other strings stay text.
      if (name === 'account-export') {
        throw new DataError('invalid_response', 'The account export was not JSON.');
      }
    }
  }
  return data as T;
}

function unauthorized(error: unknown): boolean {
  if (!error) return false;
  return errorStatus(error) === 401 || errorCode(error) === 'PGRST301';
}

function unauthorizedResult(result: unknown): boolean {
  if (!result || typeof result !== 'object') return false;
  return unauthorized((result as { error?: unknown }).error);
}

/**
 * Wraps a Supabase client so a request that fails with HTTP 401 refreshes the session once and
 * retries the same request. Concurrent 401s share one refresh. This covers PostgREST queries,
 * RPCs, Edge Functions and signed URL creation, while leaving auth/channel calls untouched.
 */
export function withSessionRefresh(
  client: DataClient,
  refresh: () => Promise<boolean>,
  assertCurrent?: () => void,
): DataClient {
  let refreshInFlight: Promise<boolean> | null = null;

  async function attemptRefresh(): Promise<boolean> {
    if (!refreshInFlight) {
      const pending = Promise.resolve()
        .then(() => refresh())
        .then((ok) => ok === true, () => false);
      refreshInFlight = pending;
      pending.then(() => {
        if (refreshInFlight === pending) refreshInFlight = null;
      });
    }
    return await refreshInFlight;
  }

  async function runWithRefresh<T>(operation: () => Promise<T>): Promise<T> {
    // Check the bound actor before every attempt and before returning data. A refreshed
    // session may belong to a different account; never replay a stale request under it.
    async function guardedOperation(): Promise<T> {
      assertCurrent?.();
      const response = await operation();
      assertCurrent?.();
      return response;
    }
    assertCurrent?.();
    let result: T;
    try {
      result = await guardedOperation();
    } catch (error) {
      if (unauthorized(error) && await attemptRefresh()) return await guardedOperation();
      assertCurrent?.();
      throw error;
    }
    assertCurrent?.();
    if (unauthorizedResult(result) && await attemptRefresh()) return await guardedOperation();
    assertCurrent?.();
    return result;
  }

  function wrapStorageBucket(bucket: any): any {
    if (!bucket || typeof bucket !== 'object') return bucket;
    return new Proxy(bucket, {
      get(target, property, receiver) {
        const value = Reflect.get(target, property, receiver);
        if (typeof value !== 'function') return value;
        if (property === 'createSignedUrl' || property === 'createSignedUrls') {
          return (...args: unknown[]) => runWithRefresh(() => Promise.resolve(value.apply(target, args)));
        }
        return value.bind(target);
      },
    });
  }

  function wrapFrom(table: string, rest: unknown[]): any {
    const calls: Array<[string, unknown[]]> = [];
    function build(): any {
      let query = (client.from as (...args: unknown[]) => any)(table, ...rest);
      for (const [method, args] of calls) query = query[method](...args);
      return query;
    }
    const execute = () => runWithRefresh(async () => await build());
    const builder: any = new Proxy({}, {
      get(_target, property) {
        if (property === 'then') {
          return (onFulfilled?: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) =>
            execute().then(onFulfilled, onRejected);
        }
        if (property === 'catch') return (onRejected?: (reason: unknown) => unknown) => execute().catch(onRejected);
        if (property === 'finally') return (onFinally?: () => void) => execute().finally(onFinally);
        if (typeof property !== 'string') return undefined;
        return (...args: unknown[]) => {
          calls.push([property, args]);
          return builder;
        };
      },
    });
    return builder;
  }

  const wrapped: DataClient = {
    rpc(...args: unknown[]) {
      return runWithRefresh(() => Promise.resolve(client.rpc(...args)));
    },
    from(table: string, ...rest: unknown[]) {
      return wrapFrom(table, rest);
    },
    storage: {
      from(bucket: string) {
        return wrapStorageBucket(client.storage.from(bucket));
      },
    },
    functions: {
      invoke(...args: unknown[]) {
        return runWithRefresh(() => Promise.resolve(client.functions.invoke(...args)));
      },
    },
    auth: client.auth,
    channel(...args: unknown[]) {
      return client.channel(...args);
    },
  };
  if (typeof client.removeChannel === 'function') {
    wrapped.removeChannel = (channel: unknown) => client.removeChannel!(channel);
  }
  return wrapped;
}
