import { supabaseRequest } from '../_shared/backend.mjs';
import { photoUploadHandler } from '../_shared/privacy.mjs';

const url = Deno.env.get('SUPABASE_URL');
Deno.serve(photoUploadHandler(supabaseRequest({
  url, publicKey: Deno.env.get('SUPABASE_ANON_KEY'),
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
})));
