import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gradeLook } from './grade.mjs';
import { validateLookManifest } from './manifest.mjs';

function isJpeg(bytes) {
  return bytes instanceof Uint8Array && bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8;
}

// Runs the 100 labelled photos through the Look endpoint and grades the real responses.
// Nothing is filled in when a photo is missing or a request fails: those cases fail the run.
export async function runLookEvaluation({ manifest, request, readFileBytes }) {
  const rows = validateLookManifest(manifest);
  const observed = {};
  const requestErrors = [];
  for (const row of rows) {
    let bytes;
    try {
      bytes = await readFileBytes(row.photo);
    } catch {
      requestErrors.push({ id: row.id, error: 'Photo file could not be read.' });
      continue;
    }
    if (!isJpeg(bytes)) {
      requestErrors.push({ id: row.id, error: 'Photo file is not a JPEG.' });
      continue;
    }
    let response;
    try {
      response = await request({
        versionId: row.versionId,
        stepId: row.stepId,
        jpeg: Buffer.from(bytes).toString('base64'),
        consent: true,
      });
    } catch {
      requestErrors.push({ id: row.id, error: 'Look request failed.' });
      continue;
    }
    const answer = response?.json;
    if (response?.status !== 200 || !answer || typeof answer !== 'object' || Array.isArray(answer)) {
      requestErrors.push({ id: row.id, error: `Look returned HTTP ${response?.status ?? 'none'}.` });
      continue;
    }
    observed[row.id] = answer;
  }
  const graded = gradeLook(rows, observed);
  const sameVerdict = (row) => observed[row.id]?.verdict === row.verdict;
  const interpretable = rows.filter((row) => row.interpretable);
  const uninterpretable = rows.filter((row) => !row.interpretable);
  const labels = {};
  for (const { verdict } of rows) labels[verdict] = (labels[verdict] ?? 0) + 1;
  return {
    ...graded,
    passed: graded.passed && requestErrors.length === 0,
    requestErrors,
    interpretable: {
      total: interpretable.length,
      matches: interpretable.filter(sameVerdict).length,
    },
    uninterpretable: {
      total: uninterpretable.length,
      matches: uninterpretable.filter(sameVerdict).length,
    },
    labels,
  };
}

async function main() {
  const manifestPath = resolve(process.argv[2] ?? 'labels.json');
  const endpoint = process.env.BUTTERTHUMB_LOOK_ENDPOINT;
  const token = process.env.BUTTERTHUMB_ACCESS_TOKEN;
  const anonKey = process.env.BUTTERTHUMB_ANON_KEY;
  if (!endpoint || !token) {
    console.error('Set BUTTERTHUMB_LOOK_ENDPOINT and BUTTERTHUMB_ACCESS_TOKEN before running.');
    process.exitCode = 1;
    return;
  }
  let manifest;
  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  } catch {
    console.error(`Could not read the label manifest at ${manifestPath}.`);
    process.exitCode = 1;
    return;
  }
  const base = dirname(manifestPath);
  const report = await runLookEvaluation({
    manifest,
    readFileBytes: (photo) => readFile(resolve(base, photo)),
    request: async (body) => {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer ' + token,
          ...(anonKey ? { apikey: anonKey } : {}),
        },
        body: JSON.stringify(body),
      });
      const text = await response.text();
      let json = null;
      try { json = text === '' ? null : JSON.parse(text); } catch { json = null; }
      return { status: response.status, json };
    },
  });
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.passed ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
