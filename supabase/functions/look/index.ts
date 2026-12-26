import { RequestError, supabaseRequest } from '../_shared/backend.mjs';
import { lookHandler, openAiVision } from '../_shared/look-handler.mjs';
import { trackAi } from '../_shared/meter.mjs';

const db = supabaseRequest({
  url: Deno.env.get('SUPABASE_URL'),
  publicKey: Deno.env.get('SUPABASE_ANON_KEY'),
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
});
// An OpenRouter key, when set, is used instead of OpenAI's. Model names then look like openai/gpt-4o-mini.
const openRouterKey = Deno.env.get('OPENROUTER_API_KEY');
const apiKey = openRouterKey || Deno.env.get('OPENAI_API_KEY');
const endpoint = openRouterKey ? 'https://openrouter.ai/api/v1/chat/completions' : undefined;
const model = Deno.env.get('BUTTERTHUMB_LOOK_MODEL');
const unavailable = 'Photo checks are temporarily unavailable.';

Deno.serve(lookHandler(db, trackAi(db, model, 'look', openAiVision({ apiKey, model, endpoint }), {
  // Check configuration before reserving: a missing key or model is not a billable attempt.
  preflight() {
    if (!apiKey || !model) throw new RequestError(503, unavailable);
  },
})));
