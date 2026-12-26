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
    const query = new URLSearchParams({ id: 'eq.' + cookId, select: 'dish_id,version_id,household_id' });
    const [cook] = await db.request('/rest/v1/cooks?' + query, caller);
    if (!cook?.dish_id) throw new RequestError(404, 'This cook has no available recipe.');
    const recipe = await db.rpc('get_recipe', { dish: cook.dish_id }, caller);
    const version = recipe?.version;
    if (!version?.id) throw new RequestError(404, 'This cook has no available recipe.');
    if (cook.version_id && cook.version_id !== version.id) {
      throw new RequestError(409, 'This cook used an older recipe. Refresh to see the current version.');
    }

    const people = await db.request('/rest/v1/people?' + new URLSearchParams({
      household_id: 'eq.' + cook.household_id, select: 'allergies',
    }), caller);
    const allergies = (Array.isArray(people) ? people : [])
      .flatMap((person) => (Array.isArray(person?.allergies) ? person.allergies : []))
      .filter((value) => typeof value === 'string')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean);
    const draft = await meter({
      caller, household: cook.household_id, dish: cook.dish_id,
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
