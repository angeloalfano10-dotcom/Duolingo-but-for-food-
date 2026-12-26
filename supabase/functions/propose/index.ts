import { supabaseRequest } from '../_shared/backend.mjs';
import { proposeHandler } from '../_shared/propose-handler.mjs';

Deno.serve(proposeHandler(supabaseRequest({
  url: Deno.env.get('SUPABASE_URL'),
  publicKey: Deno.env.get('SUPABASE_ANON_KEY'),
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
})));
