// Facade combining quantity parsing, local search, personalisation, existing-list matching
// and automatic categorisation. Used by the smart shopping UI and by data-layer tests.

import { classifyAisle } from './aisles.ts';
import { getCatalogueItem, resolveCatalogueItem } from './catalogue.ts';
import { normalizeTerm } from './normalize.ts';
import {
  combineAmountText,
  formatShoppingQuantity,
  parseGroceryQuantity,
  parseShoppingAmountParts,
} from './quantity.ts';
import { searchGrocery } from './search.ts';
import { defaultStapleIds } from './personalisation.ts';
import type { PersonalisationStore } from './personalisation.ts';
import type {
  Aisle,
  GroceryItem,
  GrocerySuggestion,
  ParsedGroceryQuery,
  ShoppingUnit,
} from './types.ts';

export interface ExistingShoppingItem {
  id: string;
  name: string;
  amount: string;
  aisle?: string;
  checked: boolean;
  probablyHave?: boolean;
}

export interface GroceryMatchTarget {
  existing: ExistingShoppingItem;
  /** 'exact' when the same canonical catalogue item (or alias) is already on the list. */
  match: 'exact' | 'normalized';
}

/**
 * Finds the existing household list row for a catalogue item using canonical identity,
 * aliases and normalised names. Distinct products (whole milk vs oat milk, fresh tomatoes
 * vs canned tomatoes) keep distinct catalogue ids and never merge accidentally.
 */
export function findExistingItem(
  item: Pick<GroceryItem, 'id' | 'normalized' | 'aliases' | 'name'>,
  existing: readonly ExistingShoppingItem[],
): GroceryMatchTarget | undefined {
  const itemNames = new Set<string>([item.normalized, ...item.aliases.map(normalizeTerm)]);
  for (const candidate of existing) {
    const resolved = resolveCatalogueItem(candidate.name);
    if (resolved && resolved.id === item.id) {
      return { existing: candidate, match: 'exact' };
    }
    const normalized = normalizeTerm(candidate.name);
    if (itemNames.has(normalized)) return { existing: candidate, match: 'normalized' };
  }
  return undefined;
}

export function findExistingForName(
  name: string,
  existing: readonly ExistingShoppingItem[],
): GroceryMatchTarget | undefined {
  const item = resolveCatalogueItem(name);
  if (item) {
    const found = findExistingItem(item, existing);
    if (found) return found;
  }
  const normalized = normalizeTerm(name);
  if (!normalized) return undefined;
  for (const candidate of existing) {
    if (normalizeTerm(candidate.name) === normalized) {
      return { existing: candidate, match: 'normalized' };
    }
  }
  return undefined;
}

function attachExisting(
  suggestion: GrocerySuggestion,
  existing: readonly ExistingShoppingItem[],
): GrocerySuggestion {
  const found = findExistingItem(suggestion.item, existing);
  if (!found) return suggestion;
  const merged = suggestion.quantity !== null
    ? combineAmountText(found.existing.amount, suggestion.quantity, suggestion.unit)
    : undefined;
  return {
    ...suggestion,
    existing: {
      id: found.existing.id,
      name: found.existing.name,
      amount: found.existing.amount,
      checked: found.existing.checked,
      ...(merged ? { mergedAmount: merged } : {}),
    },
  };
}

export interface SuggestGroceriesInput {
  query: string;
  existing?: readonly ExistingShoppingItem[];
  boosts?: ReadonlyMap<string, number>;
  limit?: number;
  personalisation?: PersonalisationStore;
}

/** Searches the catalogue and annotates results with existing-list state. */
export function suggestGroceries(input: SuggestGroceriesInput): GrocerySuggestion[] {
  const existing = input.existing ?? [];
  const boosts = input.boosts ?? input.personalisation?.boosts();
  const results = searchGrocery(input.query ?? '', {
    limit: input.limit ?? 8,
    ...(boosts ? { boosts } : {}),
  });
  return results.map((suggestion) => attachExisting(suggestion, existing));
}

/** Suggestions shown before typing: household history first, then curated staples. */
export function personalisedSuggestions(input: {
  existing?: readonly ExistingShoppingItem[];
  personalisation?: PersonalisationStore;
  boosts?: ReadonlyMap<string, number>;
  limit?: number;
} = {}): GrocerySuggestion[] {
  const existing = input.existing ?? [];
  const limit = Math.max(1, Math.min(20, input.limit ?? 8));
  const store = input.personalisation;
  const boosts = input.boosts ?? store?.boosts() ?? new Map<string, number>();
  const history = store?.historySuggestions(limit) ?? [];
  const suggestions: GrocerySuggestion[] = [];
  const seen = new Set<string>();

  for (const entry of history) {
    const fallback = getCatalogueItem(entry.itemId) ?? resolveCatalogueItem(entry.name);
    if (!fallback || seen.has(fallback.id)) continue;
    seen.add(fallback.id);
    const suggestion: GrocerySuggestion = {
      item: fallback,
      score: 100 + (boosts.get(fallback.id) ?? 0) * 50,
      match: 'exact',
      highlights: [],
      quantity: null,
      unit: fallback.defaultUnit,
      quantityDisplay: '',
    };
    suggestions.push(attachExisting(suggestion, existing));
    if (suggestions.length >= limit) return suggestions;
  }

  // Fill with curated staples (popularity fallback) without repeating history items.
  const stapleItems = defaultStapleIds()
    .map((id) => getCatalogueItem(id))
    .filter((item): item is GroceryItem => Boolean(item));
  const sortedStaples = [...stapleItems].sort((a, b) => b.popularity - a.popularity || a.normalized.localeCompare(b.normalized));
  for (const item of sortedStaples) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    suggestions.push(attachExisting({
      item,
      score: 10 + item.popularity * 0.1,
      match: 'exact',
      highlights: [],
      quantity: null,
      unit: item.defaultUnit,
      quantityDisplay: '',
    }, existing));
    if (suggestions.length >= limit) break;
  }
  return suggestions;
}

export interface CustomGrocerySuggestion {
  custom: true;
  name: string;
  query: string;
  quantity: number | null;
  unit: ShoppingUnit;
  quantityDisplay: string;
  aisle: Aisle;
  existing?: {
    id: string;
    name: string;
    amount: string;
    checked: boolean;
    mergedAmount?: string;
  };
}

/** Builds the "Add custom item" row when the catalogue has no suitable match. */
export function buildCustomSuggestion(
  rawQuery: string,
  existing: readonly ExistingShoppingItem[] = [],
  options: { customCategories?: Record<string, string>; aisleOverride?: string } = {},
): CustomGrocerySuggestion | null {
  const parsed = parseGroceryQuantity(rawQuery);
  const name = parsed.query.trim().replace(/\s+/g, ' ');
  if (!name) return null;
  const aisle = options.aisleOverride && options.aisleOverride.trim()
    ? (options.aisleOverride as Aisle)
    : classifyAisle(name, { customCategories: options.customCategories });
  const found = findExistingForName(name, existing);
  const merged = parsed.quantity !== null && found
    ? combineAmountText(found.existing.amount, parsed.quantity, parsed.unit)
    : undefined;
  return {
    custom: true,
    name: name.charAt(0).toUpperCase() + name.slice(1),
    query: parsed.query,
    quantity: parsed.hasQuantity ? parsed.quantity : null,
    unit: parsed.hasQuantity ? parsed.unit : 'piece',
    quantityDisplay: parsed.hasQuantity ? parsed.display : '',
    aisle,
    ...(found ? {
      existing: {
        id: found.existing.id,
        name: found.existing.name,
        amount: found.existing.amount,
        checked: found.existing.checked,
        ...(merged ? { mergedAmount: merged } : {}),
      },
    } : {}),
  };
}

export interface ResolvedGrocerySelection {
  itemId?: string;
  name: string;
  quantity: number | null;
  unit: ShoppingUnit;
  aisle: Aisle;
  quantityDisplay: string;
  existing?: ExistingShoppingItem;
  isCustom: boolean;
  /** True when adding the same item with no amount would be a no-op (already active). */
  alreadyActiveWithoutQuantity: boolean;
}

/** Resolves a tapped catalogue suggestion into the payload sent to the shopping list. */
export function resolveSuggestionSelection(
  suggestion: GrocerySuggestion,
  existing: readonly ExistingShoppingItem[] = [],
): ResolvedGrocerySelection {
  const match = findExistingItem(suggestion.item, existing);
  return {
    itemId: suggestion.item.id,
    name: match ? match.existing.name : suggestion.item.name,
    quantity: suggestion.quantity,
    unit: suggestion.quantity !== null ? suggestion.unit : suggestion.item.defaultUnit,
    aisle: suggestion.item.aisle,
    quantityDisplay: suggestion.quantityDisplay,
    ...(match ? { existing: match.existing } : {}),
    isCustom: false,
    alreadyActiveWithoutQuantity: Boolean(match && !match.existing.checked && suggestion.quantity === null),
  };
}

export function resolveCustomSelection(
  suggestion: CustomGrocerySuggestion,
): ResolvedGrocerySelection {
  return {
    name: suggestion.name,
    quantity: suggestion.quantity,
    unit: suggestion.unit,
    aisle: suggestion.aisle,
    quantityDisplay: suggestion.quantityDisplay,
    ...(suggestion.existing ? { existing: suggestion.existing as ExistingShoppingItem } : {}),
    isCustom: true,
    alreadyActiveWithoutQuantity: Boolean(suggestion.existing && !suggestion.existing.checked && suggestion.quantity === null),
  };
}

export function quantityLabel(quantity: number | null, unit: ShoppingUnit): string {
  return formatShoppingQuantity(quantity, unit);
}

/** Returns the parsed quantity for UI preview/tests. */
export function parseQuery(raw: string): ParsedGroceryQuery {
  return parseGroceryQuantity(raw);
}

export function amountParts(text: string) {
  return parseShoppingAmountParts(text);
}
