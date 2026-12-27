// Lazy access to the bundled grocery catalogue, alias resolution and validation helpers.

import { getBundledCatalogue } from './catalogue-data.ts';
import { editDistance, normalizeTerm, singularizeTerm } from './normalize.ts';
import {
  AISLES,
  GROCERY_CATEGORIES,
  SHOPPING_UNITS,
  type CatalogueValidationIssue,
  type GroceryItem,
} from './types.ts';

export interface CatalogueIndex {
  items: readonly GroceryItem[];
  byId: Map<string, GroceryItem>;
  byNormalized: Map<string, GroceryItem>;
  /** Canonical names take precedence over aliases; the first deterministic alias wins. */
  byAlias: Map<string, GroceryItem>;
}

let cachedIndex: CatalogueIndex | null = null;

function buildIndex(): CatalogueIndex {
  const items = getBundledCatalogue();
  const byId = new Map<string, GroceryItem>();
  const byNormalized = new Map<string, GroceryItem>();
  const byAlias = new Map<string, GroceryItem>();

  for (const item of items) {
    byId.set(item.id, item);
    byNormalized.set(item.normalized, item);
  }
  for (const item of items) {
    for (const alias of item.aliases) {
      const normalizedAlias = normalizeTerm(alias);
      if (!normalizedAlias) continue;
      if (byNormalized.has(normalizedAlias)) continue;
      if (!byAlias.has(normalizedAlias)) byAlias.set(normalizedAlias, item);
    }
  }
  return { items, byId, byNormalized, byAlias };
}

/** Lazily builds and caches the catalogue search lookup maps. */
export function getCatalogueIndex(): CatalogueIndex {
  if (!cachedIndex) cachedIndex = buildIndex();
  return cachedIndex;
}

export function getCatalogueItems(): readonly GroceryItem[] {
  return getCatalogueIndex().items;
}

export function getCatalogueItem(id: string | undefined | null): GroceryItem | undefined {
  if (!id) return undefined;
  return getCatalogueIndex().byId.get(id);
}

/** Resolves an exact canonical name, alias, regional term or simple plural. */
export function resolveCatalogueItem(raw: string | undefined | null): GroceryItem | undefined {
  const normalized = normalizeTerm(raw ?? '');
  if (!normalized) return undefined;
  const index = getCatalogueIndex();
  const direct = index.byNormalized.get(normalized) ?? index.byAlias.get(normalized);
  if (direct) return direct;
  // Allow an explicit plural/singular mismatch only when it resolves uniquely.
  const candidates: GroceryItem[] = [];
  if (normalized.endsWith('s') && normalized.length > 3) {
    const singular = normalized.slice(0, -1);
    const found = index.byNormalized.get(singular) ?? index.byAlias.get(singular);
    if (found) candidates.push(found);
  } else {
    const found = index.byNormalized.get(`${normalized}s`) ?? index.byAlias.get(`${normalized}s`);
    if (found) candidates.push(found);
  }
  return candidates[0];
}

export interface CatalogueValidation {
  total: number;
  aliasCount: number;
  duplicates: CatalogueValidationIssue[];
  issues: CatalogueValidationIssue[];
  nearDuplicates: CatalogueValidationIssue[];
  categories: Record<string, number>;
}

/**
 * Validates the bundled catalogue. Near-duplicate detection catches plural-only duplicates,
 * accent-only duplicates and single-edit pairs inside the same category (known distinct short
 * names like pea/pear are allowed by the minimum length rule).
 */
export function validateCatalogue(items: readonly GroceryItem[]): CatalogueValidation {
  const issues: CatalogueValidationIssue[] = [];
  const duplicates: CatalogueValidationIssue[] = [];
  const nearDuplicates: CatalogueValidationIssue[] = [];
  const ids = new Set<string>();
  const names = new Map<string, GroceryItem>();
  const categorySet = new Set<string>(GROCERY_CATEGORIES);
  const aisleSet = new Set<string>(AISLES);
  const unitSet = new Set<string>(SHOPPING_UNITS);
  const categories: Record<string, number> = {};
  let aliasCount = 0;

  for (const item of items) {
    categories[item.category] = (categories[item.category] ?? 0) + 1;
    aliasCount += item.aliases.length;
    if (ids.has(item.id)) {
      duplicates.push({ kind: 'duplicate-id', detail: `Duplicate id ${item.id}`, id: item.id });
    }
    ids.add(item.id);
    if (!item.id.startsWith('grocery:')) {
      issues.push({ kind: 'duplicate-id', detail: `Unexpected id format ${item.id}`, id: item.id });
    }
    if (!categorySet.has(item.category)) {
      issues.push({ kind: 'invalid-category', detail: `Unknown category ${item.category}`, id: item.id });
    }
    if (!aisleSet.has(item.aisle)) {
      issues.push({ kind: 'invalid-aisle', detail: `Unknown aisle ${item.aisle}`, id: item.id });
    }
    if (!unitSet.has(item.defaultUnit)) {
      issues.push({ kind: 'invalid-unit', detail: `Unknown unit ${item.defaultUnit}`, id: item.id });
    }
    if (item.normalized !== normalizeTerm(item.name)) {
      issues.push({ kind: 'bad-normalized', detail: `Normalized mismatch for ${item.name}`, id: item.id });
    }
    if (!(item.popularity >= 0 && item.popularity <= 100)) {
      issues.push({ kind: 'bad-popularity', detail: `Popularity out of range for ${item.name}`, id: item.id });
    }
    const previous = names.get(item.normalized);
    if (previous) {
      duplicates.push({
        kind: 'duplicate-name',
        detail: `Duplicate normalized name ${item.normalized} (${previous.name} / ${item.name})`,
        id: item.id,
      });
    } else {
      names.set(item.normalized, item);
    }
    const aliasSeen = new Set<string>();
    for (const alias of item.aliases) {
      const normalizedAlias = normalizeTerm(alias);
      if (!normalizedAlias) {
        issues.push({ kind: 'empty-alias', detail: `Empty alias on ${item.name}`, id: item.id });
      }
      if (aliasSeen.has(normalizedAlias)) {
        duplicates.push({ kind: 'duplicate-name', detail: `Duplicate alias ${alias} on ${item.name}`, id: item.id });
      }
      aliasSeen.add(normalizedAlias);
    }
  }

  // Conservative near-duplicate detection: plural-folded names across the whole catalogue, or
  // same-category names of at least six characters that differ by one edit. A small allowlist
  // records genuinely distinct products whose names happen to be one edit apart.
  const acceptedNearPairs = new Set([
    'goat yoghurt|oat yoghurt',
    'muenster|munster',
    'grapeseed oil|rapeseed oil',
    'tortellini fresh|tortelloni fresh',
    'vitamin c tablets|vitamin d tablets',
    'aa batteries|aaa batteries',
  ]);
  const foldedNames = new Map<string, GroceryItem>();
  for (const item of items) {
    const words = item.normalized.split(' ');
    words[words.length - 1] = singularizeTerm(words[words.length - 1] ?? '');
    const folded = words.join(' ');
    const previous = foldedNames.get(folded);
    if (previous && previous.id !== item.id && previous.normalized !== item.normalized) {
      nearDuplicates.push({
        kind: 'near-duplicate',
        detail: `${previous.name} / ${item.name} (plural fold)`,
        id: item.id,
      });
    } else if (!previous) {
      foldedNames.set(folded, item);
    }
  }
  const byCategory = new Map<string, GroceryItem[]>();
  for (const item of items) {
    const list = byCategory.get(item.category) ?? [];
    list.push(item);
    byCategory.set(item.category, list);
  }
  for (const [category, list] of byCategory) {
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const a = list[i]!;
        const b = list[j]!;
        if (
          a.normalized.length >= 6
          && b.normalized.length >= 6
          && Math.abs(a.normalized.length - b.normalized.length) <= 1
          && editDistance(a.normalized, b.normalized, 1) <= 1
        ) {
          const pairKey = [a.normalized, b.normalized].sort().join('|');
          if (!acceptedNearPairs.has(pairKey)) {
            nearDuplicates.push({
              kind: 'near-duplicate',
              detail: `${a.name} / ${b.name} in ${category}`,
              id: b.id,
            });
          }
        }
      }
    }
  }

  return {
    total: items.length,
    aliasCount,
    duplicates,
    issues,
    nearDuplicates,
    categories,
  };
}
