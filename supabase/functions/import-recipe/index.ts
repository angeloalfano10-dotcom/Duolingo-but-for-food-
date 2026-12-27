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
// Any of these may include an optional client-generated `mutationId` (UUID). Repeating the same
// mutationId for the same household/actor returns the original { dishId, draft } without fetching,
// transcribing or saving again; reusing it with different content still returns the original dish.
// Response: 200 { dishId, draft }, or { error, message } with 4xx/5xx.
//
// Server-side photo transcription is metered through C10's reserve_ai_request/finish_ai_request
// and fails closed when that RPC is missing; IMPORT_ALLOW_UNMETERED=true is an explicit opt-in
// for a pre-C10 local stack only. The provider call has a bounded timeout and retries transient
// failures; a finish failure is retried and does not discard an otherwise successful draft.
// Photo bytes are passed through C11's JPEG metadata stripper before they reach the vision
// provider. Text, URL and device-transcription imports make no provider call and are not
// AI-metered, so they use the shared per-user rate limiter instead
// (20/min overall, 10/min URL fetches, 6/min photo imports) and cap pasted text at 500,000 chars.

import { createClient } from 'npm:@supabase/supabase-js@2.121.0';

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
import { logEvent, observe } from '../_shared/observability.mjs';
import {
  findImportReplay,
  parseImportMutationId,
  saveImportedRecipe,
} from './idempotency.ts';
import {
  finishImportRequest,
  getImportRequestLimits,
  meterFailure,
  reserveImportRequest,
} from './metering.ts';
import {
  PhotoMetadataError,
  cleanImportPhoto,
  isHouseholdPhotoKey,
  readStoredImportPhoto,
} from './photo.ts';
import { limitImportRequest } from './rate-limit.ts';
import { readSourceUrl } from './source.ts';

const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type, idempotency-key, x-request-id',
  'access-control-allow-methods': 'POST, OPTIONS',
};

// A base64 photo can be up to ~14 MB; keep a little room for the JSON envelope.
const MAX_BODY_BYTES = 15_000_000;
const MAX_IMPORT_TEXT_CHARS = 500_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'content-type': 'application/json', ...headers },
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
  mutationId?: string;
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

Deno.serve(observe('import-recipe', async (request: Request): Promise<Response> => {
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

  const importLimit = await limitImportRequest(admin, 'edge:import:' + actor, 20, 60);
  if (!importLimit.allowed) {
    return json(
      { error: 'rate_limited', message: 'Too many imports. Try again shortly.' },
      429,
      { 'retry-after': String(importLimit.retryAfter) },
    );
  }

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
  if ((typeof body.text === 'string' && body.text.length > MAX_IMPORT_TEXT_CHARS)
    || (typeof body.photoText === 'string' && body.photoText.length > MAX_IMPORT_TEXT_CHARS)) {
    return json({ error: 'payload_too_large', message: 'That import is too large.' }, 413);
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

  // 2b. A retried request with the same client mutation key returns the saved result without
  // fetching, transcribing, reserving metering or creating another dish.
  const mutation = parseImportMutationId(body.mutationId);
  if (!mutation.ok) return json({ error: 'bad_request', message: mutation.message }, 400);
  const mutationId = mutation.mutationId;
  if (mutationId !== null) {
    const replay = await findImportReplay(admin, actor, body.householdId, mutationId);
    if (replay.error) {
      return json({ error: 'server_error', message: replay.error.message }, 500);
    }
    if (replay.replay) {
      return json({ dishId: replay.replay.dishId, draft: replay.replay.draft });
    }
  }

  // 2c. Any photo key attached to or read for an import must belong to the authorized household.
  const requestedPhotoKey = typeof body.photoKey === 'string' && body.photoKey !== ''
    ? body.photoKey
    : null;
  if (requestedPhotoKey !== null && !isHouseholdPhotoKey(body.householdId, requestedPhotoKey)) {
    return json({ error: 'photo_unreadable', message: 'Use a saved household photo.' }, 422);
  }

  // 3. Read the source. An optional url is a stored source link on every path (text, device
  // transcription, photo or fetched link), so validate it before fetching or saving anything.
  const sourceUrlResult = readSourceUrl(body.url);
  if (!sourceUrlResult.ok) {
    return json({ error: sourceUrlResult.error, message: sourceUrlResult.message }, sourceUrlResult.status);
  }
  const sourceUrl = sourceUrlResult.sourceUrl;
  let sourceText = '';
  const options: { sourceUrl?: string; photoUri?: string } = sourceUrl ? { sourceUrl } : {};
  let photoBase64: string | null = null;
  let storedPhotoKey: string | null = null;
  if (typeof body.text === 'string') {
    sourceText = body.text;
  } else if (typeof body.photoText === 'string') {
    sourceText = body.photoText;
    if (typeof body.photoUri === 'string' && body.photoUri !== '') options.photoUri = body.photoUri;
  } else if (typeof sourceUrl === 'string') {
    const urlLimit = await limitImportRequest(admin, 'edge:import-url:' + actor, 10, 60);
    if (!urlLimit.allowed) {
      return json(
        { error: 'rate_limited', message: 'Too many link imports. Try again shortly.' },
        429,
        { 'retry-after': String(urlLimit.retryAfter) },
      );
    }
    try {
      sourceText = await fetchPageText(sourceUrl);
    } catch (err) {
      if (err instanceof UnsafeUrlError) {
        return json({ error: 'unsafe_url', message: err.message }, 422);
      }
      sourceText = '';
    }
  } else if (typeof body.photoBase64 === 'string' && body.photoBase64 !== '') {
    photoBase64 = body.photoBase64;
  } else if (requestedPhotoKey !== null) {
    storedPhotoKey = requestedPhotoKey;
  } else {
    return json({ error: 'bad_request', message: 'Send text, url, photoText, photoBase64 or photoKey.' }, 400);
  }

  if (photoBase64 !== null || storedPhotoKey !== null) {
    const photoLimit = await limitImportRequest(admin, 'edge:import-photo:' + actor, 6, 60);
    if (!photoLimit.allowed) {
      return json(
        { error: 'rate_limited', message: 'Too many photo imports. Try again shortly.' },
        429,
        { 'retry-after': String(photoLimit.retryAfter) },
      );
    }
    const burstLimit = await limitImportRequest(admin, 'ai-burst:import:' + actor, 4, 10);
    if (!burstLimit.allowed) {
      return json(
        { error: 'rate_limited', message: 'Too many photo imports. Try again shortly.' },
        429,
        { 'retry-after': String(burstLimit.retryAfter) },
      );
    }
    const apiKey = Deno.env.get('OPENAI_API_KEY') ?? '';
    if (apiKey === '') {
      return json(
        { error: 'photo_provider_not_configured', message: new MissingCredentialsError().message },
        503,
      );
    }
    if (storedPhotoKey !== null) {
      try {
        photoBase64 = await readStoredImportPhoto(
          async (key) => await admin.storage.from('household-photos').download(key),
          body.householdId,
          storedPhotoKey,
        );
      } catch (err) {
        if (err instanceof PhotoMetadataError) {
          return json({ error: 'photo_unreadable', message: err.message }, 422);
        }
        return json({ error: 'photo_unreadable', message: 'That JPEG could not be read.' }, 422);
      }
    }
    let cleanedPhoto: string;
    try {
      const mediaType = storedPhotoKey !== null ? 'image/jpeg' : (body.mediaType ?? 'image/jpeg');
      cleanedPhoto = cleanImportPhoto(photoBase64 as string, mediaType);
    } catch (err) {
      if (err instanceof PhotoMetadataError) {
        return json({ error: 'photo_unreadable', message: err.message }, 422);
      }
      return json({ error: 'photo_unreadable', message: 'That JPEG could not be read.' }, 422);
    }
    const model = Deno.env.get('IMPORT_VISION_MODEL') ?? DEFAULT_VISION_MODEL;
    // Production fails closed when the C10 metering RPC is missing. The opt-in is only for a
    // local/pre-C10 stack that deliberately wants unmetered photo imports.
    const reservation = await reserveImportRequest(admin, actor, body.householdId, model, {
      allowUnmetered: Deno.env.get('IMPORT_ALLOW_UNMETERED') === 'true',
    });
    if (reservation.error) {
      const failure = meterFailure(reservation.error);
      return json(failure.body, failure.status);
    }
    const limitsResult = await getImportRequestLimits(admin, reservation.requestId);
    if (limitsResult.error) {
      const finishError = await finishImportRequest(admin, reservation.requestId, 'failed');
      if (finishError) logEvent('error', 'import_meter_finish_failed', { error_code: finishError.code });
      const failure = meterFailure(limitsResult.error);
      return json(failure.body, failure.status);
    }
    try {
      const transcription = await transcribePhotoWithUsage(
        cleanedPhoto,
        'image/jpeg',
        {
          apiKey,
          model,
          maxOutputTokens: limitsResult.limits?.maxOutputTokens ?? 16384,
          maxAttempts: limitsResult.limits?.maxAttempts ?? 1,
        },
      );
      sourceText = transcription.text;
      const finishError = await finishImportRequest(
        admin,
        reservation.requestId,
        'answered',
        transcription.usage,
      );
      if (finishError) {
        // The provider already answered; keep the draft and log the metering warning instead
        // of making the client retry the paid provider call.
        logEvent('error', 'import_meter_finish_failed', { error_code: finishError.code });
      }
    } catch (err) {
      const failedUsage = err instanceof TranscriptionError && err.usage
        ? {
          promptTokens: err.usage.promptTokens,
          completionTokens: err.usage.completionTokens,
        }
        : undefined;
      const finishError = await finishImportRequest(admin, reservation.requestId, 'failed', failedUsage);
      if (finishError) logEvent('error', 'import_meter_finish_failed', { error_code: finishError.code });
      if (err instanceof MissingCredentialsError) {
        return json({ error: 'photo_provider_not_configured', message: err.message }, 503);
      }
      if (err instanceof TranscriptionError) {
        return json({ error: 'photo_unreadable', message: err.message }, 422);
      }
      return json({ error: 'photo_failed' }, 502);
    }
    if (typeof body.photoUri === 'string' && body.photoUri !== '') options.photoUri = body.photoUri;
  }

  // 4. Parse and save.
  try {
    const draft = parseRecipeText(sourceText, options);
    const args = toCreateRecipeArgs(draft, requestedPhotoKey);
    const saved = await saveImportedRecipe(admin, {
      actor,
      household: body.householdId,
      mutationId,
      args,
      draft,
    });
    if (saved.error) {
      const code = saved.error.code;
      if (code === '42501') return json({ error: 'forbidden', message: saved.error.message }, 403);
      if (code === '22023') return json({ error: 'invalid_recipe', message: saved.error.message }, 400);
      if (code === '23505') return json({ error: 'conflict', message: saved.error.message }, 409);
      return json({ error: 'save_failed', message: saved.error.message }, 500);
    }
    return json({ dishId: saved.dishId, draft });
  } catch (err) {
    if (err instanceof ImportError) {
      return json({ error: err.code, message: err.message }, 422);
    }
    return json({ error: 'import_failed', message: String(err) }, 500);
  }
}));
