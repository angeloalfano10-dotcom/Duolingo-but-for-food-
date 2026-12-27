import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const root = resolve(process.argv[2] ?? '.');
const { accountExportHandler } = await import(pathToFileURL(join(root, 'supabase/functions/_shared/privacy.mjs')).href);
const percent = (values, p) => values[Math.ceil(values.length * p) - 1];
for (const count of [100, 1000, 5000]) {
  const photoKeys = Array.from({ length: count }, (_, i) => 'home/photo-' + i + '.jpeg');
  const data = { photoKeys, dishes: Array.from({ length: count / 5 }, (_, i) => ({ id: i, name: 'Recipe', notes: 'Text '.repeat(100) })) };
  const times = [];
  let peakHeapDelta = 0, maxConcurrent = 0, calls = 0, bytes = 0;
  for (let i = 0; i < 11; i++) {
    global.gc?.();
    let active = 0;
    const heap = process.memoryUsage().heapUsed;
    const sample = setInterval(() => { peakHeapDelta = Math.max(peakHeapDelta, process.memoryUsage().heapUsed - heap); }, 2);
    const endpoint = accountExportHandler({
      authenticate: async () => ({ actor: 'scope-owner', authorization: 'Bearer owner' }),
      rpc: async () => data,
      async request(_path, { body }) {
        calls++;
        maxConcurrent = Math.max(maxConcurrent, ++active);
        await new Promise((done) => setTimeout(done, 12)); // fixed synthetic Storage RTT
        active--;
        return body.paths.map((path) => ({ path, signedURL: '/object/sign/household-photos/' + path + '?token=benchmark' }));
      },
    }, 'https://example.test');
    try {
      const start = performance.now();
      const response = await endpoint(new Request('https://example.test/export', { method: 'POST' }));
      if (!response.ok) throw new Error('Unexpected export status ' + response.status);
      bytes = 0;
      for await (const chunk of response.body) {
        bytes += chunk.byteLength;
        peakHeapDelta = Math.max(peakHeapDelta, process.memoryUsage().heapUsed - heap);
      }
      times.push(performance.now() - start);
    } finally {
      clearInterval(sample);
    }
  }
  const elapsed = times.reduce((a, b) => a + b, 0);
  times.sort((a, b) => a - b);
  console.log(JSON.stringify({ photos: count, median_ms: percent(times,.5), p95_ms: percent(times,.95),
    operations_per_second: 11_000 / elapsed, signing_requests: calls / 11, max_concurrent: maxConcurrent,
    payload_bytes: bytes, sampled_peak_heap_delta: peakHeapDelta }));
}
