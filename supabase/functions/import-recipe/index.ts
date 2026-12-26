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
//   { householdId, photoBase64, mediaType, photoKey?, photoUri? } a photo sent to the vision provider
// Response: 200 { dishId, draft }, or { error, message } with 4xx/5xx.

import { createClient } from 'npm:@supabase/supabase-js@2';

import {
  DEFAULT_VISION_MODEL,
  ImportError,
  MissingCredentialsError,
  TranscriptionError,
  parseRecipeText,
  toCreateRecipeArgs,
  transcribePhotoWithUsage,
} from '@butterthumb/ai/import';
import { UnsafeUrlError, fetchPageText } from '@butterthumb/ai/import/web';

const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

// A base64 photo can be up to ~14 MB; keep a little room for the JSON envelope.
const MAX_BODY_BYTES = 15_000_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

interface RpcError {
  code?: string;
  message?: string;
}

interface RpcAdmin {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: RpcError | null }>;
}

class BodyTooLargeError extends Error {}

async function readJsonBody(request: Request, maxBytes: number): Promise<ImportRequestBody> {
  if (!request.body) throw new Error('No body.');
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let raw = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel();
          throw new BodyTooLargeError();
        }
        raw += decoder.decode(value, { stream: true });
      }
    }
    raw += decoder.decode();
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // The reader was already cancelled.
    }
  }
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Expected a JSON object.');
  }
  return parsed as ImportRequestBody;
}

function isMissingRpc(error: RpcError | null): boolean {
  if (!error) return false;
  if (error.code === 'PGRST202' || error.code === '42883') return true;
  return /could not find the function|does not exist/i.test(error.message ?? '');
}

// C10's media import allowance lives in the database. When its migration is not deployed yet
// (for example on a branch that only has C2/C3), imports still work; once deployed, a missing
// rate, the off switch or an exhausted allowance fails closed before the provider is called.
async function reserveImportRequest(
  admin: RpcAdmin,
  actor: string,
  household: string,
  model: string,
): Promise<{ requestId: string | null; error: RpcError | null }> {
  const { data, error } = await admin.rpc('reserve_ai_request', {
    actor,
    household,
    operation: 'import',
    model_name: model,
  });
  if (error) {
    if (isMissingRpc(error)) return { requestId: null, error: null };
    return { requestId: null, error };
  }
  return { requestId: typeof data === 'string' ? data : null, error: null };
}

async function finishImportRequest(
  admin: RpcAdmin,
  requestId: string | null,
  outcome: 'answered' | 'failed',
  usage?: { promptTokens: number | null; completionTokens: number | null },
): Promise<void> {
  if (requestId === null) return;
  const { error } = await admin.rpc('finish_ai_request', {
    request_id: requestId,
    result: outcome,
    tokens_in: usage?.promptTokens ?? null,
    tokens_out: usage?.completionTokens ?? null,
  });
  if (error) console.error('finish_ai_request failed', error.message ?? 'unknown error');
}

function meterFailure(error: RpcError): Response {
  const message = error.message ?? 'Import metering failed.';
  if (error.code === 'PT402') return json({ error: 'limit_reached', message }, 429);
  if (error.code === 'PT503') return json({ error: 'ai_unavailable', message }, 503);
  if (error.code === '42501') return json({ error: 'forbidden', message }, 403);
  return json({ error: 'meter_failed', message }, 500);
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
    body = await readJsonBody(request, MAX_BODY_BYTES);
  } catch (err) {
    if (err instanceof BodyTooLargeError) {
      return json({ error: 'payload_too_large', message: 'That import is too large.' }, 413);
    }
    return json({ error: 'bad_request', message: 'Send JSON.' }, 400);
  }
  if (typeof body.householdId !== 'string' || !UUID.test(body.householdId)) {
    return json({ error: 'bad_request', message: 'householdId is required.' }, 400);
  }

  // 2. Does the caller belong to that household? Checked before any fetch or provider call.
  const { data: membership, error: membershipError } = await admin
    .from('household_members')
    .select('household_id')
    .eq('household_id', body.householdId)
    .eq('user_id', actor)
    .maybeSingle();
  if (membershipError) {
    return json({ error: 'server_error', message: 'Could not check household membership.' }, 500);
  }
  if (!membership) return json({ error: 'forbidden' }, 403);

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
    const apiKey = Deno.env.get('OPENAI_API_KEY') ?? '';
    if (apiKey === '') {
      return json(
        { error: 'photo_provider_not_configured', message: new MissingCredentialsError().message },
        503,
      );
    }
    const model = Deno.env.get('IMPORT_VISION_MODEL') ?? DEFAULT_VISION_MODEL;
    const reservation = await reserveImportRequest(admin, actor, body.householdId, model);
    if (reservation.error) return meterFailure(reservation.error);
    try {
      const transcription = await transcribePhotoWithUsage(
        body.photoBase64,
        body.mediaType ?? 'image/jpeg',
        { apiKey, model },
      );
      sourceText = transcription.text;
      await finishImportRequest(admin, reservation.requestId, 'answered', transcription.usage);
    } catch (err) {
      await finishImportRequest(admin, reservation.requestId, 'failed');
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
    if (error) {
      const code = (error as RpcError).code;
      if (code === '42501') return json({ error: 'forbidden', message: error.message }, 403);
      if (code === '22023') return json({ error: 'invalid_recipe', message: error.message }, 400);
      return json({ error: 'save_failed', message: error.message }, 500);
    }
    return json({ dishId, draft });
  } catch (err) {
    if (err instanceof ImportError) {
      return json({ error: err.code, message: err.message }, 422);
    }
    return json({ error: 'import_failed', message: String(err) }, 500);
  }
});
