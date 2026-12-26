import { supabaseRequest } from '../_shared/backend.mjs';
import { trackAi } from '../_shared/meter.mjs';
import { proposeHandler } from '../_shared/propose-handler.mjs';

const db = supabaseRequest({
  url: Deno.env.get('SUPABASE_URL'),
  publicKey: Deno.env.get('SUPABASE_ANON_KEY'),
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
});
Deno.serve(proposeHandler(db, trackAi(db, 'local-rules', 'living_recipe')));
