import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MissingCredentialsError,
  TranscriptionError,
  transcribePhoto,
  transcribePhotoWithUsage,
} from '../src/import/ocr.ts';
import {
  MAX_IMPORT_URL_LENGTH,
  checkImportUrl,
  fetchPageText,
  isBlockedAddress,
  UnsafeUrlError,
} from '../src/import/web.ts';

const publicHost = async () => ['93.184.216.34'];

function htmlResponse(body: string, status = 200, headers: Record<string, string> = {}) {
  return new Response(body, { status, headers: { 'content-type': 'text/html', ...headers } });
}

test('links to local or private addresses are refused before any request', () => {
  assert.doesNotThrow(() => checkImportUrl('https://recipes.example/roast-chicken'));
  assert.doesNotThrow(() => checkImportUrl('https://93.184.216.34/recipe'));
  for (const bad of [
    'http://localhost/recipe',
    'http://127.0.0.1/admin',
    'http://10.0.0.5/recipe',
    'http://192.168.1.1/',
    'http://172.20.1.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[::ffff:7f00:1]/',
    'http://[::ffff:169.254.169.254]/',
    'http://[::ffff:a9fe:a9fe]/',
    'http://[64:ff9b::7f00:1]/',
    'http://[2002:7f00:1::]/',
    'http://localhost./recipe',
    'http://router.local/recipe',
    'file:///etc/passwd',
    'ftp://example.com/recipe.txt',
    'https://user:pass@example.com/recipe',
    'not a url',
  ]) {
    assert.throws(() => checkImportUrl(bad), UnsafeUrlError, bad);
  }
  const prefix = 'https://recipes.example/';
  assert.doesNotThrow(() => checkImportUrl(prefix + 'a'.repeat(MAX_IMPORT_URL_LENGTH - prefix.length)));
  assert.throws(
    () => checkImportUrl(prefix + 'a'.repeat(MAX_IMPORT_URL_LENGTH - prefix.length + 1)),
    /too long/,
  );
});

test('address blocking covers the private and loopback ranges', () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.0.1', '169.254.169.254', '0.0.0.0', '::1', 'fc00::1', 'fe80::1', '::ffff:10.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '64:ff9b::a00:1', '2002:0a00:0001::']) {
    assert.equal(isBlockedAddress(address), true, address);
  }
  for (const address of ['93.184.216.34', '8.8.8.8', '172.32.0.1', '2606:2800:220:1:248:1893:25c8:1946', '::ffff:8.8.8.8']) {
    assert.equal(isBlockedAddress(address), false, address);
  }
});

test('a hostname that resolves to a private address is refused', async () => {
  const fetchImpl = (async () => htmlResponse('<h1>Toast</h1>')) as unknown as typeof fetch;
  await assert.rejects(
    () =>
      fetchPageText('https://internal.example/recipe', {
        fetchImpl,
        resolveHost: async () => ['10.0.0.7'],
      }),
    /private address/,
  );
  await assert.rejects(
    () =>
      fetchPageText('https://mixed.example/recipe', {
        fetchImpl,
        resolveHost: async () => ['93.184.216.34', '127.0.0.1'],
      }),
    /private address/,
  );
  const unresolvedFetch = (async () => htmlResponse('<h1>Toast</h1>')) as unknown as typeof fetch;
  await assert.rejects(
    () =>
      fetchPageText('https://unresolved.example/recipe', {
        fetchImpl: unresolvedFetch,
        resolveHost: async () => {
          throw new Error('ENOTFOUND');
        },
      }),
    /could not be resolved/,
  );
  await assert.rejects(
    () =>
      fetchPageText('https://empty.example/recipe', {
        fetchImpl: unresolvedFetch,
        resolveHost: async () => [],
      }),
    /could not be resolved/,
  );
});

test('redirects stay checked and stop after a few hops', async () => {
  let calls = 0;
  const toPrivate = (async () => {
    calls += 1;
    return htmlResponse('', 302, { location: 'http://127.0.0.1/secret' });
  }) as unknown as typeof fetch;
  await assert.rejects(
    () => fetchPageText('https://recipes.example/a', { fetchImpl: toPrivate, resolveHost: publicHost }),
    UnsafeUrlError,
  );
  assert.equal(calls, 1);

  const loop = (async () => htmlResponse('', 302, { location: 'https://recipes.example/again' })) as unknown as typeof fetch;
  await assert.rejects(
    () => fetchPageText('https://recipes.example/loop', { fetchImpl: loop, resolveHost: publicHost }),
    /Too many redirects/,
  );

  let hops = 0;
  const oneRedirect = (async (input: string | URL | Request) => {
    hops += 1;
    const href = typeof input === 'string' ? input : input.toString();
    if (href.endsWith('/old')) return htmlResponse('', 301, { location: 'https://recipes.example/new' });
    return htmlResponse('<h1>Roast chicken</h1><p>Serves 4</p>');
  }) as unknown as typeof fetch;
  const text = await fetchPageText('https://recipes.example/old', {
    fetchImpl: oneRedirect,
    resolveHost: publicHost,
  });
  assert.match(text, /Roast chicken/);
  assert.equal(hops, 2);
});

test('photo transcription calls the vision provider and returns its text', async () => {
  const seen: Array<{ url: string; body: unknown; auth: string | null }> = [];
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    seen.push({
      url: typeof input === 'string' ? input : input.toString(),
      body: JSON.parse(String(init?.body)),
      auth: headers.get('authorization'),
    });
    return new Response(
      JSON.stringify({ choices: [{ message: { content: 'Roast chicken\nServes 4\n...' } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as unknown as typeof fetch;

  const text = await transcribePhoto('aGVsbG8=', 'image/jpeg', { apiKey: 'test-key', fetchImpl: fakeFetch });
  assert.match(text, /Roast chicken/);
  assert.equal(seen.length, 1);
  assert.equal(seen[0]!.auth, 'Bearer test-key');
  assert.equal(seen[0]!.url, 'https://api.openai.com/v1/chat/completions');
  const payload = seen[0]!.body as { model: string; messages: Array<{ content: Array<Record<string, unknown>> }> };
  assert.match(payload.model, /gpt/);
  const imagePart = payload.messages[0]!.content.find((part) => part.type === 'image_url');
  assert.ok(imagePart);
  assert.match(String((imagePart!.image_url as { url: string }).url), /^data:image\/jpeg;base64,aGVsbG8=/);
});

test('photo transcription reports missing credentials and provider failures', async () => {
  await assert.rejects(() => transcribePhoto('aGVsbG8=', 'image/png'), MissingCredentialsError);
  await assert.rejects(() => transcribePhoto('', 'image/png', { apiKey: 'k' }), TranscriptionError);
  await assert.rejects(() => transcribePhoto('aGVsbG8=', 'image/gif', { apiKey: 'k' }), /JPEG, PNG/);
  const unauthorised = (async () => new Response('no', { status: 401 })) as unknown as typeof fetch;
  await assert.rejects(
    () => transcribePhoto('aGVsbG8=', 'image/png', { apiKey: 'k', fetchImpl: unauthorised }),
    /answered 401/,
  );
  const empty = (async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: '   ' } }] }), { status: 200 })) as unknown as typeof fetch;
  await assert.rejects(
    () => transcribePhoto('aGVsbG8=', 'image/png', { apiKey: 'k', fetchImpl: empty }),
    /no readable recipe text/,
  );
});

test('the response size cap stops reading a large streamed page', async () => {
  let pulls = 0;
  let cancelled = false;
  const chunk = new TextEncoder().encode(`<p>${'x'.repeat(1_000_000)}</p>`);
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulls += 1;
      if (pulls <= 4) controller.enqueue(chunk);
      else controller.close();
    },
    cancel() {
      cancelled = true;
    },
  });
  const fetchImpl = (async () =>
    new Response(stream, {
      status: 200,
      headers: { 'content-type': 'text/html' },
    })) as unknown as typeof fetch;
  const text = await fetchPageText('https://recipes.example/huge', {
    fetchImpl,
    resolveHost: publicHost,
  });
  assert.equal(cancelled, true);
  assert.ok(pulls <= 3, `read ${pulls} chunks instead of stopping at the cap`);
  assert.ok(text.length <= 2_000_000);
});

test('photo transcription reports the model and token usage for metering', async () => {
  const fakeFetch = (async () =>
    new Response(
      JSON.stringify({
        choices: [{ message: { content: 'Tomato soup\nServes 2' } }],
        usage: { prompt_tokens: 1200, completion_tokens: 80 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )) as unknown as typeof fetch;
  const result = await transcribePhotoWithUsage('aGVsbG8=', 'image/jpeg', {
    apiKey: 'test-key',
    fetchImpl: fakeFetch,
    model: 'vision-model',
  });
  assert.equal(result.text, 'Tomato soup\nServes 2');
  assert.equal(result.model, 'vision-model');
  assert.deepEqual(result.usage, { promptTokens: 1200, completionTokens: 80 });
});
