import { enforceRateLimit, handler, input, RequestError, uuid } from './backend.mjs';
import { decodeBase64 } from './base64.mjs';
import { jpegDimensions, stripJpegMetadata } from './jpeg.mjs';

const service = { service: true };
const bucket = 'household-photos';
const maxJpegBytes = 10 * 1024 * 1024;
const maxJpegEdge = 16384;
const maxJpegPixels = 80_000_000;
const maxUploadRequestBytes = 14_100_000;
const maxDeletionBatches = 10;
const photoDownloadSeconds = 900;

function cleanedJpegBytes(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    throw new RequestError(400, 'Send a JPEG photo.', 'photo_unreadable');
  }
  let cleaned;
  try {
    cleaned = stripJpegMetadata(bytes);
  } catch {
    throw new RequestError(400, 'This JPEG could not be read.', 'photo_unreadable');
  }
  if (cleaned.length === 0 || cleaned.length > maxJpegBytes) {
    throw new RequestError(413, 'This photo is too large.', 'photo_too_large');
  }
  const dimensions = jpegDimensions(cleaned);
  if (!dimensions) {
    throw new RequestError(400, 'This JPEG could not be read.', 'photo_unreadable');
  }
  if (dimensions.width > maxJpegEdge || dimensions.height > maxJpegEdge
      || dimensions.width * dimensions.height > maxJpegPixels) {
    throw new RequestError(413, 'This photo is too large.', 'photo_too_large');
  }
  return cleaned;
}

function cleanedJpeg(raw) {
  if (typeof raw !== 'string' || raw.length === 0) {
    throw new RequestError(400, 'Send a JPEG photo.', 'photo_unreadable');
  }
  if (raw.length > maxUploadRequestBytes) {
    throw new RequestError(413, 'This photo is too large.', 'photo_too_large');
  }
  let bytes;
  try {
    bytes = decodeBase64(raw);
  } catch {
    throw new RequestError(400, 'Send a JPEG photo.', 'photo_unreadable');
  }
  return cleanedJpegBytes(bytes);
}

async function readBinaryUpload(request, maxBytes) {
  if (!request.body) throw new RequestError(400, 'Send a JPEG and a household upload key.', 'photo_unreadable');
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new RequestError(413, 'This photo is too large.', 'photo_too_large');
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, 'Send a JPEG and a household upload key.', 'photo_unreadable');
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Already cancelled or released.
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let first = -1;
  let second = -1;
  const limit = Math.min(bytes.length, 256);
  for (let index = 0; index < limit; index++) {
    if (bytes[index] !== 10) continue;
    if (first < 0) first = index;
    else {
      second = index;
      break;
    }
  }
  if (first <= 0 || second <= first) {
    throw new RequestError(400, 'Send a JPEG and a household upload key.', 'photo_unreadable');
  }
  const decoder = new TextDecoder();
  return {
    householdId: decoder.decode(bytes.subarray(0, first)),
    uploadId: decoder.decode(bytes.subarray(first + 1, second)),
    bytes: bytes.subarray(second + 1),
  };
}

function signedDownloadUrl(platformUrl, value) {
  if (typeof value !== 'string' || value.length === 0) return null;
  const base = (typeof platformUrl === 'string' ? platformUrl : '').replace(/\/+$/, '');
  if (!base) return null;
  if (value.startsWith('/storage/v1/object/sign/')) return base + value;
  if (value.startsWith('/object/sign/')) return base + '/storage/v1' + value;
  return null;
}

export function photoUploadHandler(db) {
  return handler(async (request) => {
    const { actor } = await db.authenticate(request, { bypassCache: true });
    await enforceRateLimit(db, 'photo-upload:' + actor, 30, 60,
      'Too many photo uploads. Try again shortly.');
    let householdId;
    let uploadId;
    let cleaned;
    const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
    if (contentType.startsWith('application/octet-stream')) {
      const binary = await readBinaryUpload(request, maxUploadRequestBytes);
      householdId = binary.householdId;
      uploadId = binary.uploadId;
      if (typeof householdId !== 'string' || !uuid.test(householdId) ||
          typeof uploadId !== 'string' || !uuid.test(uploadId)) {
        throw new RequestError(400, 'Send a JPEG and a household upload key.', 'bad_request');
      }
      cleaned = cleanedJpegBytes(binary.bytes);
    } else {
      const body = await input(request, maxUploadRequestBytes);
      householdId = body.householdId;
      uploadId = body.uploadId;
      if (typeof householdId !== 'string' || !uuid.test(householdId) ||
          typeof uploadId !== 'string' || !uuid.test(uploadId) || typeof body.jpeg !== 'string') {
        throw new RequestError(400, 'Send a JPEG and a household upload key.', 'bad_request');
      }
      cleaned = cleanedJpeg(body.jpeg);
    }
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', cleaned)),
      (byte) => byte.toString(16).padStart(2, '0')).join('');

    let key;
    try {
      key = await db.rpc('begin_private_photo', {
        actor, household: householdId, upload_id: uploadId, digest,
      }, service);
    } catch (error) {
      if (error instanceof RequestError) {
        if (error.code === '23505') {
          throw new RequestError(409, 'This photo save key is already in use.');
        }
        if (error.code === '42501') {
          throw new RequestError(403, 'Household unavailable.');
        }
        if (error.code === 'PT409') {
          throw new RequestError(409, 'This account is being changed.');
        }
      }
      throw error;
    }
    try {
      await db.request('/storage/v1/object/' + bucket + '/' + key, {
        ...service, method: 'POST', body: cleaned, contentType: 'image/jpeg',
      });
    } catch (error) {
      if (!(error instanceof RequestError) || error.status !== 409) throw error;
      // A retried save already stored the same cleaned payload under this key.
    }
    const kept = await db.rpc('finish_private_photo', { actor, photo_key: key }, service);
    if (kept === false) {
      // Account deletion started after this upload began: remove the just-written object so
      // it cannot outlive the account, then tell the client the account is changing.
      try {
        await db.request('/storage/v1/object/' + bucket + '/' + key, { ...service, method: 'DELETE' });
      } catch (error) {
        if (!(error instanceof RequestError) || error.status !== 404) throw error;
      }
      throw new RequestError(409, 'This account is being changed.');
    }
    return { objectKey: key };
  });
}

export function accountDeleteHandler(db) {
  return handler(async (request) => {
    const { actor } = await db.authenticate(request, { bypassCache: true });
    if ((await input(request)).confirm !== true) throw new RequestError(400, 'Confirm account deletion first.');
    try {
      await db.rpc('prepare_account_deletion', { actor }, service);
    } catch (error) {
      if (error instanceof RequestError && error.code === 'PT409') {
        throw new RequestError(409, 'Wait for the current photo upload to finish.');
      }
      throw error;
    }
    for (let batch = 0; batch < maxDeletionBatches; batch++) {
      const photos = await db.rpc('account_deletion_photos', { actor }, service);
      if (!Array.isArray(photos) || photos.length === 0) break;
      try {
        await db.request('/storage/v1/object/' + bucket, {
          ...service, method: 'DELETE', body: { prefixes: photos.map(({ object_key }) => object_key) },
        });
      } catch (error) {
        if (!(error instanceof RequestError) || error.status !== 404) throw error;
        // Missing objects are already gone; continue with the remaining account cleanup.
      }
    }
    if (!await db.rpc('remove_account_data', { actor }, service)) {
      return Response.json({ status: 'processing' }, { status: 202, headers: { 'cache-control': 'no-store' } });
    }
    try {
      await db.request('/auth/v1/admin/users/' + actor, { ...service, method: 'DELETE' });
    } catch (error) {
      if (!(error instanceof RequestError) || error.status !== 404) throw error;
    }
    return { status: 'deleted' };
  });
}

function exportJson(data) {
  const encoder = new TextEncoder();
  function* pieces() {
    yield '{';
    let separator = '';
    for (const [key, value] of Object.entries(data)) {
      yield separator + JSON.stringify(key) + ':';
      separator = ',';
      if (Array.isArray(value)) {
        yield '[';
        for (let i = 0; i < value.length; i += 64) {
          yield (i ? ',' : '') + JSON.stringify(value.slice(i, i + 64)).slice(1, -1);
        }
        yield ']';
      } else {
        yield JSON.stringify(value);
      }
    }
    yield '}';
  }

  const items = pieces();
  return new ReadableStream({
    pull(controller) {
      let batch = '';
      while (batch.length < 16_384) {
        const next = items.next();
        if (next.done) {
          if (batch) controller.enqueue(encoder.encode(batch));
          controller.close();
          return;
        }
        batch += next.value;
      }
      controller.enqueue(encoder.encode(batch));
    },
  });
}

export function accountExportHandler(db, platformUrl) {
  return handler(async (request) => {
    const caller = await db.authenticate(request, { bypassCache: true });
    const data = await db.rpc('export_account_data', { actor: caller.actor }, service);
    const photoKeys = Array.isArray(data?.photoKeys) ? data.photoKeys : [];
    const photos = [];
    async function signBatch(batch) {
      const urls = new Map();
      try {
        const signed = await db.request('/storage/v1/object/sign/' + bucket, {
          ...caller, method: 'POST',
          body: { paths: batch, expiresIn: photoDownloadSeconds },
        });
        for (const photo of Array.isArray(signed) ? signed : []) {
          if (typeof photo?.path === 'string') urls.set(photo.path, photo?.signedURL);
        }
      } catch (error) {
        // A missing or unsignable photo must not block the rest of the personal-data export.
        if (!(error instanceof RequestError) || error.status >= 500) throw error;
      }
      return batch.map((key) => ({ objectKey: key, downloadUrl: signedDownloadUrl(platformUrl, urls.get(key)) }));
    }

    // Bound outstanding Storage requests and preserve key order even if batches finish out of order.
    for (let start = 0; start < photoKeys.length; start += 400) {
      const window = [];
      for (let offset = start; offset < Math.min(start + 400, photoKeys.length); offset += 100) {
        window.push(signBatch(photoKeys.slice(offset, offset + 100)));
      }
      for (const signed of await Promise.all(window)) photos.push(...signed);
    }
    return new Response(exportJson({
      ...data,
      exportedAt: new Date().toISOString(),
      photoDownloadExpiresInSeconds: photoDownloadSeconds,
      photos,
    }), {
      headers: {
        'content-type': 'application/json',
        'content-disposition': 'attachment; filename="butterthumb-export.json"',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  });
}
