import { handler, input, RequestError, uuid } from './backend.mjs';
import { stripJpegMetadata } from './jpeg.mjs';

const service = { service: true };
const bucket = 'household-photos';

export function photoUploadHandler(db) {
  return handler(async (request) => {
    const { actor } = await db.authenticate(request);
    const { householdId, uploadId, jpeg } = await input(request, 10_100_000);
    if (typeof householdId !== 'string' || !uuid.test(householdId) ||
        typeof uploadId !== 'string' || !uuid.test(uploadId) || typeof jpeg !== 'string') {
      throw new RequestError(400, 'Send a JPEG and a household upload key.');
    }
    let cleaned;
    try {
      cleaned = stripJpegMetadata(Uint8Array.from(atob(jpeg), (character) => character.charCodeAt(0)));
    } catch {
      throw new RequestError(400, 'This JPEG could not be read.');
    }
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', cleaned)),
      (byte) => byte.toString(16).padStart(2, '0')).join('');
    const key = await db.rpc('begin_private_photo', { actor, household: householdId, upload_id: uploadId, digest }, service);
    try {
      await db.request('/storage/v1/object/' + bucket + '/' + key, {
        ...service, method: 'POST', body: cleaned, contentType: 'image/jpeg',
      });
    } catch (error) {
      if (!(error instanceof RequestError) || error.status !== 409) throw error;
      // The database already tied this object key to this actor and exact cleaned payload.
    }
    await db.rpc('finish_private_photo', { actor, photo_key: key }, service);
    return { objectKey: key };
  });
}

export function accountDeleteHandler(db) {
  return handler(async (request) => {
    const { actor } = await db.authenticate(request);
    if ((await input(request)).confirm !== true) throw new RequestError(400, 'Confirm account deletion first.');
    await db.rpc('prepare_account_deletion', { actor }, service);
    for (let batch = 0; batch < 4; batch++) {
      const photos = await db.rpc('account_deletion_photos', { actor }, service);
      if (!photos.length) break;
      await db.request('/storage/v1/object/' + bucket, {
        ...service, method: 'DELETE', body: { prefixes: photos.map(({ object_key }) => object_key) },
      });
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

export function accountExportHandler(db, platformUrl) {
  return handler(async (request) => {
    const caller = await db.authenticate(request);
    const data = await db.rpc('export_account_data', { actor: caller.actor }, service);
    const photos = [];
    for (let start = 0; start < data.photoKeys.length; start += 100) {
      const signed = await db.request('/storage/v1/object/sign/' + bucket, {
        ...caller, method: 'POST', body: { paths: data.photoKeys.slice(start, start + 100), expiresIn: 900 },
      });
      for (const photo of signed) {
        photos.push({
          objectKey: photo.path,
          downloadUrl: typeof photo.signedURL === 'string' && photo.signedURL.startsWith('/object/sign/')
            ? platformUrl + '/storage/v1' + photo.signedURL : null,
        });
      }
    }
    return new Response(JSON.stringify({ ...data, photos }), {
      headers: {
        'content-type': 'application/json',
        'content-disposition': 'attachment; filename="butterthumb-export.json"',
        'cache-control': 'no-store',
      },
    });
  });
}
