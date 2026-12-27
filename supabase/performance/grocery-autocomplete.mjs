// Grocery autocomplete performance benchmark (Node measurement, not a Hermes/device claim).
// Reports cold index initialisation, warm latency percentiles, fuzzy worst case, rapid typing,
// throughput, personalisation overhead, memory and catalogue/index sizes.
//
// Run with Node 24: node --expose-gc supabase/performance/grocery-autocomplete.mjs

import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import {
  getGrocerySearchStats,
  searchGrocery,
  warmGrocerySearchIndex,
} from '../../app/src/data/grocery/search.ts';
import { getBundledCatalogue } from '../../app/src/data/grocery/catalogue-data.ts';
import { validateCatalogue } from '../../app/src/data/grocery/catalogue.ts';
import { createPersonalisationStore } from '../../app/src/data/grocery/personalisation.ts';
import { suggestGroceries, personalisedSuggestions } from '../../app/src/data/grocery/suggestions.ts';

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return Number(sorted[index].toFixed(3));
}

function measure(fn, iterations) {
  const samples = [];
  for (let index = 0; index < iterations; index += 1) {
    const started = performance.now();
    fn(index);
    samples.push(performance.now() - started);
  }
  samples.sort((a, b) => a - b);
  return {
    runs: samples.length,
    p50: percentile(samples, 0.5),
    p95: percentile(samples, 0.95),
    p99: percentile(samples, 0.99),
    max: Number(samples[samples.length - 1]!.toFixed(3)),
  };
}

if (typeof global.gc === 'function') global.gc();
const memoryBefore = process.memoryUsage().heapUsed;
const coldMs = warmGrocerySearchIndex();
const stats = getGrocerySearchStats();
if (typeof global.gc === 'function') global.gc();
const memoryAfter = process.memoryUsage().heapUsed;

const source = readFileSync(new URL('../../app/src/data/grocery/catalogue-data.ts', import.meta.url));
const catalogue = getBundledCatalogue();
const validation = validateCatalogue(catalogue);

const representativeQueries = [
  'tom', 'tomato', 'chikn', 'avocdo', 'auberg', 'eggplant', 'greek yog', 'olive o',
  'red pep', 'basmati', 'courgette', 'cilantro', 'chickpeas', '2kg potatoes',
  '500g chicken breast', '6 eggs', '2 bottles of milk', '1 dozen eggs', 'olive oil',
  'peanut butter', 'frozen peas', 'washing-up liquid', 'creme fraiche', 'wholemeal bread',
  'yoghurt', 'porridge oats', 'tinned tomatoes', 'ground cumin', 'gochujang', 'harissa paste',
  'toilet roll', 'kitchen roll', 'sparkling water', 'ice cream', 'a', 's', 'p', 'ch',
];

// Focused cold/warm latency on every query type.
const prefix = measure((i) => searchGrocery(representativeQueries[i % 10]), 400);
const alias = measure((i) => searchGrocery(['eggplant', 'aubergine', 'cilantro', 'coriander', 'evoo'][i % 5]), 300);
const partial = measure((i) => searchGrocery(['berg', 'mato', 'sta', 'choc'][i % 4]), 250);
const fuzzyWorstCase = measure((i) => searchGrocery(['chikn', 'avocdo', 'chickeen', 'tomatos', 'yogrt', 'xxxyyy'][i % 6]), 250);
const measured = measure((i) => searchGrocery(representativeQueries[i % representativeQueries.length]), 1500);

const rapidStart = performance.now();
for (let iteration = 0; iteration < 50; iteration += 1) {
  for (const query of ['t', 'to', 'tom', 'toma', 'tomat', 'tomato']) searchGrocery(query);
}
const rapidTypingMs = performance.now() - rapidStart;

const throughputStart = performance.now();
let throughputCount = 0;
while (performance.now() - throughputStart < 500) {
  searchGrocery(representativeQueries[throughputCount % representativeQueries.length]);
  throughputCount += 1;
}
const throughputPerSecond = Math.round(throughputCount / ((performance.now() - throughputStart) / 1000));

const personalisationStorage = new Map();
const storage = {
  getItem: (key) => personalisationStorage.get(key) ?? null,
  setItem: (key, value) => { personalisationStorage.set(key, value); },
  removeItem: (key) => { personalisationStorage.delete(key); },
};
let now = Date.now();
const personalisation = createPersonalisationStore({ actorId: 'bench', householdId: 'home', storage, now: () => now });
for (let index = 0; index < 40; index += 1) {
  personalisation.recordAdd({ itemId: `grocery:item-${index}`, name: `Item ${index}` }, 1);
  now += 1000;
}
personalisation.recordAdd({ itemId: 'grocery:tomato', name: 'Tomato' }, 6);
personalisation.recordChecked('grocery:tomato');
const baseLatency = measure((i) => searchGrocery(representativeQueries[i % representativeQueries.length]), 300);
const boosts = personalisation.boosts();
const boostedLatency = measure((i) => searchGrocery(representativeQueries[i % representativeQueries.length], { boosts }), 300);
const suggestLatency = measure((i) => suggestGroceries({ query: representativeQueries[i % representativeQueries.length], existing: [], personalisation }), 300);
const suggestEmptyLatency = measure(() => personalisedSuggestions({ personalisation, limit: 8 }), 200);

const indexSizeEstimate = JSON.stringify({
  items: stats.items,
  vocabulary: stats.vocabulary,
  postings: stats.postings,
}).length;

const report = {
  environment: {
    runtime: 'Node.js ' + process.version,
    note: 'In-process Node measurement; not Hermes or real-device/iPhone performance.',
  },
  catalogue: {
    items: catalogue.length,
    aliases: validation.aliasCount,
    categories: validation.categories,
    sourceBytes: source.length,
    gzipBytes: gzipSync(source).length,
    duplicates: validation.duplicates.length,
    nearDuplicates: validation.nearDuplicates.length,
  },
  index: {
    coldInitMs: coldMs,
    vocabulary: stats.vocabulary,
    postings: stats.postings,
    estimatedMetadataBytes: indexSizeEstimate,
    heapDeltaBytes: Math.max(0, memoryAfter - memoryBefore),
  },
  latencyMs: {
    prefix,
    alias,
    partial,
    fuzzyWorstCase,
    measured,
    personalisationOverheadP95: Number((boostedLatency.p95 - baseLatency.p95).toFixed(3)),
    suggestionFacade: suggestLatency,
    emptyQueryPersonalised: suggestEmptyLatency,
  },
  rapidTyping: {
    sequenceLength: 300,
    totalMs: Number(rapidTypingMs.toFixed(2)),
    averageMsPerKeystroke: Number((rapidTypingMs / 300).toFixed(3)),
  },
  throughputPerSecond,
  target: {
    p95Under10ms: measured.p95 < 10,
  },
};

console.log(JSON.stringify(report, null, 2));
if (measured.p95 >= 10) {
  console.error('Grocery autocomplete warm p95 exceeded the 10 ms target on this runner.');
}
