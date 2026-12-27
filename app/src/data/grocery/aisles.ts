// Maps catalogue categories and server aisle labels onto Butterthumb's existing shopping-list
// sections. Custom items use lightweight keyword rules and the household's previously chosen
// categories — never an AI call.

import { normalizeTerm } from './normalize.ts';
import type { Aisle, GroceryCategory, GroceryItem } from './types.ts';
import { AISLES } from './types.ts';

const LEGACY_UI_MAP: Record<string, Aisle> = {
  Produce: 'Veg & herbs',
  Meat: 'Fish & meat',
  Fish: 'Fish & meat',
  'Dry goods': 'Cupboard',
  Bakery: 'Bakery',
  Dairy: 'Dairy',
  Frozen: 'Frozen',
  Drinks: 'Drinks',
  Spice: 'Spice',
  Pantry: 'Cupboard',
  Other: 'Other',
  Added: 'Added',
  'Veg & herbs': 'Veg & herbs',
  Protein: 'Protein',
  'Fish & meat': 'Fish & meat',
  Cupboard: 'Cupboard',
  Household: 'Household',
};

/** Aisle display order for grouping in the shopping screen (existing order extended). */
export const AISLE_ORDER: readonly Aisle[] = [
  'Produce', 'Veg & herbs', 'Protein', 'Fish & meat', 'Dairy', 'Bakery', 'Pantry',
  'Cupboard', 'Spice', 'Frozen', 'Drinks', 'Household', 'Other', 'Added',
];

export const HOUSEHOLD_AISLES: readonly Aisle[] = ['Household', 'Other', 'Added'];

export function isKnownAisle(value: string): value is Aisle {
  return (AISLES as readonly string[]).includes(value);
}

export function isBackendAllowedAisle(value: string): value is Aisle {
  return isKnownAisle(value);
}

const HOUSEHOLD_PATTERN =
  /\b(washing[- ]?up|liquid|dish soap|detergent|bleach|cleaner|cleaning|spray|polish|wipes|sponge|scourer|foil|cling film|parchment|kitchen roll|paper towel|toilet roll|loo roll|bin bag|bin liner|bin liners|rubbish bag|recycling bag|battery|batteries|light bulb|bulb|candle|matches|lighter|air freshener|deodoriser|shampoo|conditioner|shower gel|soap|toothpaste|toothbrush|razor|deodorant|tampon|sanitary|nappy|diaper|baby wipe|wet wipe|cotton wool|cotton bud|plaster|bandage|paracetamol|ibuprofen|vitamin|sunscreen|sun cream|moisturiser|hand cream|toothpick|straw|napkin|tin foil|aluminum foil|aluminium foil|freezer bag|zip lock)\b/i;

const PRODUCE_PATTERN =
  /\b(apple|apricot|avocado|banana|berry|berries|cherry|cherries|citrus|clementine|fig|fruit|grape|grapefruit|kiwi|lemon|lime|lychee|mango|melon|nectarine|orange|papaya|passion fruit|peach|pear|pineapple|plantain|plum|pomegranate|raspberry|rhubarb|strawberry|satsuma|tangerine|watermelon|vegetable|tomato|tomatoes|onion|garlic|potato|carrot|celery|cucumber|lettuce|spinach|kale|broccoli|cauliflower|mushroom|courgette|zucchini|aubergine|eggplant|cabbage|leek|pepper|chilli|chili|chillies|ginger|herb|parsley|coriander|basil|mint|dill|rosemary|thyme|sage|rocket|arugula|beetroot|beet|radish|shallot|sweetcorn|corn|peas|beansprouts|sprouts|squash|pumpkin|fennel|artichoke|asparagus|okra|yam|cassava|taro|turnip|swede)\b/i;

const MEAT_FISH_PATTERN =
  /\b(chicken|beef|pork|lamb|turkey|duck|goose|venison|rabbit|quail|meat|mince|steak|bacon|ham|sausage|sausages|chorizo|salami|salami|prosciutto|pancetta|brisket|ribs|brisket|fish|salmon|tuna|cod|haddock|prawn|shrimp|mackerel|sardine|anchovy|trout|sea bass|bream|halibut|hake|pollock|monkfish|mussel|clam|oyster|scallop|squid|crab|lobster|octopus|caviar|roe|surimi|fishcake|fish cake)\b/i;

const DAIRY_PATTERN =
  /\b(milk|butter|cheese|cheddar|mozzarella|parmesan|feta|halloumi|cream|yoghurt|yogurt|creme fraiche|egg|eggs|margarine|spread|skyr|kefir|paneer|ricotta|mascarpone|fromage frais|quark|buttermilk|ghee)\b/i;

const BAKERY_PATTERN =
  /\b(bread|loaf|baguette|roll|bun|buns|pitta|pita|naan|tortilla|wrap|bagel|bagels|croissant|pastry|pastries|cake|cakes|biscuit|biscuits|cookie|cookies|cracker|crackers|muffin|crumpet|scone|doughnut|donut|pretzel|sourdough|brioche|ciabatta|focaccia|bagel|pie|tart|quiche)\b/i;

const FROZEN_PATTERN = /\b(frozen|ice cream|ice lolly|ice lollies|ice pop|gelato|sorbet)\b/i;

const DRINKS_PATTERN =
  /\b(water|juice|cola|lemonade|soda|tonic|squash|cordial|coffee|tea|beer|lager|ale|cider|wine|champagne|prosecco|spirits|vodka|gin|rum|whisky|whiskey|brandy|tequila|liqueur|kombucha|smoothie|milkshake|energy drink|sports drink|chocolate milk)\b/i;

const SPICE_PATTERN =
  /\b(spice|spices|spice mix|seasoning|paprika|cumin|turmeric|cinnamon|nutmeg|clove|cloves|cardamom|oregano|thyme|rosemary|bay leaf|bay leaves|garam masala|curry powder|chilli powder|chili powder|coriander seed|coriander seeds|fennel seed|mustard seed|peppercorn|peppercorns|saffron|sumac|za'?atar|harissa|cajun|herbes de provence|black pepper|white pepper|salt)\b/i;

const CUPBOARD_PATTERN =
  /\b(flour|sugar|pasta|spaghetti|penne|fusilli|macaroni|rice|noodle|noodles|couscous|bulgur|quinoa|oats|oat|cereal|granola|muesli|lentil|lentils|chickpea|chickpeas|bean|beans|tinned|canned|passata|tomato puree|tomato paste|stock|stock cube|bouillon|oil|vinegar|sauce|ketchup|mayonnaise|mustard|chutney|pickle|jam|marmalade|honey|syrup|treacle|peanut butter|nut butter|spread|chocolate|cocoa|baking powder|bicarbonate|yeast|vanilla|essence|extract|raisins|sultanas|currants|nuts|almond|walnut|cashew|peanut|seed|seeds|popcorn|crisps|chips|biscuit|crackers|snack|soup|tuna|sweetcorn|baked beans)\b/i;

/** Keyword-based aisle classifier for custom items. */
export function classifyAisle(name: string, options: { customCategories?: Record<string, string> } = {}): Aisle {
  const normalized = normalizeTerm(name);
  if (!normalized) return 'Other';
  const remembered = options.customCategories?.[normalized];
  if (remembered && isKnownAisle(remembered)) return remembered;
  if (FROZEN_PATTERN.test(normalized)) return 'Frozen';
  if (HOUSEHOLD_PATTERN.test(normalized)) return 'Household';
  if (DRINKS_PATTERN.test(normalized) && !/chocolate milk|milkshake/.test(normalized)) {
    // "Orange juice" etc. go to Drinks; "coffee cake" is bakery.
    if (!/cake|biscuit|sauce|ice cream/.test(normalized)) return 'Drinks';
  }
  if (BAKERY_PATTERN.test(normalized) && !/breadcrumb|breaded|bread sauce/.test(normalized)) return 'Bakery';
  if (DAIRY_PATTERN.test(normalized)) return 'Dairy';
  if (MEAT_FISH_PATTERN.test(normalized)) return 'Fish & meat';
  if (PRODUCE_PATTERN.test(normalized)) return 'Veg & herbs';
  if (SPICE_PATTERN.test(normalized)) return 'Spice';
  if (CUPBOARD_PATTERN.test(normalized)) return 'Cupboard';
  return 'Other';
}

/**
 * Converts a server/legacy aisle label into the Butterthumb UI section. Known UI labels are
 * preserved; legacy backend labels ("Produce", "Meat", "Dry goods") map to UI equivalents.
 */
export function normalizeAisle(
  rawAisle: string | undefined | null,
  name: string,
  customCategories?: Record<string, string>,
): Aisle {
  const value = (rawAisle ?? '').trim();
  if (value && value !== 'Other') {
    const translated = LEGACY_UI_MAP[value];
    if (translated && translated !== 'Other') return translated;
    if (isKnownAisle(value)) return value;
  }
  return classifyAisle(name, { customCategories });
}

/** Chooses the best aisle for a catalogue item, keeping the item's curated override. */
export function aisleForCatalogueItem(item: GroceryItem): Aisle {
  return item.aisle;
}

const CATEGORY_AISLE: Record<GroceryCategory, Aisle> = {
  produce: 'Veg & herbs',
  meat_poultry: 'Fish & meat',
  seafood: 'Fish & meat',
  dairy_eggs: 'Dairy',
  bakery: 'Bakery',
  grains_pasta: 'Cupboard',
  beans_legumes: 'Cupboard',
  herbs_spices: 'Spice',
  oils_sauces: 'Cupboard',
  baking: 'Cupboard',
  nuts_seeds: 'Cupboard',
  breakfast: 'Cupboard',
  snacks: 'Cupboard',
  canned: 'Cupboard',
  frozen: 'Frozen',
  plant_based: 'Cupboard',
  drinks: 'Drinks',
  international: 'Cupboard',
  cleaning: 'Household',
  kitchen_consumables: 'Household',
  toiletries_household: 'Household',
};

export function defaultAisleForCategory(category: GroceryCategory): Aisle {
  return CATEGORY_AISLE[category];
}
