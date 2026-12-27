// C10 import metering boundary for the import-recipe Edge Function.
// Kept dependency-free so it can be tested with `deno test` without a database or provider.
//
// In production the database is the single gate: reserve_ai_request checks membership, the
// global AI off switch, the plan allowance and the model rate before the provider is called.
// A missing metering RPC therefore fails closed (503) unless a deployment explicitly opts into
// unmetered photo import for a pre-C10 stack with IMPORT_ALLOW_UNMETERED=true.

export interface RpcError {
  code?: string;
  message?: string;
}

export interface RpcAdmin {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: RpcError | null }>;
}

export interface ReserveOptions {
  allowUnmetered?: boolean;
}

export interface ReserveResult {
  requestId: string | null;
  error: RpcError | null;
}

export interface MeterFailure {
  status: number;
  body: { error: string; message: string };
}

export function isMissingRpc(error: RpcError | null, functionName: string): boolean {
  if (!error) return false;
  const message = error.message ?? '';
  if (!message.toLowerCase().includes(functionName.toLowerCase())) return false;
  return (
    error.code === 'PGRST202' ||
    error.code === '42883' ||
    /could not find the function/i.test(message)
  );
}

export async function reserveImportRequest(
  admin: RpcAdmin,
  actor: string,
  household: string,
  model: string,
  options: ReserveOptions = {},
): Promise<ReserveResult> {
  const { data, error } = await admin.rpc('reserve_ai_request', {
    actor,
    household,
    operation: 'import',
    model_name: model,
  });
  if (error) {
    if (isMissingRpc(error, 'reserve_ai_request')) {
      if (options.allowUnmetered === true) return { requestId: null, error: null };
      return {
        requestId: null,
        error: { code: 'PT503', message: 'AI metering is not deployed.' },
      };
    }
    return { requestId: null, error };
  }
  if (typeof data !== 'string' || data === '') {
    return {
      requestId: null,
      error: { code: 'meter_failed', message: 'AI metering returned no reservation.' },
    };
  }
  return { requestId: data, error: null };
}

export interface ImportRequestLimits {
  maxInputTokens: number;
  maxOutputTokens: number;
  maxAttempts: number;
}

export interface LimitsResult {
  limits: ImportRequestLimits | null;
  error: RpcError | null;
}

export async function getImportRequestLimits(
  admin: RpcAdmin,
  requestId: string | null,
): Promise<LimitsResult> {
  if (requestId === null) return { limits: null, error: null };
  const { data, error } = await admin.rpc('ai_request_limits', { p_request_id: requestId });
  if (error) {
    if (isMissingRpc(error, 'ai_request_limits')) {
      return {
        limits: null,
        error: { code: 'PT503', message: 'AI request bounds are not deployed.' },
      };
    }
    return { limits: null, error };
  }
  const value = data as Record<string, unknown> | null;
  if (
    !value ||
    !Number.isInteger(value.maxInputTokens) ||
    !Number.isInteger(value.maxOutputTokens) ||
    (value.maxOutputTokens as number) <= 0 ||
    !Number.isInteger(value.maxAttempts) ||
    (value.maxAttempts as number) < 1
  ) {
    return {
      limits: null,
      error: { code: 'meter_failed', message: 'AI request bounds are missing.' },
    };
  }
  return {
    limits: {
      maxInputTokens: value.maxInputTokens as number,
      maxOutputTokens: value.maxOutputTokens as number,
      maxAttempts: value.maxAttempts as number,
    },
    error: null,
  };
}

export interface FinishOptions {
  attempts?: number;
  retryDelayMs?: number;
}

export async function finishImportRequest(
  admin: RpcAdmin,
  requestId: string | null,
  outcome: 'answered' | 'failed',
  usage?: { promptTokens: number | null; completionTokens: number | null },
  options: FinishOptions = {},
): Promise<RpcError | null> {
  if (requestId === null) return null;
  const attempts = Number.isInteger(options.attempts) && (options.attempts as number) >= 1
    ? Math.min(options.attempts as number, 5)
    : 3;
  const retryDelayMs = typeof options.retryDelayMs === 'number' && options.retryDelayMs >= 0
    ? options.retryDelayMs
    : 100;
  let lastError: RpcError | null = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const { error } = await admin.rpc('finish_ai_request', {
        request_id: requestId,
        result: outcome,
        tokens_in: usage?.promptTokens ?? null,
        tokens_out: usage?.completionTokens ?? null,
      });
      if (!error) return null;
      lastError = error;
    } catch (error) {
      lastError = {
        code: 'finish_failed',
        message: error instanceof Error ? error.message : 'AI metering finish failed.',
      };
    }
    if (attempt < attempts && retryDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt));
    }
  }
  return lastError;
}

export function meterFailure(error: RpcError): MeterFailure {
  const message = error.message ?? 'Import metering failed.';
  if (error.code === 'PT402') return { status: 429, body: { error: 'limit_reached', message } };
  if (error.code === 'PT503') return { status: 503, body: { error: 'ai_unavailable', message } };
  if (error.code === '42501') return { status: 403, body: { error: 'forbidden', message } };
  return { status: 500, body: { error: 'meter_failed', message } };
}
