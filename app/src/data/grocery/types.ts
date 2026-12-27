// Shared types for the local grocery catalogue, search and list helpers.
// These are local to the app data layer; they do not change the shared Api contract.

export const GROCERY_CATEGORIES = [
  'produce',
  'meat_poultry',
  'seafood',
  'dairy_eggs',
  'bakery',
  'grains_pasta',
  'beans_legumes',
  'herbs_spices',
  'oils_sauces',
  'baking',
  'nuts_seeds',
  'breakfast',
  'snacks',
  'canned',
  'frozen',
  'plant_based',
  'drinks',
  'international',
  'cleaning',
  'kitchen_consumables',
  'toiletries_household',
] as const;

export type GroceryCategory = (typeof GROCERY_CATEGORIES)[number];

/** Butterthumb's existing shopping-list sections, including Frozen (backend) and Household. */
export const AISLES = [
  'Produce',
  'Veg & herbs',
  'Protein',
  'Fish & meat',
  'Dairy',
  'Bakery',
  'Pantry',
  'Cupboard',
  'Spice',
  'Frozen',
  'Drinks',
  'Household',
  'Other',
  'Added',
] as const;

export type Aisle = (typeof AISLES)[number];

/**
 * Units accepted by C8's add_shopping_list_item RPC. The original recipe units are preserved;
 * practical grocery container/count units are additive and never silently converted.
 */
export const SHOPPING_UNITS = [
  'g',
  'ml',
  'tsp',
  'tbsp',
  'piece',
  'clove',
  'pinch',
  'to_taste',
  'bunch',
  'can',
  'pack',
  'packet',
  'bottle',
  'jar',
  'bag',
  'box',
  'carton',
  'punnet',
  'loaf',
  'head',
  'dozen',
  'tin',
  'roll',
  'slice',
  'sprig',
] as const;

export type ShoppingUnit = (typeof SHOPPING_UNITS)[number];

export interface GroceryItem {
  /** Stable identifier derived from the canonical name (versioned format `grocery:<slug>`). */
  id: string;
  /** Canonical display name, singular where sensible (e.g. "Aubergine"). */
  name: string;
  /** Normalised, accent-free, lowercase search name. */
  normalized: string;
  aliases: string[];
  singular: string;
  plural: string;
  regionalVariants: string[];
  abbreviations: string[];
  category: GroceryCategory;
  subcategory?: string;
  aisle: Aisle;
  defaultUnit: ShoppingUnit;
  /** 0..100 general grocery popularity, curated per item. */
  popularity: number;
  cuisine?: string;
}

export interface CatalogueValidationIssue {
  kind: 'duplicate-id' | 'duplicate-name' | 'near-duplicate' | 'invalid-category'
    | 'invalid-aisle' | 'invalid-unit' | 'empty-alias' | 'bad-normalized' | 'bad-popularity';
  detail: string;
  id?: string;
}

export interface ParsedGroceryQuery {
  /** The part of the input to search the catalogue with. */
  query: string;
  /** Original input. */
  raw: string;
  quantity: number | null;
  unit: ShoppingUnit;
  /** Display string for the quantity/unit, e.g. "2 kg" or "1 dozen". */
  display: string;
  /** True when a quantity was understood from the input. */
  hasQuantity: boolean;
  /** True when the input contained a number-looking token that is part of a product name. */
  protectedNumber: boolean;
  /** Reason a numeric quantity was rejected or left untouched. */
  note?: 'invalid-quantity' | 'too-large' | 'ambiguous-unit' | 'product-name-number';
}

export type MatchKind = 'exact' | 'alias' | 'prefix' | 'multi' | 'partial' | 'fuzzy';

export interface GrocerySuggestion {
  item: GroceryItem;
  /** Deterministic combined score; higher is better. */
  score: number;
  match: MatchKind;
  /** Character ranges in the canonical display name to highlight. */
  highlights: Array<[number, number]>;
  quantity: number | null;
  unit: ShoppingUnit;
  quantityDisplay: string;
  /** Existing household list row matched to this catalogue item, when there is one. */
  existing?: {
    id: string;
    name: string;
    amount: string;
    checked: boolean;
    /** Canonical quantity after adding the typed quantity, when arithmetic is compatible. */
    mergedAmount?: string;
  };
}

export interface GrocerySearchOptions {
  limit?: number;
  /** Personalisation scores (item id -> bounded boost) applied after match quality. */
  boosts?: ReadonlyMap<string, number>;
}

export interface GroceryHistoryEntry {
  itemId: string;
  name: string;
  count: number;
  lastAddedAt: number;
  lastTickedAt?: number;
  checkouts: number;
}

export interface GroceryPersonalisationData {
  version: 1;
  entries: GroceryHistoryEntry[];
}
