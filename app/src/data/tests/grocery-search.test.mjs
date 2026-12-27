import assert from 'node:assert/strict';
import test from 'node:test';
import { performance } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import {
  getGrocerySearchStats,
  searchGrocery,
  warmGrocerySearchIndex,
} from '../grocery/search.ts';
import {
  buildCustomSuggestion,
  personalisedSuggestions,
  suggestGroceries,
} from '../grocery/suggestions.ts';
import {
  clearGroceryPersonalisationActor,
  createPersonalisationStore,
} from '../grocery/personalisation.ts';
import { resolveCatalogueItem } from '../grocery/catalogue.ts';
import { normalizeTerm } from '../grocery/normalize.ts';

function memoryKeyValue() {
  const map = new Map();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
    key: (index) => [...map.keys()][index] ?? null,
    get length() { return map.size; },
  };
}

test('cold index initialisation and search stats are bounded', () => {
  const coldMs = warmGrocerySearchIndex();
  const stats = getGrocerySearchStats();
  assert.ok(stats.items >= 5000);
  assert.ok(stats.vocabulary > 3000);
  assert.ok(stats.postings > 10000);
  assert.ok(coldMs < 1500, `cold index build took ${coldMs}ms`);
});

test('required example searches return relevant ranked suggestions', () => {
  const topName = (query) => searchGrocery(query, { limit: 8 })[0]?.item.name.toLowerCase() ?? '';
  const names = (query) => searchGrocery(query, { limit: 8 }).map((entry) => entry.item.name.toLowerCase());

  const tomNames = names('tom');
  assert.ok(tomNames.some((name) => name.includes('tomato')), `expected tomato suggestions, got ${tomNames}`);
  assert.ok(tomNames.some((name) => name.includes('cherry tomato')) || searchGrocery('tom', { limit: 20 }).some((entry) => entry.item.normalized === 'cherry tomato'));
  assert.equal(topName('tom'), 'tomato');

  const chikn = names('chikn');
  assert.ok(chikn.length > 0 && chikn.every((name) => name.includes('chicken')), `chikn should match chicken: ${chikn}`);
  assert.ok(chikn.some((name) => name.includes('chicken breast')));

  assert.equal(topName('avocdo'), 'avocado');
  assert.equal(topName('auberg'), 'aubergine');
  assert.equal(resolveCatalogueItem(searchGrocery('eggplant')[0]?.item.name)?.normalized, 'aubergine');
  assert.equal(topName('greek yog'), 'greek yoghurt');
  assert.equal(topName('olive o'), 'olive oil');
  const redPep = searchGrocery('red pep', { limit: 20 }).map((entry) => entry.item.name.toLowerCase());
  assert.ok(redPep.some((name) => name.includes('red') && name.includes('pepper')), `red pep: ${redPep}`);
  assert.equal(topName('basmati'), 'basmati rice');
});

test('regional names, accents, abbreviations, plurals and spelling variants resolve', () => {
  const pairs = [
    ['courgette', 'zucchini'],
    ['coriander', 'cilantro'],
    ['rocket', 'arugula'],
    ['spring onion', 'scallion'],
    ['chickpeas', 'garbanzo beans'],
    ['minced beef', 'ground beef'],
    ['prawns', 'shrimp'],
    ['icing sugar', 'powdered sugar'],
    ['bicarbonate of soda', 'baking soda'],
  ];
  for (const [a, b] of pairs) {
    const left = searchGrocery(a, { limit: 5 })[0];
    const right = searchGrocery(b, { limit: 5 })[0];
    assert.ok(left && right, `${a}/${b} should return results`);
    assert.equal(left.item.id, right.item.id, `${a} and ${b} should rank the same item`);
  }
  assert.equal(searchGrocery('creme fraiche')[0]?.item.normalized, 'creme fraiche');
  assert.equal(searchGrocery('crème fraîche')[0]?.item.normalized, 'creme fraiche');
  assert.equal(searchGrocery('evoo')[0]?.item.normalized, 'extra virgin olive oil');
  assert.equal(searchGrocery('tomatoes')[0]?.item.normalized, 'tomato');
  assert.equal(searchGrocery('eggs')[0]?.item.normalized, 'egg');
  assert.equal(searchGrocery('egg')[0]?.item.normalized, 'egg');
});

test('typos, transposed letters, missing and repeated characters match', () => {
  assert.ok(searchGrocery('chiken')[0]?.item.name.toLowerCase().includes('chicken'));
  assert.ok(searchGrocery('chickeen')[0]?.item.name.toLowerCase().includes('chicken'));
  assert.equal(searchGrocery('avocdao')[0]?.item.normalized, 'avocado');
  assert.ok(searchGrocery('tomto')[0]?.item.name.toLowerCase().includes('tomato'));
  assert.ok(searchGrocery('yoghurt').length > 0);
  assert.ok(searchGrocery('yogrt')[0]?.item.name.toLowerCase().includes('yoghurt') || searchGrocery('yogrt')[0]?.item.name.toLowerCase().includes('yogurt'));
});

test('partial-word matching and word-order variations work', () => {
  const partial = searchGrocery('berg');
  assert.ok(partial.some((entry) => entry.item.normalized === 'aubergine'), 'berg should find aubergine');
  const reordered = searchGrocery('pepper red', { limit: 20 });
  assert.ok(reordered.some((entry) => entry.item.normalized === 'red bell pepper'), 'pepper red should find red bell pepper');
  const multi = searchGrocery('red pep');
  assert.ok(multi.length > 0);
  assert.ok(multi.every((entry) => normalizeTerm(entry.item.name).includes('pepper')));
});

test('short, empty and malformed inputs are safe and fuzzy matching stays conservative', () => {
  assert.deepEqual(searchGrocery(''), []);
  assert.deepEqual(searchGrocery('   '), []);
  assert.deepEqual(searchGrocery(null), []);
  assert.deepEqual(searchGrocery(undefined), []);
  assert.deepEqual(searchGrocery(42), []);
  assert.deepEqual(searchGrocery('!!!'), []);
  assert.ok(searchGrocery('a').length > 0, 'suggestions should appear from the first character');
  assert.ok(searchGrocery('a').length <= 8);
  // A short three-letter query must not pull in unrelated typo matches.
  const tom = searchGrocery('tom', { limit: 20 });
  assert.ok(tom.length > 0);
  assert.ok(tom.every((entry) => normalizeTerm(entry.item.name).includes('tom') || entry.item.aliases.some((alias) => alias.includes('tom'))));
  const longInput = 'tomato '.repeat(40);
  assert.ok(searchGrocery(longInput).length > 0);
});

test('ranking is deterministic and personalisation does not reorder unrelated matches', () => {
  const first = searchGrocery('olive o');
  const second = searchGrocery('olive o');
  assert.deepEqual(first.map((entry) => [entry.item.id, entry.score]), second.map((entry) => [entry.item.id, entry.score]));

  const boosts = new Map([
    ['grocery:toilet-roll', 1],
    ['grocery:olive-tapenade', 1],
  ]);
  const boosted = searchGrocery('olive o', { boosts });
  assert.ok(boosted.every((entry) => entry.item.normalized.includes('olive') || normalizeTerm(entry.item.name).includes('olive')));
  assert.ok(!boosted.some((entry) => entry.item.id === 'grocery:toilet-roll'));
  assert.equal(boosted[0]?.item.normalized, 'olive oil', 'personalisation must not displace a clear exact match');
});

test('quantity-aware search returns the parsed ingredient and quantity', () => {
  const results = searchGrocery('2kg potatoes');
  assert.ok(results.length > 0);
  assert.equal(results[0].item.normalized, 'potato');
  assert.equal(results[0].quantity, 2000);
  assert.equal(results[0].unit, 'g');
  assert.equal(results[0].quantityDisplay, '2 kg');
  const eggs = searchGrocery('6 eggs');
  assert.equal(eggs[0].item.normalized, 'egg');
  assert.equal(eggs[0].quantity, 6);
  const percent = searchGrocery('2% milk');
  assert.equal(percent[0]?.quantity, null);
  assert.ok(searchGrocery('2% milk').some((entry) => entry.item.normalized === 'milk' || entry.item.normalized === 'whole milk' || entry.item.name.includes('2%')));
});

test('existing-list annotations detect duplicates, merges and distinct products', () => {
  const existing = [
    { id: 'item-aubergine', name: 'Aubergine', amount: '2', checked: false },
    { id: 'item-eggs', name: 'Eggs', amount: '6', checked: true },
    { id: 'item-milk', name: 'Whole milk', amount: '2 L', checked: false },
  ];
  const eggplant = suggestGroceries({ query: 'eggplant', existing });
  assert.ok(eggplant.length > 0);
  assert.equal(eggplant[0].existing?.id, 'item-aubergine', 'eggplant should detect aubergine on the list');
  const eggs = suggestGroceries({ query: '6 eggs', existing });
  assert.equal(eggs[0].item.normalized, 'egg');
  assert.equal(eggs[0].existing?.id, 'item-eggs');
  assert.equal(eggs[0].existing?.checked, true);
  assert.equal(eggs[0].existing?.mergedAmount, '12');
  const oat = suggestGroceries({ query: 'oat milk', existing });
  assert.equal(oat[0].item.normalized, 'oat milk');
  assert.equal(oat[0].existing, undefined, 'oat milk must not merge with whole milk');
  const fresh = suggestGroceries({ query: 'tomato', existing: [{ id: 'i1', name: 'Canned chopped tomatoes', amount: '2 cans', checked: false }] });
  assert.equal(fresh[0].existing, undefined, 'fresh tomato must not merge with canned tomatoes');
});

test('personalised suggestions use household history, stay bounded and isolate households', () => {
  const storage = memoryKeyValue();
  let now = 1_000_000;
  const a = createPersonalisationStore({ actorId: 'alice', householdId: 'home-a', storage, now: () => now });
  for (let index = 0; index < 200; index += 1) {
    a.recordAdd({ itemId: `grocery:test-${index}`, name: `Test ${index}` }, 1);
    now += 1000;
  }
  a.recordAdd({ itemId: 'grocery:tomato', name: 'Tomato' }, 3);
  a.recordAdd({ itemId: 'grocery:tomato', name: 'Tomato' }, 2);
  a.recordChecked('grocery:tomato');
  const snapshot = a.snapshot();
  assert.ok(snapshot.entries.length <= 120, 'history must stay bounded');
  assert.ok(a.historySuggestions(5).some((entry) => entry.itemId === 'grocery:tomato'));
  const suggestions = personalisedSuggestions({ personalisation: a, limit: 6 });
  assert.equal(suggestions[0]?.item.normalized, 'tomato');
  assert.ok(suggestions.length > 0);
  const boosts = a.boosts();
  assert.ok((boosts.get('grocery:tomato') ?? 0) > 0);

  const b = createPersonalisationStore({ actorId: 'alice', householdId: 'home-b', storage, now: () => now });
  assert.equal(b.historySuggestions(5).length, 0, 'another household must not see home-a history');
  const otherActor = createPersonalisationStore({ actorId: 'bob', householdId: 'home-a', storage, now: () => now });
  assert.equal(otherActor.historySuggestions(5).length, 0);

  a.setCustomCategory('Dragon sauce', 'Household');
  assert.equal(a.customCategories()['dragon sauce'], 'Household');

  clearGroceryPersonalisationActor('alice', storage);
  const cleared = createPersonalisationStore({ actorId: 'alice', householdId: 'home-a', storage, now: () => now });
  assert.equal(cleared.historySuggestions(5).length, 0, 'sign-out clears local personalisation');
});

test('custom item suggestion classifies categories and respects overrides', () => {
  const custom = buildCustomSuggestion('2 bottles of dragon sauce');
  assert.ok(custom);
  assert.equal(custom.name, 'Dragon sauce');
  assert.equal(custom.quantity, 2);
  assert.equal(custom.unit, 'bottle');
  assert.equal(custom.aisle, 'Cupboard');
  const memories = { 'dragon sauce': 'Household' };
  assert.equal(buildCustomSuggestion('dragon sauce', [], { customCategories: memories })?.aisle, 'Household');
  assert.equal(buildCustomSuggestion('washing-up liquid')?.aisle, 'Household');
  assert.equal(buildCustomSuggestion('frozen peas')?.aisle, 'Frozen');
  assert.equal(buildCustomSuggestion('chicken breast')?.aisle, 'Fish & meat');
  assert.equal(buildCustomSuggestion('tomatoes')?.aisle, 'Veg & herbs');
  assert.equal(buildCustomSuggestion('milk')?.aisle, 'Dairy');
  assert.equal(buildCustomSuggestion('pasta')?.aisle, 'Cupboard');
});

test('warm search latency stays well under the 10 ms p95 target', () => {
  warmGrocerySearchIndex();
  const queries = [
    'tom', 'tomato', 'chikn', 'avocdo', 'auberg', 'eggplant', 'greek yog', 'olive o',
    'red pep', 'basmati', 'courgette', 'cilantro', 'chickpeas', '2kg potatoes',
    '500g chicken breast', '6 eggs', 'olive oil', 'peanut butter', 'frozen peas',
    'washing-up liquid', 'creme fraiche', 'wholemeal bread', 'a', 's', 'p', 'ch',
    'yoghurt', 'porridge oats', 'tinned tomatoes', 'ground cumin', 'gochujang',
    'harissa paste', 'toilet roll', 'kitchen roll', 'sparkling water', 'ice cream',
  ];
  for (let index = 0; index < 5; index += 1) {
    for (const query of queries) searchGrocery(query);
  }
  const samples = [];
  const started = performance.now();
  for (let iteration = 0; iteration < 40; iteration += 1) {
    for (const query of queries) {
      const t0 = performance.now();
      searchGrocery(query);
      samples.push(performance.now() - t0);
    }
  }
  const totalMs = performance.now() - started;
  samples.sort((a, b) => a - b);
  const percentile = (p) => samples[Math.min(samples.length - 1, Math.floor(samples.length * p))];
  const p50 = percentile(0.5);
  const p95 = percentile(0.95);
  const p99 = percentile(0.99);
  console.log(JSON.stringify({
    metric: 'warm-search-latency-ms',
    runs: samples.length,
    p50: Number(p50.toFixed(3)),
    p95: Number(p95.toFixed(3)),
    p99: Number(p99.toFixed(3)),
    throughputPerSecond: Math.round(samples.length / (totalMs / 1000)),
  }));
  assert.ok(p95 < 10, `expected p95 < 10ms, got ${p95.toFixed(2)}ms (p99 ${p99.toFixed(2)}ms)`);

  // Rapid repeated typing on a cached prefix stays fast too.
  const rapidStart = performance.now();
  for (let iteration = 0; iteration < 200; iteration += 1) {
    for (const query of ['t', 'to', 'tom', 'toma', 'tomat', 'tomato']) searchGrocery(query);
  }
  const rapidMs = performance.now() - rapidStart;
  assert.ok(rapidMs < 1000, `rapid typing took ${rapidMs.toFixed(1)}ms`);
});

test('catalogue size, index size and compressed catalogue size are reported', () => {
  const stats = getGrocerySearchStats();
  const source = readFileSync(new URL('../grocery/catalogue-data.ts', import.meta.url));
  const compressed = gzipSync(source).length;
  console.log(JSON.stringify({
    metric: 'catalogue-sizes',
    sourceBytes: source.length,
    gzipBytes: compressed,
    items: stats.items,
    vocabulary: stats.vocabulary,
    postings: stats.postings,
    indexBuildMs: stats.buildMs,
  }));
  assert.ok(source.length > 50000);
  assert.ok(compressed < source.length);
  const before = process.memoryUsage().heapUsed;
  warmGrocerySearchIndex();
  const after = process.memoryUsage().heapUsed;
  console.log(JSON.stringify({
    metric: 'heap-delta-after-index-bytes',
    delta: Math.max(0, after - before),
  }));
});
