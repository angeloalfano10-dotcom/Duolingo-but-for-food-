// Production-performance audit probes for the JS/TS backend code paths.
// Run after `npm install && npm run build` with Node 24:
//   node supabase/tests/performance/node-benchmarks.mjs
// Output lines prefixed with PERF_METRIC are JSON records from a real run; they are measurements
// on the CI runner (not user hardware or Supabase Edge runtime), useful for comparing scaling.
import { performance } from 'node:perf_hooks';
import { readFileSync } from 'node:fs';
import {
  htmlToText,
  parseRecipeText,
  toCreateRecipeArgs,
} from '../../../packages/ai/dist/src/import/index.js';
import { proposeRecipeEdits } from '../../functions/_shared/living-recipe.mjs';
import { stripJpegMetadata, jpegDimensions } from '../../functions/_shared/jpeg.mjs';
import { decodeBase64, encodeBase64 } from '../../functions/_shared/base64.mjs';
import { cleanImportPhoto } from '../../functions/import-recipe/photo.ts';

function metric(label, data) {
  console.log('PERF_METRIC ' + JSON.stringify({ label, ...data }));
}

function measure(label, fn) {
  const before = process.memoryUsage();
  const started = performance.now();
  let result;
  let error;
  try {
    result = fn();
  } catch (caught) {
    error = caught instanceof Error ? `${caught.name}: ${caught.message}` : String(caught);
  }
  const ms = performance.now() - started;
  const after = process.memoryUsage();
  metric(label, {
    ms: Math.round(ms * 100) / 100,
    rss_delta_mb: Math.round((after.rss - before.rss) / 1048576 * 10) / 10,
    heap_delta_mb: Math.round((after.heapUsed - before.heapUsed) / 1048576 * 10) / 10,
    result_type: error ? 'error' : result === undefined ? 'undefined' : typeof result,
    ...(error ? { error } : {}),
  });
  return { ms, result, error };
}

function softSegment(width, height) {
  const payload = [0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x01, 0x01, 0x11, 0x00];
  const length = payload.length + 2;
  return [0xff, 0xc0, length >> 8, length & 0xff, ...payload];
}

function syntheticJpeg(width, height, scanBytes) {
  const sof = softSegment(width, height);
  const sos = [0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00];
  const bytes = new Uint8Array(2 + sof.length + sos.length + scanBytes + 2);
  let offset = 0;
  bytes.set([0xff, 0xd8], offset); offset += 2;
  bytes.set(sof, offset); offset += sof.length;
  bytes.set(sos, offset); offset += sos.length;
  bytes.fill(0x00, offset, offset + scanBytes);
  offset += scanBytes;
  bytes.set([0xff, 0xd9], offset);
  return bytes;
}

const packageJson = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'));
metric('environment', {
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  root_workspaces: packageJson.workspaces,
});

// 1. htmlToText on malformed and large HTML (C5 importer).
const htmlTimings = [];
for (const length of [2000, 4000, 8000, 16000, 32000, 64000]) {
  const input = '<'.repeat(length);
  const run = measure(`htmlToText_malformed_${length}`, () => htmlToText(input));
  htmlTimings.push({ length, ms: run.ms });
}
const lastTwo = htmlTimings.slice(-2);
metric('htmlToText_scaling', {
  samples: htmlTimings,
  ratio_8k_vs_4k: htmlTimings[2].ms === 0 ? null : Math.round((htmlTimings[2].ms / Math.max(0.01, htmlTimings[1].ms)) * 100) / 100,
  ratio_64k_vs_32k: lastTwo[1].ms === 0 ? null : Math.round((lastTwo[1].ms / Math.max(0.01, lastTwo[0].ms)) * 100) / 100,
});
const longPage = '<html><body>' + '<p>' + 'ingredient line '.repeat(120_000) + '</p>' + '</body></html>';
measure('htmlToText_1MB_valid', () => htmlToText(longPage));
measure('htmlToText_malformed_2M', () => htmlToText('<'.repeat(2_000_000)));

// 2. C5 parser complexity on realistic and large pasted text.
function recipeText(ingredients, steps) {
  const lines = ['Audit curry', 'Serves 4', ''];
  for (let i = 1; i <= ingredients; i += 1) lines.push(`${i} g ingredient ${i}, chopped`);
  lines.push('');
  for (let i = 1; i <= steps; i += 1) {
    lines.push(`Step ${i}. Cook ingredient ${i} for ${i} minutes until tender.`);
  }
  return lines.join('\n');
}
for (const [ingredients, steps] of [[50, 20], [200, 80], [500, 200]]) {
  const text = recipeText(ingredients, steps);
  metric(`parseRecipeText_input_${text.length}_chars`, { ingredients, steps });
  measure(`parseRecipeText_${ingredients}x${steps}`, () => {
    const draft = parseRecipeText(text);
    return toCreateRecipeArgs(draft, null);
  });
}
const pathological = '1 cup ' + 'a '.repeat(200_000);
measure('parseRecipeText_pathological_400KB', () => parseRecipeText(pathological));

// 3. C4/C10 living recipe rule engine.
function version(ingredients, steps) {
  return {
    id: 'v1', dishId: 'd1', number: 1, servings: 4, minutes: 30, createdAt: '2026-01-01T00:00:00Z',
    ingredients: Array.from({ length: ingredients }, (_, i) => ({
      id: `i${i}`, name: i === 0 ? 'Salt' : `Ingredient ${i}`, quantity: 2, unit: 'g', estimated: false,
    })),
    steps: Array.from({ length: steps }, (_, i) => ({
      id: `s${i}`, text: `Cook ingredient ${i} for 10 minutes.`, timerSeconds: 600,
    })),
  };
}
for (const size of [20, 100, 400]) {
  const recipe = version(size, size);
  const started = performance.now();
  for (let i = 0; i < 200; i += 1) {
    proposeRecipeEdits({ version: recipe, feedback: 'used 300 g salt and cooked 10 minutes longer', allergies: ['dairy'] });
  }
  const ms = performance.now() - started;
  metric(`proposeRecipeEdits_200_iterations_${size}`, {
    ms_total: Math.round(ms * 100) / 100,
    ms_per_call: Math.round((ms / 200) * 1000) / 1000,
  });
}

// 4. C5/C11 JPEG cleaning, metadata strip and base64 round-trip at upload sizes.
for (const megabytes of [1, 5, 10]) {
  const jpeg = syntheticJpeg(8000, 6000, megabytes * 1048576 - 200);
  const base64 = Buffer.from(jpeg).toString('base64');
  metric(`jpeg_fixture_${megabytes}MB`, {
    bytes: jpeg.length,
    base64_chars: base64.length,
    dimensions: jpegDimensions(jpeg),
  });
  measure(`cleanImportPhoto_${megabytes}MB`, () => cleanImportPhoto(base64, 'image/jpeg'));
  measure(`stripJpegMetadata_${megabytes}MB`, () => stripJpegMetadata(jpeg));
}

// 5. C11 photo-upload body handling: JSON parse of a 14MB base64 payload and digest.
const largeBase64 = Buffer.from(syntheticJpeg(8000, 6000, 9 * 1048576)).toString('base64');
const body = JSON.stringify({ householdId: '11111111-1111-4111-8111-111111111111', uploadId: '22222222-2222-4222-8222-222222222222', jpeg: largeBase64 });
measure('json_parse_9MB_jpeg_body', () => JSON.parse(body));
measure('decode_base64_9MB_jpeg', () => Uint8Array.from(atob(largeBase64), (c) => c.charCodeAt(0)));
measure('decode_base64_9MB_jpeg_helper', () => decodeBase64(largeBase64));
const jpeg9 = syntheticJpeg(8000, 6000, 9 * 1048576);
measure('encode_base64_9MB_jpeg_helper', () => encodeBase64(jpeg9));
const { createHash } = await import('node:crypto');
measure('sha256_9MB_jpeg', () => createHash('sha256').update(jpeg9).digest('hex'));
