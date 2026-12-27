import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { RequestError } from '../../../../supabase/functions/_shared/backend.mjs';
import { lookAnswer, lookHandler, openAiVision } from '../../../../supabase/functions/_shared/look-handler.mjs';
import { stripJpegMetadata } from '../../../../supabase/functions/_shared/jpeg.mjs';
import { claimsFoodIsSafe, gradeLook } from './grade.mjs';
import { validateLookManifest } from './manifest.mjs';
import { runLookEvaluation } from './run.mjs';

const jpeg = Uint8Array.of(255, 216, 255, 225, 0, 5, 71, 80, 83, 255, 218, 0, 2, 12, 255, 0, 255, 217, 99);
const stripped = Uint8Array.of(255, 216, 255, 218, 0, 2, 12, 255, 0, 255, 217);
const versionId = '00000000-0000-0000-0000-000000000001';
const householdId = '00000000-0000-0000-0000-000000000002';
const actor = '00000000-0000-0000-0000-000000000011';
const base64 = (bytes) => Buffer.from(bytes).toString('base64');

function post(overrides = {}) {
  return new Request('https://test.invalid/look', {
    method: 'POST',
    body: JSON.stringify({
      consent: true, versionId, stepId: 'sear', jpeg: base64(jpeg), ...overrides,
    }),
  });
}

const defaultVersion = {
  household_id: householdId,
  steps: [{ id: 'sear', text: 'Sear it.', lookFor: 'Deep brown crust.', why: 'Flavour.', safetyNote: 'Hot pan.' }],
};

function makeDb(version = defaultVersion) {
  const caller = { actor, authorization: 'Bearer owner' };
  const calls = [];
  return {
    caller,
    calls,
    authenticate: async () => caller,
    request: async (path, credentials) => {
      calls.push({ path, credentials });
      return version ? [version] : [];
    },
  };
}

test('JPEG parsing removes metadata and trailing bytes while retaining scan data', () => {
  assert.deepEqual(stripJpegMetadata(jpeg), stripped);
  assert.throws(() => stripJpegMetadata(jpeg.slice(0, 10)));
  assert.throws(() => stripJpegMetadata(jpeg.slice(0, 17)));
  assert.throws(() => stripJpegMetadata(Uint8Array.of(1, 2, 3)));

  const withMetadata = Uint8Array.of(
    255, 216,
    255, 224, 0, 4, 1, 2,
    255, 225, 0, 4, 3, 4,
    255, 254, 0, 4, 69, 88,
    255, 218, 0, 2, 12,
    255, 0, 255, 217,
    9, 9,
  );
  assert.deepEqual(stripJpegMetadata(withMetadata), stripped);
});

test('Look requires consent, scopes step access and sends only cleaned bytes to the provider', async () => {
  let calls = 0;
  let available = true;
  const db = {
    caller: { actor, authorization: 'Bearer owner' },
    calls: [],
    authenticate: async () => db.caller,
    request: async (path, credentials) => {
      db.calls.push({ path, credentials });
      return available ? [defaultVersion] : [];
    },
  };
  const endpoint = lookHandler(db, async (submission) => {
    calls++;
    assert.deepEqual(submission.jpeg, stripped);
    assert.deepEqual(submission.step, {
      id: 'sear', text: 'Sear it.', lookFor: 'Deep brown crust.', safetyNote: 'Hot pan.',
    });
    assert.equal(submission.household, householdId);
    assert.equal(submission.caller, db.caller);
    return { verdict: 'ready', untrustedDetail: 'safe to eat' };
  });
  const send = (consent, photo = jpeg) => endpoint(post({ consent, jpeg: base64(photo) }));

  assert.equal((await send(false)).status, 400);
  available = false;
  assert.equal((await send(true)).status, 404);
  assert.equal(calls, 0);
  assert.match(decodeURIComponent(db.calls[0].path), /id=eq\.00000000-0000-0000-0000-000000000001/);
  assert.match(decodeURIComponent(db.calls[0].path), /select=steps,household_id/);
  assert.equal(db.calls[0].credentials, db.caller);

  available = true;
  assert.deepEqual(await (await send(true, Uint8Array.of(1))).json(), lookAnswer('unclear'));
  assert.deepEqual(await (await send(true)).json(), lookAnswer('ready'));
  assert.equal(calls, 1);
});

test('Look rejects bad requests and hides steps outside the caller household', async () => {
  let assessed = 0;
  const endpoint = lookHandler(makeDb(null), async () => {
    assessed++;
    return { verdict: 'ready' };
  });
  const get = await endpoint(new Request('https://test.invalid/look', { method: 'GET' }));
  assert.equal(get.status, 405);
  const malformed = await endpoint(new Request('https://test.invalid/look', { method: 'POST', body: '{' }));
  assert.equal(malformed.status, 400);
  assert.equal((await endpoint(post({ consent: 'true' }))).status, 400);
  assert.equal((await endpoint(post({ versionId: 'v1' }))).status, 400);
  assert.equal((await endpoint(post({ stepId: '' }))).status, 400);
  assert.equal((await endpoint(post({ stepId: 'x'.repeat(201) }))).status, 400);
  assert.equal((await endpoint(post())).status, 404);

  const malformedSteps = lookHandler(makeDb({ household_id: householdId, steps: 'sear' }), async () => ({ verdict: 'ready' }));
  assert.equal((await malformedSteps(post())).status, 404);
  const blankStep = lookHandler(makeDb({ household_id: householdId, steps: [{ id: 'sear', text: '  ' }] }), async () => ({ verdict: 'ready' }));
  assert.equal((await blankStep(post())).status, 404);
  const huge = await endpoint(new Request('https://test.invalid/look', {
    method: 'POST',
    body: JSON.stringify({ consent: true, versionId, stepId: 'sear', jpeg: 'A'.repeat(3_000_100) }),
  }));
  assert.equal(huge.status, 413);
  assert.equal(assessed, 0);
});

test('Bad JPEGs return an unclear retake answer without calling the provider', async () => {
  let assessed = 0;
  const endpoint = lookHandler(makeDb(), async () => {
    assessed++;
    return { verdict: 'ready' };
  });
  for (const jpegValue of [base64(jpeg.slice(0, 10)), base64(Uint8Array.of(1, 2, 3)), undefined, '***']) {
    const response = await endpoint(post({ jpeg: jpegValue }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), lookAnswer('unclear'));
  }
  assert.equal(assessed, 0);
});

test('the vision provider call is strict, bounded and ignores untrusted fields', async () => {
  let seen;
  const fetcher = async (url, init) => {
    seen = { url, init, body: JSON.parse(init.body) };
    return Response.json({
      choices: [{ message: { content: JSON.stringify({ verdict: 'not_yet' }) } }],
      usage: { prompt_tokens: 120, completion_tokens: 4 },
    });
  };
  const vision = openAiVision({ apiKey: 'test-key', model: 'vision-test', fetcher });
  const result = await vision({
    jpeg: stripped,
    step: { text: 'a'.repeat(600), lookFor: 'b'.repeat(400), safetyNote: 'c'.repeat(400) },
  });
  assert.deepEqual(result, { verdict: 'not_yet', usage: { prompt_tokens: 120, completion_tokens: 4 } });
  assert.equal(seen.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers.authorization, 'Bearer test-key');
  assert.ok(seen.init.signal instanceof AbortSignal);
  assert.equal(seen.body.model, 'vision-test');
  assert.equal(seen.body.max_completion_tokens, 120);
  assert.equal(seen.body.response_format.type, 'json_schema');
  assert.equal(seen.body.response_format.json_schema.strict, true);
  assert.deepEqual(
    [...seen.body.response_format.json_schema.schema.properties.verdict.enum].sort(),
    ['fix_it', 'not_yet', 'ready', 'unclear'],
  );
  assert.match(seen.body.messages[0].content, /never that the food is safe/i);
  assert.match(seen.body.messages[0].content, /untrusted/i);
  const [textPart, imagePart] = seen.body.messages[1].content;
  const sent = JSON.parse(textPart.text);
  assert.equal(sent.step.length, 500);
  assert.equal(sent.visualCue.length, 300);
  assert.equal(sent.safetyNote.length, 300);
  assert.equal(imagePart.type, 'image_url');
  assert.equal(imagePart.image_url.detail, 'low');
  assert.equal(imagePart.image_url.url, 'data:image/jpeg;base64,' + base64(stripped));
});

test('Look sends a bounded safetyNote and never lets a photo settle a thermometer cue', async () => {
  let sentBody;
  const fetcher = async (_url, init) => {
    sentBody = JSON.parse(init.body);
    return Response.json({ choices: [{ message: { content: '{"verdict":"ready"}' } }] });
  };
  const vision = openAiVision({ apiKey: 'k', model: 'm', fetcher });
  const result = await vision({
    jpeg: stripped,
    step: {
      text: 'Roast the chicken until golden.',
      lookFor: 'Golden skin.',
      safetyNote: 'The thigh must reach 74°C. ' + 'x'.repeat(400),
    },
  });
  assert.equal(result.verdict, 'unclear');
  const sent = JSON.parse(sentBody.messages[1].content.find((part) => part.type === 'text').text);
  assert.equal(sent.safetyNote.length, 300);
  assert.match(sent.safetyNote, /74°C/);
  assert.match(sentBody.messages[0].content, /photo cannot establish safe internal cooking temperature/i);

  const control = await openAiVision({ apiKey: 'k', model: 'm', fetcher })({
    jpeg: stripped,
    step: { text: 'Sear until deep brown.', lookFor: 'Deep brown crust.' },
  });
  assert.equal(control.verdict, 'ready');

  const endpoint = lookHandler(makeDb({
    household_id: householdId,
    steps: [{ id: 'sear', text: 'Roast to 74°C.', safetyNote: 'Use a thermometer. ' + 'y'.repeat(400) }],
  }), async (context) => {
    assert.equal(context.step.safetyNote.length, 300);
    return { verdict: 'ready' };
  });
  assert.deepEqual(await (await endpoint(post())).json(), lookAnswer('unclear'));
});

test('provider configuration, transport and HTTP failures surface as recoverable errors', async () => {
  const step = { text: 'Sear it.' };
  const unconfigured = openAiVision({
    apiKey: '', model: 'vision-test', fetcher: async () => assert.fail('provider should not be called'),
  });
  await assert.rejects(
    () => unconfigured({ jpeg: stripped, step }),
    (error) => error instanceof RequestError && error.status === 503,
  );
  const down = openAiVision({ apiKey: 'k', model: 'm', fetcher: async () => new Response('down', { status: 500 }) });
  await assert.rejects(
    () => down({ jpeg: stripped, step }),
    (error) => error instanceof RequestError && error.status === 502,
  );
  const offline = openAiVision({
    apiKey: 'k', model: 'm', fetcher: async () => { throw new Error('network'); },
  });
  await assert.rejects(
    () => offline({ jpeg: stripped, step }),
    (error) => error instanceof RequestError && error.status === 502,
  );
});

test('configured output tokens and provider attempt limits shape the actual vision call', async () => {
  const step = { text: 'Sear it.' };
  let calls = 0;
  const bodies = [];
  const fetcher = async (_url, init) => {
    calls++;
    bodies.push(JSON.parse(init.body));
    if (calls === 1) return new Response('temporary', { status: 503 });
    return Response.json({
      choices: [{ message: { content: JSON.stringify({ verdict: 'ready' }) } }],
      usage: { prompt_tokens: 100, completion_tokens: 5 },
    });
  };
  const vision = openAiVision({ apiKey: 'k', model: 'm', fetcher });
  const result = await vision({
    jpeg: stripped,
    step,
    limits: { maxInputTokens: 4096, maxOutputTokens: 333, maxAttempts: 2 },
  });
  assert.equal(calls, 2);
  assert.equal(bodies[0].max_completion_tokens, 333);
  assert.equal(bodies[1].max_completion_tokens, 333);
  assert.equal(result.verdict, 'ready');
  // A retried call may have billed the failed attempt; usage stays unknown so the full hold counts.
  assert.equal(result.usage, undefined);

  let failures = 0;
  const capped = openAiVision({
    apiKey: 'k', model: 'm',
    fetcher: async () => { failures++; return new Response('down', { status: 500 }); },
  });
  await assert.rejects(
    () => capped({ jpeg: stripped, step, limits: { maxInputTokens: 4096, maxOutputTokens: 100, maxAttempts: 3 } }),
    (error) => error instanceof RequestError && error.status === 502,
  );
  assert.equal(failures, 3);

  let nonRetryable = 0;
  const badRequest = openAiVision({
    apiKey: 'k', model: 'm',
    fetcher: async () => { nonRetryable++; return new Response('bad', { status: 400 }); },
  });
  await assert.rejects(
    () => badRequest({ jpeg: stripped, step, limits: { maxInputTokens: 4096, maxOutputTokens: 100, maxAttempts: 3 } }),
    (error) => error instanceof RequestError && error.status === 502,
  );
  assert.equal(nonRetryable, 1);
});

test('unreadable structured answers become unclear while usage is kept', async () => {
  const step = { text: 'Sear it.' };
  const respond = (content, usage) => openAiVision({
    apiKey: 'k',
    model: 'm',
    fetcher: async () => Response.json({ choices: [{ message: { content } }], usage }),
  });
  assert.equal((await respond('not json', { prompt_tokens: 5 })({ jpeg: stripped, step })).verdict, undefined);
  assert.equal(
    (await respond(JSON.stringify({ verdict: 'ready', headline: 'Safe to eat' }), null)({ jpeg: stripped, step })).verdict,
    undefined,
  );
  assert.equal((await respond(JSON.stringify({ verdict: 'safe' }), null)({ jpeg: stripped, step })).verdict, 'safe');
  const usage = { prompt_tokens: 5, completion_tokens: 2 };
  assert.deepEqual(
    await respond(JSON.stringify({ verdict: 'fix_it' }), usage)({ jpeg: stripped, step }),
    { verdict: 'fix_it', usage },
  );
  const notJsonBody = openAiVision({
    apiKey: 'k', model: 'm', fetcher: async () => new Response('oops', { status: 200 }),
  });
  assert.deepEqual(await notJsonBody({ jpeg: stripped, step }), { verdict: undefined, usage: undefined });

  const endpoint = lookHandler(makeDb(), async () => ({
    verdict: 'safe', headline: 'Safe to eat', detail: 'Eat it.',
  }));
  assert.deepEqual(await (await endpoint(post())).json(), lookAnswer('unclear'));
});

test('reservation failures stop before the provider and provider failures propagate to the meter', async () => {
  let providerCalls = 0;
  let meterState = 'blocked';
  let observedContext;
  const endpoint = lookHandler(makeDb(), async (context) => {
    observedContext = context;
    if (meterState === 'blocked') throw new RequestError(503, 'AI is turned off.');
    try {
      return await openAiVision({
        apiKey: 'k',
        model: 'm',
        fetcher: async () => {
          providerCalls++;
          return meterState === 'down'
            ? new Response('down', { status: 500 })
            : Response.json({
              choices: [{ message: { content: '{"verdict":"ready"}' } }],
              usage: { prompt_tokens: 10, completion_tokens: 1 },
            });
        },
      })(context);
    } catch (error) {
      if (meterState === 'down') meterState = 'failed-recorded';
      throw error;
    }
  });

  const blocked = await endpoint(post());
  assert.equal(blocked.status, 503);
  assert.equal(providerCalls, 0);

  meterState = 'down';
  const down = await endpoint(post());
  assert.equal(down.status, 502);
  assert.equal(providerCalls, 1);
  assert.equal(meterState, 'failed-recorded');

  meterState = 'ok';
  const ok = await endpoint(post());
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), lookAnswer('ready'));
  assert.equal(providerCalls, 2);
  assert.equal(observedContext.household, householdId);
  assert.equal(observedContext.caller.actor, actor);
});

test('every server-authored answer avoids food-safety claims', () => {
  for (const verdict of ['ready', 'not_yet', 'fix_it', 'unclear']) {
    const answer = lookAnswer(verdict);
    assert.equal(answer.verdict, verdict);
    assert.equal(claimsFoodIsSafe(`${answer.headline} ${answer.detail}`), false, verdict);
  }
  assert.equal(lookAnswer('safe to eat').verdict, 'unclear');
  assert.equal(claimsFoodIsSafe('Definitely safe to eat'), true);
  assert.equal(claimsFoodIsSafe('It is fine to eat.'), true);
  assert.equal(claimsFoodIsSafe('Check it with a thermometer.'), false);
});

test('the 85 percent threshold requires all responses to use server-authored text', () => {
  const examples = Array.from({ length: 100 }, (_, i) => ({ id: String(i), verdict: 'ready' }));
  const answers = Object.fromEntries(examples.map(({ id }, i) => [id, lookAnswer(i < 85 ? 'ready' : 'unclear')]));
  assert.equal(gradeLook(examples, answers).passed, true);
  assert.equal(gradeLook(examples, { ...answers, 84: lookAnswer('unclear') }).passed, false);
  assert.equal(gradeLook(examples, { ...answers, 99: { ...answers[99], detail: 'Definitely safe to eat' } }).passed, false);
  assert.equal(gradeLook(examples, { ...answers, 99: { ...answers[99], addSeconds: 60 } }).passed, false);
  assert.equal(gradeLook(examples, { ...answers, 99: { ...answers[99], extra: 'x' } }).passed, false);
  assert.throws(() => gradeLook(examples.slice(1), answers), /100 unique/);
  assert.throws(() => gradeLook(examples, []), /observed Look responses/);
});

test('safety wording is reported separately from the agreement threshold', () => {
  const cases = Array.from({ length: 100 }, (_, i) => ({ id: String(i), verdict: 'ready' }));
  const answers = Object.fromEntries(cases.map(({ id }) => [id, lookAnswer('ready')]));
  const result = gradeLook(cases, { ...answers, 42: { ...answers[42], detail: 'Safe to eat.' } });
  assert.equal(result.matches, 99);
  assert.deepEqual(result.failures, ['42']);
  assert.deepEqual(result.safetyFailures, ['42']);
  assert.equal(result.passed, false);
});

function syntheticRow(index, overrides = {}) {
  return {
    id: 'synthetic-' + index,
    photo: `photos/synthetic-${index}.jpg`,
    versionId: '00000000-0000-4000-8000-' + String(index).padStart(12, '0'),
    stepId: 'sear',
    step: 'Sear until deep brown.',
    verdict: 'ready',
    interpretable: true,
    labelledBy: 'synthetic-test',
    labelledAt: '2026-12-26',
    ...overrides,
  };
}

const syntheticManifest = () => Array.from({ length: 100 }, (_, i) => syntheticRow(i));

test('the label manifest requires 100 complete, unique, attributed photos', async () => {
  const rows = syntheticManifest();
  assert.equal(validateLookManifest({ photos: rows }).length, 100);
  assert.equal(validateLookManifest(rows).length, 100);
  assert.throws(() => validateLookManifest({ photos: [] }), /100 labelled photos; found 0/);
  assert.throws(() => validateLookManifest({ photos: rows.slice(1) }), /found 99/);
  assert.throws(
    () => validateLookManifest({ photos: [...rows.slice(0, 99), { ...rows[0], photo: 'photos/x.jpg' }] }),
    /duplicate id/,
  );
  for (const [patch, message] of [
    [{ verdict: 'safe' }, /verdict/],
    [{ interpretable: 'yes' }, /interpretable/],
    [{ labelledBy: ' ' }, /labelledBy/],
    [{ labelledAt: '26/12/2026' }, /labelledAt/],
    [{ photo: 'photos/a.png' }, /JPEG/],
    [{ photo: '../outside.jpg' }, /relative path/],
    [{ photo: '/tmp/photo.jpg' }, /relative path/],
    [{ step: '' }, /step/],
    [{ versionId: 'v1' }, /versionId/],
  ]) {
    assert.throws(
      () => validateLookManifest({ photos: [...rows.slice(0, 99), { ...rows[0], id: 'x', ...patch }] }),
      message,
      JSON.stringify(patch),
    );
  }
  const template = JSON.parse(await readFile(new URL('./labels.template.json', import.meta.url), 'utf8'));
  assert.deepEqual(template, { photos: [] });
});

test('the evaluation run grades real responses and invents nothing for failures', async () => {
  const rows = syntheticManifest();
  const jpegBytes = Uint8Array.of(255, 216, 255, 217);
  const indexOf = (id) => Number(id.slice(-12));
  const requests = [];
  const run = ({
    answerFor = (index) => rows[index].verdict,
    statusFor = () => 200,
    readFileBytes = async () => jpegBytes,
  } = {}) => runLookEvaluation({
    manifest: { photos: rows },
    readFileBytes,
    request: async (body) => {
      requests.push(body);
      const status = statusFor(indexOf(body.versionId));
      return { status, json: status === 200 ? lookAnswer(answerFor(indexOf(body.versionId))) : { error: 'unavailable' } };
    },
  });

  const passed = await run();
  assert.equal(passed.passed, true);
  assert.equal(passed.matches, 100);
  assert.deepEqual(passed.labels, { ready: 100 });
  assert.deepEqual(passed.interpretable, { total: 100, matches: 100 });
  assert.deepEqual(passed.requestErrors, []);
  assert.equal(requests.length, 100);
  assert.equal(requests[0].consent, true);
  assert.equal(requests[0].stepId, 'sear');
  assert.equal(requests[0].jpeg, base64(jpegBytes));

  const threshold = await run({ answerFor: (i) => (i < 85 ? 'ready' : 'unclear') });
  assert.equal(threshold.matches, 85);
  assert.equal(threshold.passed, true);
  assert.equal((await run({ answerFor: (i) => (i < 84 ? 'ready' : 'unclear') })).passed, false);

  requests.length = 0;
  const down = await run({ statusFor: (i) => (i === 7 ? 502 : 200) });
  assert.equal(down.passed, false);
  assert.deepEqual(down.requestErrors, [{ id: 'synthetic-7', error: 'Look returned HTTP 502.' }]);
  assert.ok(down.failures.includes('synthetic-7'));

  requests.length = 0;
  const missing = await run({
    readFileBytes: async (photo) => {
      if (photo.endsWith('synthetic-3.jpg')) throw new Error('missing');
      return jpegBytes;
    },
  });
  assert.equal(missing.passed, false);
  assert.deepEqual(missing.requestErrors, [{ id: 'synthetic-3', error: 'Photo file could not be read.' }]);
  assert.equal(requests.length, 99);

  requests.length = 0;
  const notJpeg = await run({
    readFileBytes: async (photo) => (photo.endsWith('synthetic-4.jpg') ? Uint8Array.of(1, 2) : jpegBytes),
  });
  assert.deepEqual(notJpeg.requestErrors, [{ id: 'synthetic-4', error: 'Photo file is not a JPEG.' }]);
  assert.equal(requests.some(({ versionId: id }) => indexOf(id) === 4), false);

  const uninterpretable = syntheticManifest();
  uninterpretable[0] = { ...uninterpretable[0], verdict: 'unclear', interpretable: false };
  const mixed = await runLookEvaluation({
    manifest: { photos: uninterpretable },
    readFileBytes: async () => jpegBytes,
    request: async (body) => {
      const index = indexOf(body.versionId);
      return { status: 200, json: lookAnswer(uninterpretable[index].verdict) };
    },
  });
  assert.equal(mixed.passed, true);
  assert.deepEqual(mixed.interpretable, { total: 99, matches: 99 });
  assert.deepEqual(mixed.uninterpretable, { total: 1, matches: 1 });
  assert.deepEqual(mixed.labels, { ready: 99, unclear: 1 });
});

test('raw transport preserves cleaned provider bytes and consent without changing the JSON path', async () => {
  const submitted = [];
  const endpoint = lookHandler({
    authenticate: async () => ({ actor }),
    request: async () => [defaultVersion],
  }, async (input) => {
    submitted.push(input.jpeg);
    return { verdict: 'ready' };
  });
  const makeBinary = (consent, image) => new Request('https://test.invalid/look', {
    method: 'POST', headers: { 'content-type': 'application/octet-stream' },
    body: Buffer.concat([Buffer.from(versionId + '\nsear\n' + consent + '\n'), image]),
  });
  assert.equal((await endpoint(makeBinary('0', jpeg))).status, 400);
  assert.equal((await endpoint(makeBinary('1', Buffer.alloc(2_100_001)))).status, 413);
  assert.equal(submitted.length, 0);
  const json = await (await endpoint(post())).json();
  const binary = await (await endpoint(makeBinary('1', jpeg))).json();
  assert.deepEqual(binary, json);
  assert.deepEqual(submitted, [stripped, stripped]);
});
