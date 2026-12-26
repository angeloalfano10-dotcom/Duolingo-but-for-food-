import { supabaseRequest } from '../_shared/backend.mjs';
import { lookHandler, openAiVision } from '../_shared/look-handler.mjs';
import { trackAi } from '../_shared/meter.mjs';

const db = supabaseRequest({
  url: Deno.env.get('SUPABASE_URL'),
  publicKey: Deno.env.get('SUPABASE_ANON_KEY'),
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
});
const model = Deno.env.get('BUTTERTHUMB_LOOK_MODEL');
Deno.serve(lookHandler(db, trackAi(db, model, 'look', openAiVision({
  apiKey: Deno.env.get('OPENAI_API_KEY'), model,
}))));
