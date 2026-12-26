import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { encodeLookImage } from '../../app/src/data/look-wire.ts';

const root = resolve(process.argv[2] ?? '.');
const { proposeHandler } = await import(pathToFileURL(join(root, 'supabase/functions/_shared/propose-handler.mjs')));
const id = '00000000-0000-0000-0000-000000000001';
const version = { id, ingredients: [{ id: 'salt', name: 'Salt', quantity: 2, unit: 'tsp' }], steps: [] };
let requests = 0;
let responseBytes = 0;
async function hop(value) {
  requests++;
  responseBytes += Buffer.byteLength(JSON.stringify(value));
  await new Promise((done) => setTimeout(done, 5)); // simulated network hop, not production latency
  return value;
}
const endpoint = proposeHandler({
  authenticate: () => hop({ actor: id, authorization: 'Bearer benchmark' }),
  request: (path) => hop(path.includes('/cooks') ? [{ dish_id: id, household_id: id, version_id: id }] : [{ allergies: [] }]),
  rpc: (name) => hop(name === 'get_recipe' ? { version, dish: { id } }
    : name === 'get_proposal_context' ? { dishId: id, householdId: id, cookVersionId: id, version, allergies: [] }
      : { id }),
}, async (_context, draft) => {
  await hop({ reservation: id });
  const result = draft();
  await hop(null);
  return result;
});
const samples = [];
for (let i = 0; i < 25; i++) {
  const start = performance.now();
  const response = await endpoint(new Request('https://example.test/propose', {
    method: 'POST', body: JSON.stringify({ cookId: id, feedback: 'Use 1 tsp of salt.' }),
  }));
  if (!response.ok) throw new Error('Proposal failed: ' + response.status);
  samples.push(performance.now() - start);
}
samples.sort((a, b) => a - b);
console.log(JSON.stringify({ proposal_requests: requests / 25, response_bytes: responseBytes / 25, median_ms: samples[12], p95_ms: samples[23] }));

for (const size of [128 * 1024, 1024 * 1024, 2_100_000]) {
  const jpeg = Buffer.alloc(size, 42).toString('base64');
  const json = Buffer.byteLength(JSON.stringify({ versionId: id, stepId: 'sear', jpeg, consent: true }));
  const binary = encodeLookImage(id, 'sear', jpeg).byteLength;
  console.log(JSON.stringify({ photo_bytes: size, json_bytes: json, binary_bytes: binary }));
}
