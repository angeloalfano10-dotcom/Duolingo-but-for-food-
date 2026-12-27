import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import test from 'node:test';

import { SAMPLE_ERRORS, UNITS, parseIngredient, parseStep, parseVersion } from '@butterthumb/shared';
import type { Ingredient, Unit, Version } from '@butterthumb/shared';

import {
  ImportError,
  parseRecipeTextDetailed,
  toCreateRecipeArgs,
} from '../src/import/parser.js';
import type { RecipeDraft } from '../src/import/parser.js';
import { htmlToText } from '../src/import/web.js';
import { fetchPageText } from '../src/import/web.js';
import { TranscriptionError, transcribePhotoWithUsage } from '../src/import/ocr.js';

interface ExpectedIngredient {
  name: string;
  quantity: number | null;
  unit: Unit;
  estimated: boolean;
}

interface ExpectedStep {
  text: string;
  timerSeconds?: number;
}

interface FixtureCase {
  id: string;
  kind: 'text' | 'url' | 'photo';
  input: { text?: string; url?: string; photoUri?: string };
  scraped?: string;
  expectError?: keyof typeof SAMPLE_ERRORS;
  expected: {
    name: string;
    servings: number;
    minutes: number;
    sourceUrl?: string;
    photoUri?: string;
    ingredients: ExpectedIngredient[];
    steps: ExpectedStep[];
    stepsMin?: number;
  } | null;
  note?: string;
}

interface FixtureFile {
  tolerance: { quantityPct: number };
  cases: FixtureCase[];
}

const fixture = JSON.parse(
  readFileSync(new URL('../../fixtures/import/cases.json', import.meta.url), 'utf8'),
) as FixtureFile;
const tolerance = fixture.tolerance.quantityPct / 100;

function sourceText(c: FixtureCase): string {
  return c.kind === 'text' ? (c.input.text ?? '') : (c.scraped ?? '');
}

function withinPct(actual: number, expected: number, pct: number): boolean {
  return Math.abs(actual - expected) <= Math.abs(expected) * pct + 1e-9;
}

function toVersion(draft: RecipeDraft): Version {
  return {
    id: 'v_test_1',
    dishId: 'd_test',
    number: 1,
    servings: draft.servings,
    minutes: draft.minutes,
    ingredients: draft.ingredients,
    steps: draft.steps,
    createdAt: '2026-01-01T00:00:00Z',
  };
}

function stepMatches(parsed: { text: string; timerSeconds?: number }, expected: ExpectedStep): boolean {
  if (!parsed.text.toLowerCase().includes(expected.text.toLowerCase())) return false;
  if (expected.timerSeconds !== undefined && parsed.timerSeconds !== expected.timerSeconds) return false;
  return true;
}

function checkCase(c: FixtureCase): void {
  const text = sourceText(c);
  const options: { sourceUrl?: string; photoUri?: string } = {};
  if (c.input.url) options.sourceUrl = c.input.url;
  if (c.input.photoUri) options.photoUri = c.input.photoUri;

  if (c.expectError) {
    let thrown: unknown;
    try {
      parseRecipeTextDetailed(text, options);
    } catch (err) {
      thrown = err;
    }
    assert.ok(thrown instanceof ImportError, `${c.id}: expected an ImportError`);
    assert.equal(thrown.code, c.expectError);
    assert.equal(thrown.message, SAMPLE_ERRORS[c.expectError]);
    return;
  }

  const expected = c.expected;
  assert.ok(expected, `${c.id}: missing expected result`);
  const { draft, meta } = parseRecipeTextDetailed(text, options);

  // Every draft has to be a valid shared Version and a valid create_recipe payload.
  assert.doesNotThrow(() => parseVersion(toVersion(draft)), `${c.id}: draft is not a valid Version`);
  for (const ingredient of draft.ingredients) {
    assert.doesNotThrow(() => parseIngredient(ingredient), `${c.id}: invalid ingredient`);
  }
  for (const step of draft.steps) {
    assert.doesNotThrow(() => parseStep(step), `${c.id}: invalid step`);
  }
  const ids = [...draft.ingredients, ...draft.steps].map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length, `${c.id}: repeated ids`);

  // Title.
  assert.ok(
    draft.name.toLowerCase().includes(expected.name.toLowerCase()),
    `${c.id}: name "${draft.name}" should contain "${expected.name}"`,
  );

  // Servings and minutes: exact when the source said, a sane guess when it did not.
  if (meta.servingsStated) {
    assert.equal(draft.servings, expected.servings, `${c.id}: servings`);
  } else {
    assert.ok(
      Number.isInteger(draft.servings) && draft.servings >= 1 && draft.servings <= 8,
      `${c.id}: guessed servings out of range`,
    );
  }
  if (meta.minutesStated) {
    assert.equal(draft.minutes, expected.minutes, `${c.id}: minutes`);
  } else {
    const allowed = Math.max(10, expected.minutes * 0.5);
    assert.ok(
      Math.abs(draft.minutes - expected.minutes) <= allowed,
      `${c.id}: guessed minutes ${draft.minutes}, expected around ${expected.minutes}`,
    );
  }

  // Source kept.
  if (c.kind === 'url') assert.equal(draft.sourceUrl, expected.sourceUrl, `${c.id}: sourceUrl`);
  else assert.equal(draft.sourceUrl, undefined, `${c.id}: unexpected sourceUrl`);
  if (c.kind === 'photo') assert.equal(draft.photoUri, expected.photoUri, `${c.id}: photoUri`);
  else assert.equal(draft.photoUri, undefined, `${c.id}: unexpected photoUri`);

  // Ingredients: each expected one is there with the right unit, amount and estimate flag.
  for (const want of expected.ingredients) {
    assert.ok(UNITS.includes(want.unit));
    const lower = want.name.toLowerCase();
    const found =
      draft.ingredients.find((item) => item.name.toLowerCase() === lower) ??
      draft.ingredients.find((item) => item.name.toLowerCase().includes(lower));
    assert.ok(found, `${c.id}: missing ingredient "${want.name}" (got ${draft.ingredients.map((i) => i.name).join(', ')})`);
    assert.equal(found.unit, want.unit, `${c.id}: unit for ${want.name}`);
    assert.equal(found.estimated, want.estimated, `${c.id}: estimated flag for ${want.name}`);
    if (want.quantity === null) {
      assert.equal(found.quantity, null, `${c.id}: ${want.name} should have no number`);
    } else {
      assert.ok(found.quantity !== null, `${c.id}: ${want.name} needs a number`);
      assert.ok(
        withinPct(found.quantity, want.quantity, tolerance),
        `${c.id}: quantity for ${want.name} is ${found.quantity}, expected ${want.quantity}`,
      );
    }
  }
  // Extra ingredients are only allowed when the source names them.
  const sourceLower = text.toLowerCase();
  for (const got of draft.ingredients) {
    const words = got.name
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    const named = words.some((w) => sourceLower.includes(w.slice(0, Math.min(w.length, 5))));
    assert.ok(named, `${c.id}: ingredient "${got.name}" is not named in the source`);
  }

  // Steps: in order, by containment, timer where given.
  if (expected.stepsMin !== undefined) {
    assert.ok(
      draft.steps.length >= expected.stepsMin,
      `${c.id}: expected at least ${expected.stepsMin} step(s), got ${draft.steps.length}`,
    );
  }
  if (expected.steps.length === 0) {
    assert.ok(
      draft.steps.length >= (expected.stepsMin ?? 1),
      `${c.id}: expected at least ${expected.stepsMin ?? 1} step(s)`,
    );
  } else {
    let stepIndex = 0;
    let position = 0;
    for (const want of expected.steps) {
      let matched = false;
      for (let j = stepIndex; j < draft.steps.length && !matched; j += 1) {
        const parsedStep = draft.steps[j]!;
        if (!stepMatches(parsedStep, want)) continue;
        if (j === stepIndex) {
          const at = parsedStep.text.toLowerCase().indexOf(want.text.toLowerCase(), position);
          if (at < 0) continue;
          position = at + want.text.length;
        } else {
          position = parsedStep.text.toLowerCase().indexOf(want.text.toLowerCase()) + want.text.length;
        }
        stepIndex = j;
        matched = true;
      }
      assert.ok(
        matched,
        `${c.id}: step "${want.text}" not found in order (steps: ${draft.steps.map((s) => s.text).join(' | ')})`,
      );
    }
  }
}

for (const c of fixture.cases) {
  test(`import fixture: ${c.id}`, () => {
    checkCase(c);
  });
}

test('toCreateRecipeArgs fills the create_recipe RPC arguments and keeps the source', () => {
  const draft = parseRecipeTextDetailed(
    'Toast\n\nServes 1. 5 minutes.\n\n- 2 slices bread\n- 1 tbsp butter\n\nToast the bread and butter it.',
    { sourceUrl: 'https://example.com/toast' },
  ).draft;
  const args = toCreateRecipeArgs(draft);
  assert.equal(args.dish_name, 'Toast');
  assert.equal(args.serving_count, 1);
  assert.equal(args.total_minutes, 5);
  assert.equal(args.source, 'https://example.com/toast');
  assert.equal(args.photo, null);
  assert.equal(args.ingredient_list.length, 2);
  assert.ok(args.step_list.length >= 1);
  for (const ingredient of args.ingredient_list) {
    assert.deepEqual(Object.keys(ingredient).sort(), ['estimated', 'id', 'name', 'quantity', 'unit']);
  }
  for (const step of args.step_list) {
    const allowed = ['id', 'lookFor', 'safetyNote', 'text', 'timerSeconds', 'why'];
    for (const key of Object.keys(step)) assert.ok(allowed.includes(key), key);
  }
});

test('mixed fractions and amounts attached to units are parsed as amounts', () => {
  const draft = parseRecipeTextDetailed(
    'Soup\n\n- 1 1/2 tbsp salt\n- 400g tomatoes\n- 500ml stock\n\nSimmer for 10 minutes.',
  ).draft;
  const salt = draft.ingredients.find((item) => /salt/i.test(item.name));
  assert.ok(salt);
  assert.equal(salt.quantity, 1.5);
  assert.equal(salt.unit, 'tbsp');
  assert.equal(salt.estimated, false);
  const tomatoes = draft.ingredients.find((item) => /tomato/i.test(item.name));
  assert.ok(tomatoes);
  assert.equal(tomatoes.quantity, 400);
  assert.equal(tomatoes.unit, 'g');
  const stock = draft.ingredients.find((item) => /stock/i.test(item.name));
  assert.ok(stock);
  assert.equal(stock.quantity, 500);
  assert.equal(stock.unit, 'ml');
});

test('a merged amount stays flagged as estimated when either part was estimated', () => {
  const draft = parseRecipeTextDetailed(
    'Beef\n\n- 1 lb beef\n- 100 g beef\n\nCook the beef.',
  ).draft;
  const beef = draft.ingredients.find((item) => /beef/i.test(item.name));
  assert.ok(beef);
  assert.equal(beef.quantity, 550);
  assert.equal(beef.estimated, true);
});

test('an explicit total time wins over summed prep and cooking times', () => {
  const { draft, meta } = parseRecipeTextDetailed(
    'Soup\n\nPrep 10 mins\nCook 20 mins\nTotal 30 mins\n\n- 1 onion\n\nSimmer the onion.',
  );
  assert.equal(meta.minutesStated, true);
  assert.equal(draft.minutes, 30);
});

test('method sections keep unpunctuated instructions', () => {
  const draft = parseRecipeTextDetailed(
    'Soup\n\nIngredients\n- 1 onion\n\nMethod\nBring to a simmer\nStir thoroughly.\n',
  ).draft;
  const texts = draft.steps.map((step) => step.text);
  assert.ok(texts.some((text) => /bring to a simmer/i.test(text)), texts.join(' | '));
  assert.ok(texts.some((text) => /stir thoroughly/i.test(text)), texts.join(' | '));
});

test('bare ingredient nouns in an ingredient section stay ingredients', () => {
  const draft = parseRecipeTextDetailed(
    'Pasta\nIngredients\nCream\n1 onion\nMethod\nMix together.',
  ).draft;
  const names = draft.ingredients.map((item) => item.name);
  assert.ok(names.some((name) => /cream/i.test(name)), names.join(', '));
  assert.ok(names.some((name) => /onion/i.test(name)), names.join(', '));
});

test('imperative sentences in a single-paragraph recipe stay steps in source order', () => {
  const draft = parseRecipeTextDetailed(
    'Soup. Chop the onion. Add stock. Simmer for 20 minutes. Blend until smooth.',
  ).draft;
  const texts = draft.steps.map((step) => step.text.toLowerCase());
  const position = (needle: string) => texts.findIndex((text) => text.includes(needle));
  const chop = position('chop');
  const add = position('add stock');
  const simmer = position('simmer');
  const blend = position('blend');
  assert.ok(chop >= 0 && add > chop && simmer > add && blend > simmer, texts.join(' | '));
});

test('htmlToText keeps the recipe text and drops scripts and styles', () => {
  const html = `<html><head><style>.a{color:red}</style>
    <script>window.cookies = "Accept all cookies";</script></head>
    <body><nav>Home | Recipes | About</nav>
    <h1>Tomato soup</h1><p>Serves 4. 30 minutes.</p>
    <ul><li>1 onion</li><li>400 g chopped tomatoes</li></ul>
    <p>Soften the onion &amp; simmer.</p></body></html>`;
  const text = htmlToText(html);
  assert.match(text, /Tomato soup/);
  assert.match(text, /400 g chopped tomatoes/);
  assert.match(text, /Soften the onion & simmer\./);
  assert.doesNotMatch(text, /window\.cookies/);
  assert.doesNotMatch(text, /color:red/);
});

test('htmlToText handles malformed markup in linear time without dropping text', () => {
  const malformed = '<'.repeat(120_000);
  const started = performance.now();
  assert.equal(htmlToText(malformed), malformed);
  const elapsed = performance.now() - started;
  assert.ok(elapsed < 1000, `malformed HTML took ${elapsed.toFixed(1)}ms`);
});

test('htmlToText handles unclosed script tags and comments without rescanning', () => {
  assert.equal(htmlToText('before<script>hidden</script>after'), 'before after');
  assert.equal(htmlToText('before<script>kept'), 'before kept');
  assert.equal(htmlToText('a<!-- note -->b'), 'a b');
  assert.equal(htmlToText('a<!-- unclosed > b'), 'a b');
});
test('htmlToText keeps tag offsets aligned when Unicode text lowercases to longer code points', () => {
  assert.equal(htmlToText('İ<script>tracking()</script><p>Soup</p>'), 'İ Soup');
  assert.equal(htmlToText('İ<p>Soup</p><p>Boil water</p>'), 'İ Soup\nBoil water');
});

test('fetchPageText returns an empty string for a failed page', async () => {
  const publicHost = async () => ['93.184.216.34'];
  const failing = (async () => new Response('gone', { status: 404 })) as unknown as typeof fetch;
  assert.equal(
    await fetchPageText('https://example.com/gone', { fetchImpl: failing, resolveHost: publicHost }),
    '',
  );
  const working = (async () =>
    new Response('<main><h1>Toast</h1><p>Serves 1</p></main>', { status: 200 })) as unknown as typeof fetch;
  const text = await fetchPageText('https://example.com/toast', {
    fetchImpl: working,
    resolveHost: publicHost,
  });
  assert.match(text, /Toast/);
});

test('an empty transcription still carries the provider token usage on the error', async () => {
  const fetchImpl = (async () => Response.json({
    choices: [{ message: { content: '   ' } }],
    usage: { prompt_tokens: 123, completion_tokens: 4 },
  })) as unknown as typeof fetch;
  let thrown: unknown;
  try {
    await transcribePhotoWithUsage('aGVsbG8=', 'image/jpeg', {
      apiKey: 'test-key',
      model: 'vision-test',
      fetchImpl,
    });
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown instanceof TranscriptionError);
  assert.equal(thrown.usage?.promptTokens, 123);
  assert.equal(thrown.usage?.completionTokens, 4);
});

test('photo transcription enforces configured output tokens and provider attempts', async () => {
  let calls = 0;
  const bodies: Array<Record<string, unknown>> = [];
  const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
    calls++;
    bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    if (calls === 1) return new Response('temporary', { status: 503 });
    return Response.json({
      choices: [{ message: { content: 'Tomato soup\nServes 2' } }],
      usage: { prompt_tokens: 1200, completion_tokens: 80 },
    });
  }) as unknown as typeof fetch;
  const result = await transcribePhotoWithUsage('aGVsbG8=', 'image/jpeg', {
    apiKey: 'test-key',
    model: 'vision-test',
    fetchImpl,
    maxOutputTokens: 444,
    maxAttempts: 2,
  });
  assert.equal(calls, 2);
  assert.equal(bodies[0]?.max_completion_tokens, 444);
  assert.equal(bodies[1]?.max_completion_tokens, 444);
  // Retried calls keep usage unknown so the full hold remains counted.
  assert.deepEqual(result.usage, { promptTokens: null, completionTokens: null });

  let failures = 0;
  const down = (async () => {
    failures++;
    return new Response('down', { status: 500 });
  }) as unknown as typeof fetch;
  await assert.rejects(
    () => transcribePhotoWithUsage('aGVsbG8=', 'image/jpeg', {
      apiKey: 'test-key', fetchImpl: down, maxAttempts: 3,
    }),
    /answered 500/,
  );
  assert.equal(failures, 3);

  let badRequests = 0;
  const unauthorised = (async () => {
    badRequests++;
    return new Response('no', { status: 401 });
  }) as unknown as typeof fetch;
  await assert.rejects(
    () => transcribePhotoWithUsage('aGVsbG8=', 'image/jpeg', {
      apiKey: 'test-key', fetchImpl: unauthorised, maxAttempts: 3,
    }),
    /answered 401/,
  );
  assert.equal(badRequests, 1);
});

test('two-duration steps prefer the primary cooking duration over a short repeat cue', () => {
  const draft = parseRecipeTextDetailed(
    'Soup\n\n- 1 onion\n\n1. Simmer for 20 minutes, stirring every 2 minutes.',
  ).draft;
  assert.equal(draft.steps[0]?.timerSeconds, 1200);
});

test('preserves Tip/Note food-safety guidance and attaches a safetyNote on 74C/165F steps', () => {
  const draft = parseRecipeTextDetailed(
    'Roast chicken\n\n- 2 chicken breasts\n\n1. Roast the chicken until internal temp reaches 74°C.\n\nTip: Wash boards after raw chicken.\nTip: Serve with a warm plate.',
  ).draft;
  const note = draft.steps[0]?.safetyNote ?? '';
  assert.match(note, /74°C/);
  assert.match(note, /Wash boards after raw chicken/i);
  assert.doesNotMatch(note, /warm plate/i);
});

test('photo transcription aborts a timed-out provider attempt and retries within the attempt bound', async () => {
  let calls = 0;
  const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
    calls++;
    const signal = init?.signal;
    assert.ok(signal instanceof AbortSignal);
    if (calls === 1) {
      return await new Promise<Response>((_resolve, reject) => {
        const guard = setTimeout(
          () => reject(new Error('the timeout signal did not abort the provider call')),
          500,
        );
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(guard);
            reject(new DOMException('The provider timed out.', 'TimeoutError'));
          },
          { once: true },
        );
      });
    }
    return Response.json({
      choices: [{ message: { content: 'Tomato soup\nServes 2' } }],
      usage: { prompt_tokens: 12, completion_tokens: 3 },
    });
  }) as unknown as typeof fetch;
  const result = await transcribePhotoWithUsage('aGVsbG8=', 'image/jpeg', {
    apiKey: 'test-key',
    model: 'vision-test',
    fetchImpl,
    timeoutMs: 20,
    maxAttempts: 2,
  });
  assert.equal(calls, 2);
  assert.equal(result.text, 'Tomato soup\nServes 2');
  assert.deepEqual(result.usage, { promptTokens: null, completionTokens: null });
});
