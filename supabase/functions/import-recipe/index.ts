// Supabase Edge Function: import-recipe (task C5).
//
// Turns pasted text, a recipe link or a recipe photo into a draft recipe with the shared
// parser, and saves version 1 through the C3 `create_recipe` RPC using the service role.
// Everything is checked in this order: the caller's session (auth.getUser), membership of
// the household they name, then the source is read and parsed. The service-role key never
// leaves the server and the verified user id is passed to the database as the actor, so
// create_recipe's own membership check still applies.
//
// Request body (one of):
//   { householdId, text }                              pasted text
//   { householdId, url }                               a recipe link, fetched by the function
//   { householdId, photoText, photoKey?, photoUri? }   transcription made on the device
//   { householdId, photoBase64, mediaType, photoKey? } a photo sent to the vision provider
// Response: 200 { dishId, draft }, or { error, message } with 4xx/5xx.

import { createClient } from 'npm:@supabase/supabase-js@2';

import {
  ImportError,
  MissingCredentialsError,
  TranscriptionError,
  parseRecipeText,
  toCreateRecipeArgs,
  transcribePhoto,
} from '@butterthumb/ai/import';
import { UnsafeUrlError, fetchPageText } from '@butterthumb/ai/import/web';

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

interface ImportRequestBody {
  householdId?: string;
  text?: string;
  url?: string;
  photoText?: string;
  photoBase64?: string;
  mediaType?: string;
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

  // 1. Who is calling?
  const { data: userData, error: userError } = await admin.auth.getUser(token);
  if (userError || !userData.user) return json({ error: 'unauthorized' }, 401);
  const actor = userData.user.id;

  let body: ImportRequestBody;
  try {
    body = (await request.json()) as ImportRequestBody;
  } catch {
    return json({ error: 'bad_request', message: 'Send JSON.' }, 400);
  }
  if (typeof body.householdId !== 'string' || body.householdId === '') {
    return json({ error: 'bad_request', message: 'householdId is required.' }, 400);
  }

  // 2. Does the caller belong to that household? Checked before any fetch or provider call.
  const { data: membership, error: membershipError } = await admin
    .from('household_members')
    .select('household_id')
    .eq('household_id', body.householdId)
    .eq('user_id', actor)
    .maybeSingle();
  if (membershipError || !membership) return json({ error: 'forbidden' }, 403);

  // 3. Read the source.
  let sourceText = '';
  const options: { sourceUrl?: string; photoUri?: string } = {};
  if (typeof body.text === 'string') {
    sourceText = body.text;
  } else if (typeof body.photoText === 'string') {
    sourceText = body.photoText;
    if (typeof body.photoUri === 'string' && body.photoUri !== '') options.photoUri = body.photoUri;
  } else if (typeof body.url === 'string') {
    options.sourceUrl = body.url;
    try {
      sourceText = await fetchPageText(body.url);
    } catch (err) {
      if (err instanceof UnsafeUrlError) {
        return json({ error: 'unsafe_url', message: err.message }, 422);
      }
      sourceText = '';
    }
  } else if (typeof body.photoBase64 === 'string' && body.photoBase64 !== '') {
    try {
      sourceText = await transcribePhoto(body.photoBase64, body.mediaType ?? 'image/jpeg', {
        apiKey: Deno.env.get('OPENAI_API_KEY') ?? '',
        model: Deno.env.get('IMPORT_VISION_MODEL') ?? undefined,
      });
    } catch (err) {
      if (err instanceof MissingCredentialsError) {
        return json({ error: 'photo_provider_not_configured', message: err.message }, 503);
      }
      if (err instanceof TranscriptionError) {
        return json({ error: 'photo_unreadable', message: err.message }, 422);
      }
      return json({ error: 'photo_failed' }, 502);
    }
    if (typeof body.photoUri === 'string' && body.photoUri !== '') options.photoUri = body.photoUri;
  } else {
    return json({ error: 'bad_request', message: 'Send text, url, photoText or photoBase64.' }, 400);
  }
  if (typeof body.url === 'string' && body.url !== '') options.sourceUrl = body.url;

  // 4. Parse and save.
  try {
    const draft = parseRecipeText(sourceText, options);
    const args = toCreateRecipeArgs(draft, typeof body.photoKey === 'string' ? body.photoKey : null);
    const { data: dishId, error } = await admin.rpc('create_recipe', {
      actor,
      household: body.householdId,
      ...args,
    });
    if (error) return json({ error: 'save_failed', message: error.message }, 400);
    return json({ dishId, draft });
  } catch (err) {
    if (err instanceof ImportError) {
      return json({ error: err.code, message: err.message }, 422);
    }
    return json({ error: 'import_failed', message: String(err) }, 500);
  }
});
