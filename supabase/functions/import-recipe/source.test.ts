import { MAX_IMPORT_URL_LENGTH } from '@butterthumb/ai/import/web';
import { readSourceUrl } from './source.ts';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEquals(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message}: ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}`);
  }
}

Deno.test('source links are validated for every text and photo import path', () => {
  const valid = 'https://recipes.example/roast?utm_source=share';
  assertEquals(readSourceUrl(valid), { ok: true, sourceUrl: valid }, 'valid link kept exactly');
  assertEquals(readSourceUrl(undefined), { ok: true }, 'missing link is allowed');
  assertEquals(readSourceUrl(null), { ok: true }, 'null link is allowed');
  assertEquals(readSourceUrl('  '), { ok: true }, 'blank link is ignored');
  assertEquals(
    readSourceUrl(`  ${valid}  `),
    { ok: true, sourceUrl: valid },
    'surrounding whitespace is trimmed',
  );

  for (const [value, expected] of [
    ['javascript:alert(1)', 'unsafe_url'],
    ['data:text/plain,recipe', 'unsafe_url'],
    ['file:///etc/passwd', 'unsafe_url'],
    ['http://localhost/recipe', 'unsafe_url'],
    ['http://169.254.169.254/latest/meta-data/', 'unsafe_url'],
    ['https://user:pass@recipes.example/roast', 'unsafe_url'],
    ['not a url', 'unsafe_url'],
    [`https://recipes.example/${'a'.repeat(MAX_IMPORT_URL_LENGTH)}`, 'unsafe_url'],
  ] as const) {
    const result = readSourceUrl(value);
    assert(!result.ok && result.status === 422 && result.error === expected, `${value} should be ${expected}`);
  }
  const notString = readSourceUrl(123);
  assert(!notString.ok && notString.status === 400 && notString.error === 'bad_request', 'non-string url is 400');
});
