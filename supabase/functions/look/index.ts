import { RequestError, supabaseRequest } from '../_shared/backend.mjs';
import { lookAnswer, lookHandler, openAiVision } from '../_shared/look-handler.mjs';
import { trackAi } from '../_shared/meter.mjs';

const db = supabaseRequest({
  url: Deno.env.get('SUPABASE_URL'),
  publicKey: Deno.env.get('SUPABASE_ANON_KEY'),
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
});
const apiKey = Deno.env.get('OPENAI_API_KEY');
const model = Deno.env.get('BUTTERTHUMB_LOOK_MODEL');
const unavailable = 'Photo checks are temporarily unavailable.';

Deno.serve(lookHandler(db, trackAi(db, model, 'look', openAiVision({ apiKey, model }), {
  // Check configuration before reserving: a missing key or model is not a billable attempt.
  preflight() {
    if (!apiKey || !model) throw new RequestError(503, unavailable, 'ai_unavailable');
  },
  // Store only the server-authored answer for idempotent replay, never raw provider text.
  idempotentResponse(result: { verdict?: unknown }) {
    return lookAnswer(result?.verdict);
  },
})));
