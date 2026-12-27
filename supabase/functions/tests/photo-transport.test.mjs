import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { photoUploadHandler } from '../_shared/privacy.mjs';

const actor = '00000000-0000-0000-0000-000000000071';
const household = '00000000-0000-0000-0000-000000000072';
const token = 'Bearer user-token';
const auth = async () => ({ actor, authorization: token });

function segment(marker, payload) {
  const length = payload.length + 2;
  return [0xff, marker, length >> 8, length & 0xff, ...payload];
}
function sof(width, height) {
  return segment(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 1, 1, 0x11, 0]);
}
function fixture() {
  return Uint8Array.of(
    0xff, 0xd8,
    ...sof(10, 10),
    0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66,
    ...segment(0xda, [0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]),
    0x12, 0x34,
    0xff, 0xd9,
  );
}
function cleanedFixture() {
  return Uint8Array.of(
    0xff, 0xd8,
    ...sof(10, 10),
    ...segment(0xda, [0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]),
    0x12, 0x34,
    0xff, 0xd9,
  );
}
function binaryRequest(body) {
  return new Request('https://test.invalid/photo-upload', {
    method: 'POST',
    headers: { authorization: token, 'content-type': 'application/octet-stream' },
    body,
  });
}
function binaryBody(bytes) {
  const metadata = new TextEncoder().encode(household + '\n' + actor + '\n');
  const body = new Uint8Array(metadata.length + bytes.length);
  body.set(metadata);
  body.set(bytes, metadata.length);
  return body;
}

test('binary photo uploads produce the same sanitized bytes and object key as JSON uploads', async () => {
  const uploads = [];
  const endpoint = photoUploadHandler({
    authenticate: auth,
    async rpc(name, args, options) {
      assert.equal(options.service, true);
      if (name === 'begin_private_photo') return household + '/' + args.upload_id + '.jpg';
      if (name === 'finish_private_photo') return true;
      throw new Error('unexpected RPC ' + name);
    },
    async request(path, options) {
      uploads.push({ path, options });
    },
  });
  const response = await endpoint(binaryRequest(binaryBody(fixture())));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { objectKey: household + '/' + actor + '.jpg' });
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].path, '/storage/v1/object/household-photos/' + household + '/' + actor + '.jpg');
  assert.deepEqual(uploads[0].options.body, cleanedFixture());
  assert.equal(uploads[0].options.contentType, 'image/jpeg');
});

test('binary photo uploads reject malformed preludes and non-JPEG payloads', async () => {
  let calls = 0;
  const endpoint = photoUploadHandler({
    authenticate: auth,
    rpc: async () => { calls += 1; return 'key'; },
    request: async () => { calls += 1; },
  });
  assert.equal((await endpoint(binaryRequest(new Uint8Array(0)))).status, 400);
  assert.equal((await endpoint(binaryRequest(new TextEncoder().encode('bad\nprelude')))).status, 400);
  assert.equal((await endpoint(binaryRequest(binaryBody(new TextEncoder().encode('not jpeg'))))).status, 400);
  assert.equal(calls, 0);
});

test('stored photo import checks membership and household-scoped key before downloading', () => {
  const source = readFileSync(new URL('../import-recipe/index.ts', import.meta.url), 'utf8');
  const membershipAt = source.indexOf(".from('household_members')");
  const replayAt = source.indexOf('findImportReplay(admin');
  const keyCheckAt = source.indexOf('isHouseholdPhotoKey(body.householdId');
  const providerCheckAt = source.indexOf("Deno.env.get('OPENAI_API_KEY')");
  const photoReadAt = source.indexOf('readStoredImportPhoto(');
  const downloadAt = source.indexOf(".from('household-photos').download");
  for (const [name, index] of [
    ['membership', membershipAt],
    ['replay lookup', replayAt],
    ['photo key check', keyCheckAt],
    ['provider check', providerCheckAt],
    ['stored photo read', photoReadAt],
    ['storage download', downloadAt],
  ]) {
    assert.ok(index > 0, `${name} should exist`);
  }
  assert.ok(membershipAt < replayAt, 'household membership is checked before replay lookup');
  assert.ok(replayAt < keyCheckAt, 'a mutation replay returns before reading the photo source');
  assert.ok(keyCheckAt < providerCheckAt, 'foreign photo keys are rejected before provider configuration checks');
  assert.ok(providerCheckAt < photoReadAt, 'photo limits/provider setup run before the stored photo read');
  assert.ok(photoReadAt < downloadAt, 'storage download only runs inside the validated stored-photo reader');
  assert.match(
    source,
    /readStoredImportPhoto\([\s\S]*?body\.householdId,\s*storedPhotoKey/,
    'the stored photo reader receives the authorized household id and scoped key',
  );
});
