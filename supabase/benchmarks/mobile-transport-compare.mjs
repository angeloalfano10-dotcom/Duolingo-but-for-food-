// Compares two mobile-transport.mjs JSONL runs (baseline first, candidate second).
// Usage: node supabase/benchmarks/mobile-transport-compare.mjs baseline.jsonl current.jsonl
import { readFileSync } from 'node:fs';

const [baselinePath, currentPath] = process.argv.slice(2);
if (!baselinePath || !currentPath) {
  throw new Error('Usage: mobile-transport-compare.mjs baseline.jsonl current.jsonl');
}

function load(path) {
  const rows = new Map();
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const parsed = JSON.parse(line);
    // Edge handler benchmarks also emit structured request-log lines without a benchmark name.
    if (typeof parsed?.name !== 'string' || parsed.name === '') continue;
    rows.set(parsed.name, parsed);
  }
  return rows;
}

const baseline = load(baselinePath);
const current = load(currentPath);
if (baseline.size !== current.size) {
  throw new Error(`benchmark sets differ: ${baseline.size} baseline vs ${current.size} current`);
}

let parityFailures = 0;
for (const [name, before] of baseline) {
  const after = current.get(name);
  if (!after) throw new Error(`missing current benchmark: ${name}`);
  const beforeParity = JSON.stringify(before.parity ?? null);
  const afterParity = JSON.stringify(after.parity ?? null);
  if (beforeParity !== afterParity) {
    parityFailures += 1;
    console.log(`PARITY_MISMATCH ${name}: ${beforeParity} !== ${afterParity}`);
  }
  console.log(`MOBILE_BENCH ${name}`);
  const keys = [...new Set([...Object.keys(before.metrics), ...Object.keys(after.metrics)])];
  for (const key of keys) {
    const a = before.metrics[key];
    const b = after.metrics[key];
    let delta = '';
    if (typeof a === 'number' && typeof b === 'number' && a !== 0) {
      delta = ` (${(((b - a) / a) * 100).toFixed(1)}%)`;
    }
    console.log(`  ${key}: ${a} -> ${b}${delta}`);
  }
}

console.log(`MOBILE_BENCH_PARITY ${parityFailures === 0 ? 'PASS' : 'FAIL'}`);
if (parityFailures > 0) process.exitCode = 1;
