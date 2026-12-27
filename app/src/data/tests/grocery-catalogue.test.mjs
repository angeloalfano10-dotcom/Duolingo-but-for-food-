import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  buildCatalogueFromSource,
  getBundledCatalogue,
} from '../grocery/catalogue-data.ts';
import { resolveCatalogueItem, validateCatalogue } from '../grocery/catalogue.ts';
import { AISLES, GROCERY_CATEGORIES, SHOPPING_UNITS } from '../grocery/types.ts';
import { normalizeTerm } from '../grocery/normalize.ts';

test('catalogue contains at least 5,000 genuinely distinct items with stable ids', () => {
  const first = buildCatalogueFromSource();
  const second = buildCatalogueFromSource();
  assert.ok(first.items.length >= 5000, `expected >=5000 items, got ${first.items.length}`);
  assert.equal(first.items.length, second.items.length);
  assert.deepEqual(first.items.map((item) => item.id), second.items.map((item) => item.id));
  assert.deepEqual(first.items.map((item) => item.name), second.items.map((item) => item.name));
  const ids = new Set(first.items.map((item) => item.id));
  const names = new Set(first.items.map((item) => item.normalized));
  assert.equal(ids.size, first.items.length, 'ids must be unique');
  assert.equal(names.size, first.items.length, 'normalised names must be unique');
  for (const item of first.items) {
    assert.match(item.id, /^grocery:[a-z0-9]+(?:-[a-z0-9]+)*$/, `stable id for ${item.name}`);
    assert.equal(item.normalized, normalizeTerm(item.name));
    assert.ok(item.name.trim().length > 0);
    assert.ok(item.aliases.every((alias) => typeof alias === 'string' && normalizeTerm(alias).length > 0));
  }
});

test('catalogue validation reports no duplicates, invalid metadata or near-duplicates', () => {
  const items = getBundledCatalogue();
  const report = validateCatalogue(items);
  assert.ok(report.total >= 5000);
  assert.deepEqual(report.issues, []);
  assert.deepEqual(report.duplicates, []);
  assert.deepEqual(
    report.nearDuplicates,
    [],
    `near duplicates: ${report.nearDuplicates.slice(0, 12).map((entry) => entry.detail).join('; ')}`,
  );
  assert.ok(report.aliasCount > 1000, `expected rich alias metadata, got ${report.aliasCount}`);
  for (const category of GROCERY_CATEGORIES) {
    assert.ok((report.categories[category] ?? 0) > 0, `category ${category} should be covered`);
  }
});

test('catalogue metadata uses valid categories, aisles, units and popularity', () => {
  const items = getBundledCatalogue();
  const categories = new Set(GROCERY_CATEGORIES);
  const aisles = new Set(AISLES);
  const units = new Set(SHOPPING_UNITS);
  for (const item of items) {
    assert.ok(categories.has(item.category), `${item.name} category`);
    assert.ok(aisles.has(item.aisle), `${item.name} aisle ${item.aisle}`);
    assert.ok(units.has(item.defaultUnit), `${item.name} unit ${item.defaultUnit}`);
    assert.ok(item.popularity >= 0 && item.popularity <= 100);
    assert.ok(item.singular.length > 0 && item.plural.length > 0);
  }
});

test('representative regional terminology resolves to one canonical ingredient', () => {
  const pairs = [
    ['aubergine', 'eggplant'],
    ['courgette', 'zucchini'],
    ['coriander', 'cilantro'],
    ['rocket', 'arugula'],
    ['spring onion', 'scallion'],
    ['chickpea', 'garbanzo beans'],
    ['beef mince', 'ground beef'],
    ['prawn', 'shrimp'],
    ['icing sugar', 'powdered sugar'],
    ['bicarbonate of soda', 'baking soda'],
    ['plain flour', 'all-purpose flour'],
    ['cornflour', 'cornstarch'],
    ['wholemeal bread', 'whole wheat bread'],
    ['yoghurt', 'yogurt'],
    ['swede', 'rutabaga'],
    ['mangetout', 'snow peas'],
    ['pak choi', 'bok choy'],
    ['canned chopped tomatoes', 'tinned tomatoes'],
    ['aluminium foil', 'tin foil'],
    ['washing-up liquid', 'dish soap'],
  ];
  for (const [a, b] of pairs) {
    const left = resolveCatalogueItem(a);
    const right = resolveCatalogueItem(b);
    assert.ok(left, `missing ${a}`);
    assert.ok(right, `missing ${b}`);
    assert.equal(left.id, right.id, `${a} and ${b} should resolve to the same ingredient`);
  }
});

test('allergen and cooking distinctions are not conflated', () => {
  const distinct = [
    ['whole milk', 'oat milk'],
    ['butter', 'peanut butter'],
    ['tomato', 'canned chopped tomatoes'],
    ['tomato', 'sun-dried tomatoes in oil'],
    ['coriander', 'ground coriander'],
    ['coriander', 'coriander seeds'],
    ['chicken breast', 'chicken thigh'],
    ['smoked paprika', 'paprika'],
    ['basmati rice', 'jasmine rice'],
    ['single cream', 'double cream'],
    ['peanut', 'almond'],
    ['sesame seeds', 'sunflower seeds'],
    ['wholemeal flour', 'almond flour'],
    ['pasta', 'gluten free pasta'],
  ];
  for (const [a, b] of distinct) {
    const left = resolveCatalogueItem(a);
    const right = resolveCatalogueItem(b);
    assert.ok(left, `missing ${a}`);
    assert.ok(right, `missing ${b}`);
    assert.notEqual(left.id, right.id, `${a} and ${b} must remain distinct`);
  }
});

test('international cuisines have meaningful coverage', () => {
  const items = getBundledCatalogue();
  const byCuisine = new Map();
  for (const item of items) {
    if (!item.cuisine) continue;
    const key = item.cuisine.toLowerCase();
    byCuisine.set(key, (byCuisine.get(key) ?? 0) + 1);
  }
  const required = [
    'mediterranean', 'middle eastern', 'african', 'latin american',
    'east and south east asian', 'south asian', 'european and eastern european',
  ];
  for (const cuisine of required) {
    assert.ok((byCuisine.get(cuisine) ?? 0) >= 30, `${cuisine} needs meaningful coverage`);
  }
  for (const name of ['gochujang', 'harissa', 'berbere', 'masa harina', 'za\'atar', 'tahini', 'miso paste']) {
    assert.ok(resolveCatalogueItem(name), `expected international ingredient ${name}`);
  }
});

test('alias metadata is normalised and does not duplicate canonical keys as separate items', () => {
  const items = getBundledCatalogue();
  const canonical = new Set(items.map((item) => item.normalized));
  let aliasCount = 0;
  for (const item of items) {
    for (const alias of item.aliases) {
      aliasCount += 1;
      assert.equal(alias, normalizeTerm(alias), `alias ${alias} should be normalised`);
      assert.notEqual(alias, item.normalized);
    }
  }
  assert.equal(aliasCount, validateCatalogue(items).aliasCount);
  assert.ok(canonical.size === items.length);
});

test('validation detects duplicate and near-duplicate synthetic entries', () => {
  const base = {
    id: 'grocery:test-tomato',
    name: 'Test tomato',
    normalized: 'test tomato',
    aliases: [],
    singular: 'Test tomato',
    plural: 'Test tomatoes',
    regionalVariants: [],
    abbreviations: [],
    category: 'produce',
    aisle: 'Veg & herbs',
    defaultUnit: 'piece',
    popularity: 50,
  };
  const duplicate = { ...base };
  const near = { ...base, id: 'grocery:test-tomatos', name: 'Test tomatos', normalized: 'test tomatos' };
  const invalid = { ...base, id: 'grocery:bad', name: 'Bad', normalized: 'bad', category: 'not-a-category', aisle: 'Nope', defaultUnit: 'crate', popularity: 200 };
  const report = validateCatalogue([base, duplicate, near, invalid]);
  assert.ok(report.duplicates.some((entry) => entry.kind === 'duplicate-name'));
  assert.ok(report.nearDuplicates.length > 0);
  assert.ok(report.issues.some((entry) => entry.kind === 'invalid-category'));
  assert.ok(report.issues.some((entry) => entry.kind === 'invalid-aisle'));
  assert.ok(report.issues.some((entry) => entry.kind === 'invalid-unit'));
  assert.ok(report.issues.some((entry) => entry.kind === 'bad-popularity'));
});

test('provenance and licensing documentation is bundled', () => {
  const provenance = readFileSync(new URL('../../../../content/grocery/PROVENANCE.md', import.meta.url), 'utf8');
  assert.match(provenance, /original/i);
  assert.match(provenance, /licen[cs]e/i);
  assert.match(provenance, /ODbL|redistribution/i);
  assert.match(provenance, /provenance/i);
});
