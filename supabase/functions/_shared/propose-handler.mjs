import { enforceRateLimit, handler, input, RequestError, uuid } from './backend.mjs';
import { proposeRecipeEdits } from './living-recipe.mjs';

export function proposeHandler(db, meter = (_context, generate) => generate()) {
  return handler(async (request) => {
    const caller = await db.authenticate(request);
    await enforceRateLimit(db, 'ai-burst:living_recipe:' + caller.actor, 20, 10,
      'Too many recipe drafts. Try again shortly.');
    const { cookId, feedback } = await input(request);
    if (typeof cookId !== 'string' || !uuid.test(cookId) || typeof feedback !== 'string' || feedback.length > 1000) {
      throw new RequestError(400, 'Choose a cook and send a short note.');
    }
    const context = await db.rpc('get_proposal_context', { cook: cookId }, caller);
    if (!context?.version?.id) throw new RequestError(404, 'This cook has no available recipe.');
    const { version, cookVersionId, householdId, dishId } = context;
    if (cookVersionId && cookVersionId !== version.id) {
      throw new RequestError(409, 'This cook used an older recipe. Refresh to see the current version.');
    }

    const allergies = (Array.isArray(context.allergies) ? context.allergies : [])
      .filter((value) => typeof value === 'string')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean);
    const draft = await meter({
      caller, household: householdId, dish: dishId,
    }, () => proposeRecipeEdits({ version, feedback, allergies }));
    return db.rpc('create_recipe_proposal', {
      actor: caller.actor,
      cook: cookId,
      expected_base: version.id,
      edits: draft.changes,
      explanation: draft.reason,
      confidence_level: draft.confidence,
    }, { service: true });
  });
}
