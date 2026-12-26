// Supabase Edge Function: import-recipe (task C5).
//
// Takes pasted text, a link, or a photo transcription, turns it into a draft recipe with the
// shared parser, and saves version 1 through the C3 `create_recipe` RPC using the service
// role. The caller's session is verified first and their user id is passed as the actor, so
// the database still checks household membership.
//
// Request body:
//   { householdId, text }                         pasted text
//   { householdId, url }                          a recipe link the function fetches itself
//   { householdId, photoText, photoKey?, photoUri? }  photo transcription (OCR on the device)
// Response: { dishId, draft } or { error, message }.

import { createClient } from 'npm:@supabase/supabase-js@2';

import { ImportError, parseRecipeText, toCreateRecipeArgs } from '@butterthumb/ai/import';
import { fetchPageText } from '@butterthumb/ai/import/web';

const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'content-type': 'application/json' },
  });
}

interface ImportRequest {
  householdId?: string;
  text?: string;
  url?: string;
  photoText?: string;
  photoKey?: string;
  photoUri?: string;
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (token === '') return json({ error: 'unauthorized' }, 401);

  const admin = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false } },
  );

  const { data: userData, error: userError } = await admin.auth.getUser(token);
  if (userError || !userData.user) return json({ error: 'unauthorized' }, 401);

  let body: ImportRequest;
  try {
    body = (await request.json()) as ImportRequest;
  } catch {
    return json({ error: 'bad_request', message: 'Send JSON.' }, 400);
  }
  if (typeof body.householdId !== 'string' || body.householdId === '') {
    return json({ error: 'bad_request', message: 'householdId is required.' }, 400);
  }

  let sourceText = '';
  const options: { sourceUrl?: string; photoUri?: string } = {};
  if (typeof body.text === 'string') sourceText = body.text;
  else if (typeof body.photoText === 'string') sourceText = body.photoText;
  else if (typeof body.url === 'string') {
    try {
      sourceText = await fetchPageText(body.url);
    } catch {
      sourceText = '';
    }
  } else {
    return json({ error: 'bad_request', message: 'Send text, url or photoText.' }, 400);
  }
  if (typeof body.url === 'string' && body.url !== '') options.sourceUrl = body.url;
  if (typeof body.photoUri === 'string' && body.photoUri !== '') options.photoUri = body.photoUri;

  try {
    const draft = parseRecipeText(sourceText, options);
    const args = toCreateRecipeArgs(draft, typeof body.photoKey === 'string' ? body.photoKey : null);
    const { data: dishId, error } = await admin.rpc('create_recipe', {
      actor: userData.user.id,
      household: body.householdId,
      ...args,
    });
    if (error) {
      return json({ error: 'save_failed', message: error.message }, 400);
    }
    return json({ dishId, draft });
  } catch (err) {
    if (err instanceof ImportError) {
      return json({ error: err.code, message: err.message }, 422);
    }
    return json({ error: 'import_failed', message: String(err) }, 500);
  }
});
