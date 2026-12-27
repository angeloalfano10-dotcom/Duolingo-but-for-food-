import { RequestError } from './backend.mjs';
import { replayResult } from './ai-idempotency.mjs';
import { logEvent } from './observability.mjs';

const service = { service: true };

function tokenCount(raw) {
  return Number.isInteger(raw) && raw >= 0 && raw <= 2147483647 ? raw : null;
}

function usageTokens(usage) {
  return {
    input: tokenCount(usage?.prompt_tokens ?? usage?.promptTokens ?? usage?.input_tokens ?? usage?.inputTokens),
    output: tokenCount(usage?.completion_tokens ?? usage?.completionTokens ?? usage?.output_tokens ?? usage?.outputTokens),
  };
}

function errorTokens(error) {
  for (const usage of [error?.usage, error?.cause?.usage, error?.providerUsage]) {
    if (usage && typeof usage === 'object') return usageTokens(usage);
  }
  return { input: null, output: null };
}

function defaultAnswered(operation, result) {
  if (operation === 'import') return typeof result?.text === 'string' && result.text.trim() !== '';
  return ['ready', 'not_yet', 'fix_it'].includes(result?.verdict);
}

async function requestLimits(db, id, model) {
  if (model === 'local-rules') return null;
  const limits = await db.rpc('ai_request_limits', { p_request_id: id }, service);
  if (!limits || typeof limits !== 'object'
      || !Number.isInteger(limits.maxOutputTokens) || limits.maxOutputTokens <= 0
      || !Number.isInteger(limits.maxAttempts) || limits.maxAttempts < 1) {
    throw new RequestError(503, 'AI request limits are unavailable.', 'ai_unavailable');
  }
  return limits;
}

export function trackAi(db, model, operation, action, options = {}) {
  return async (context, generate = action) => {
    // A provider configuration problem must fail before reserving, so it does not consume an
    // allowance for a call the provider never saw.
    if (typeof options.preflight === 'function') await options.preflight(context);
    if (typeof model !== 'string' || model.trim() === '') {
      throw new RequestError(503, 'AI provider is not configured.', 'ai_unavailable');
    }

    const mutationId = typeof context.idempotency?.mutationId === 'string'
      ? context.idempotency.mutationId
      : null;
    const idempotent = mutationId !== null;
    let id;
    if (idempotent) {
      const begun = await db.rpc('begin_ai_request_idempotent', {
        p_actor: context.caller.actor,
        p_household: context.household,
        p_operation: operation,
        p_model_name: model,
        p_dish: context.dish ?? null,
        p_mutation_id: mutationId,
      }, service);
      if (begun?.replay === true) return replayResult(begun.response);
      if (begun?.pending === true) {
        throw new RequestError(
          429,
          'This request is already in progress. Try again shortly.',
          'PT429',
          1,
        );
      }
      id = begun?.requestId;
    } else {
      id = await db.rpc('reserve_ai_request', {
        actor: context.caller.actor,
        household: context.household,
        operation,
        model_name: model,
        ...(context.dish ? { dish: context.dish } : {}),
      }, service);
    }
    if (typeof id !== 'string' || id.trim() === '') {
      throw new RequestError(503, 'AI metering returned no reservation.', 'ai_unavailable');
    }

    let result;
    try {
      // Provider calls must use the stored reservation bounds, not just the hold calculation.
      const limits = await requestLimits(db, id, model);
      result = await generate({ ...context, limits });
    } catch (error) {
      const tokens = errorTokens(error);
      try {
        if (idempotent) {
          await db.rpc('complete_ai_request_idempotent', {
            p_request_id: id,
            p_result: 'failed',
            p_tokens_in: tokens.input,
            p_tokens_out: tokens.output,
            p_actor: context.caller.actor,
            p_feature: operation,
            p_mutation_id: mutationId,
            p_response: null,
          }, service);
        } else {
          await db.rpc('finish_ai_request', {
            request_id: id,
            result: 'failed',
            tokens_in: tokens.input,
            tokens_out: tokens.output,
          }, service);
        }
      } catch (finishError) {
        logEvent('error', 'ai_metering_finish_failed', {
          error_type: finishError instanceof Error ? finishError.name : 'unknown',
        });
      }
      throw error;
    }

    const local = model === 'local-rules';
    const answered = local || (
      typeof options.answered === 'function'
        ? options.answered(result)
        : defaultAnswered(operation, result)
    );
    const tokens = local ? { input: 0, output: 0 } : usageTokens(result?.usage);
    const outcome = answered ? 'answered' : 'unanswered';
    // The reservation row already counts against the allowance; finishing records outcome and
    // tokens. If finishing fails, the request stays pending and the error propagates fail-closed.
    if (idempotent) {
      const response = typeof options.idempotentResponse === 'function'
        ? options.idempotentResponse(result)
        : result;
      await db.rpc('complete_ai_request_idempotent', {
        p_request_id: id,
        p_result: outcome,
        p_tokens_in: tokens.input,
        p_tokens_out: tokens.output,
        p_actor: context.caller.actor,
        p_feature: operation,
        p_mutation_id: mutationId,
        p_response: response ?? null,
      }, service);
    } else {
      await db.rpc('finish_ai_request', {
        request_id: id,
        result: outcome,
        tokens_in: tokens.input,
        tokens_out: tokens.output,
      }, service);
    }
    return result;
  };
}
