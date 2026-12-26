import assert from 'node:assert/strict';
import test from 'node:test';
import { lookAnswer, lookHandler } from '../../../../supabase/functions/_shared/look-handler.mjs';
import { stripJpegMetadata } from '../../../../supabase/functions/_shared/jpeg.mjs';
import { gradeLook } from './grade.mjs';

const jpeg = Uint8Array.of(255,216,255,225,0,5,71,80,83,255,218,0,2,12,255,0,255,217,99);
const stripped = Uint8Array.of(255,216,255,218,0,2,12,255,0,255,217);

test('JPEG parsing removes metadata and trailing bytes while retaining scan data', () => {
  assert.deepEqual(stripJpegMetadata(jpeg), stripped);
  assert.throws(() => stripJpegMetadata(jpeg.slice(0, 10)));
});

test('Look requires consent, scopes step access and sends only cleaned bytes to the provider', async () => {
  let calls = 0;
  let available = true;
  const endpoint = lookHandler({
    authenticate: async () => ({ actor: 'owner' }),
    request: async () => available ? [{ steps: [{ id: 'sear', text: 'Sear it.' }] }] : [],
  }, async (submission) => {
    calls++;
    assert.deepEqual(submission.jpeg, stripped);
    return { verdict: 'ready', untrustedDetail: 'safe to eat' };
  });
  const send = (consent, photo = jpeg) => endpoint(new Request('https://test.invalid/look', {
    method: 'POST', body: JSON.stringify({
      consent, jpeg: Buffer.from(photo).toString('base64'), stepId: 'sear',
      versionId: '00000000-0000-0000-0000-000000000001',
    }),
  }));
  assert.equal((await send(false)).status, 400);
  available = false;
  assert.equal((await send(true)).status, 404);
  assert.equal(calls, 0);
  available = true;
  assert.deepEqual(await (await send(true, Uint8Array.of(1))).json(), lookAnswer('unclear'));
  assert.deepEqual(await (await send(true)).json(), lookAnswer('ready'));
  assert.equal(calls, 1);
});

test('the 85 percent threshold requires all responses to use server-authored text', () => {
  const examples = Array.from({ length: 100 }, (_, i) => ({ id: String(i), verdict: 'ready' }));
  const answers = Object.fromEntries(examples.map(({ id }, i) => [id, lookAnswer(i < 85 ? 'ready' : 'unclear')]));
  assert.equal(gradeLook(examples, answers).passed, true);
  assert.equal(gradeLook(examples, { ...answers, 84: lookAnswer('unclear') }).passed, false);
  assert.equal(gradeLook(examples, { ...answers, 99: { ...answers[99], detail: 'Definitely safe to eat' } }).passed, false);
  assert.throws(() => gradeLook(examples.slice(1), answers), /100 unique/);
});
