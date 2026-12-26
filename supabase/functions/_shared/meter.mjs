const service = { service: true };

function tokenCount(raw) {
  return Number.isInteger(raw) && raw >= 0 && raw <= 2147483647 ? raw : null;
}

export function trackAi(db, model, operation, action) {
  return async (context, generate = action) => {
    const id = await db.rpc('reserve_ai_request', {
      actor: context.caller.actor,
      household: context.household,
      operation,
      model_name: model,
      ...(context.dish ? { dish: context.dish } : {}),
    }, service);

    let result;
    try {
      result = await generate(context);
    } catch (error) {
      await db.rpc('finish_ai_request', { request_id: id, result: 'failed', tokens_in: null, tokens_out: null }, service);
      throw error;
    }

    const local = model === 'local-rules';
    const answered = local || ['ready', 'not_yet', 'fix_it'].includes(result.verdict);
    await db.rpc('finish_ai_request', {
      request_id: id,
      result: answered ? 'answered' : 'unanswered',
      tokens_in: local ? 0 : tokenCount(result.usage?.prompt_tokens),
      tokens_out: local ? 0 : tokenCount(result.usage?.completion_tokens),
    }, service);
    return result;
  };
}
