import type { Ingredient, IngredientCategory, Unit } from './types';

const UNICODE_FRACTIONS: Record<string, number> = {
  '¼': 0.25,
  '½': 0.5,
  '¾': 0.75,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '⅛': 0.125,
};

const UNIT_ALIASES: Array<[RegExp, Unit, number]> = [
  [/^(?:tbsp|tablespoon|tablespoons|tbs)\.?\b/i, 'tbsp', 1],
  [/^(?:tsp|teaspoon|teaspoons)\.?\b/i, 'tsp', 1],
  [/^(?:cups?|c)\.?\b/i, 'cup', 1],
  [/^(?:kg|kilogram|kilograms)\.?\b/i, 'g', 1000],
  [/^(?:g|gr|gram|grams)\.?\b/i, 'g', 1],
  [/^(?:l|litre|litres|liter|liters)\.?\b/i, 'ml', 1000],
  [/^(?:ml|millilitre|millilitres|milliliter|milliliters)\.?\b/i, 'ml', 1],
  [/^(?:cloves?)\.?\b/i, 'clove', 1],
  [/^(?:pinch(?:es)?)\.?\b/i, 'pinch', 1],
  [/^(?:pieces?|pcs?|fillets?|chops?|cans?|tins?|bunches?|bunch)\.?\b/i, 'piece', 1],
];

const VAGUE_PREFIX =
  /^(?:a\s+|an\s+)?(splash|glug|drizzle|dash|squeeze|handful|knob|small handful|good pinch|generous pinch|pinch|sprinkling|few)\s+of\s+/i;

function inferCategory(name: string): IngredientCategory {
  const lower = name.toLowerCase();
  if (
    /chicken|beef|pork|sausage|salmon|fish|prawn|shrimp|egg|tofu|mince/.test(lower)
  ) {
    return 'protein';
  }
  if (/milk|butter|cream|cheese|parmesan|cheddar|mozzarella|feta|yogurt|yoghurt/.test(lower)) {
    return 'dairy';
  }
  if (/salt|pepper|cumin|paprika|turmeric|oregano|thyme|chilli|chili|curry powder|mustard/.test(lower)) {
    return 'spice';
  }
  if (
    /garlic|onion|lemon|lime|potato|aubergine|broccoli|spinach|tomato|leek|avocado|apple|ginger|parsley|basil|coriander|chive|spring onion|cauliflower|mushroom/.test(
      lower
    )
  ) {
    return 'produce';
  }
  if (/rice|pasta|penne|orzo|noodle|lentil|chickpea|bean|flour|oil|soy|tamari|miso|stock|honey|bread|tortilla|coconut milk/.test(lower)) {
    return 'pantry';
  }
  return 'other';
}

function capitalize(name: string): string {
  const cleaned = name.trim().replace(/^of\s+/i, '').replace(/[,.;:]+$/, '').trim();
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function parseLeadingNumber(text: string): { value: number; rest: string } | null {
  const trimmed = text.trimStart();

  // Mixed number: "1 1/2" or "1½"
  const mixedAscii = trimmed.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)/);
  if (mixedAscii && mixedAscii[1] && mixedAscii[2] && mixedAscii[3]) {
    const denom = Number(mixedAscii[3]);
    if (denom > 0) {
      return {
        value: Number(mixedAscii[1]) + Number(mixedAscii[2]) / denom,
        rest: trimmed.slice(mixedAscii[0].length),
      };
    }
  }

  const mixedUnicode = trimmed.match(/^(\d+)\s*([¼½¾⅓⅔⅛])/);
  if (mixedUnicode && mixedUnicode[1] && mixedUnicode[2]) {
    const frac = UNICODE_FRACTIONS[mixedUnicode[2]] ?? 0;
    return {
      value: Number(mixedUnicode[1]) + frac,
      rest: trimmed.slice(mixedUnicode[0].length),
    };
  }

  // Pure Unicode fraction: "½"
  const uniOnly = trimmed.match(/^([¼½¾⅓⅔⅛])/);
  if (uniOnly && uniOnly[1]) {
    return {
      value: UNICODE_FRACTIONS[uniOnly[1]] ?? 0.5,
      rest: trimmed.slice(uniOnly[0].length),
    };
  }

  // ASCII fraction: "1/2"
  const fracOnly = trimmed.match(/^(\d+)\s*\/\s*(\d+)/);
  if (fracOnly && fracOnly[1] && fracOnly[2]) {
    const denom = Number(fracOnly[2]);
    if (denom > 0) {
      return {
        value: Number(fracOnly[1]) / denom,
        rest: trimmed.slice(fracOnly[0].length),
      };
    }
  }

  // Decimal or integer: "400", "1.5"
  const numOnly = trimmed.match(/^(\d+(?:\.\d+)?)/);
  if (numOnly && numOnly[1]) {
    return {
      value: Number(numOnly[1]),
      rest: trimmed.slice(numOnly[0].length),
    };
  }

  return null;
}

/**
 * Parses a single human-written ingredient line into a structured Ingredient.
 * Marks vague or missing amounts honestly with `estimated: true`.
 */
export function parseIngredientLine(rawLine: string, id?: string): Ingredient | null {
  const cleaned = rawLine
    .trim()
    .replace(/^[-*•·]+\s*/, '')
    .replace(/^\d+[.)]\s+/, '')
    .trim();

  if (!cleaned) return null;

  const fallbackId = id ?? `ing-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  // "salt to taste" / "black pepper, to taste"
  if (/\bto taste\b/i.test(cleaned)) {
    const name = capitalize(cleaned.replace(/,?\s*\bto taste\b/i, ''));
    if (!name) return null;
    return {
      id: fallbackId,
      name,
      quantity: null,
      unit: 'to_taste',
      estimated: true,
      category: inferCategory(name),
    };
  }

  // Vague prefix: "a splash of olive oil", "a pinch of salt"
  const vagueMatch = cleaned.match(VAGUE_PREFIX);
  if (vagueMatch && vagueMatch[1]) {
    const noun = vagueMatch[1].toLowerCase();
    const name = capitalize(cleaned.slice(vagueMatch[0].length));
    if (!name) return null;
    return {
      id: fallbackId,
      name,
      quantity: noun.includes('pinch') ? 1 : null,
      unit: noun.includes('pinch') ? 'pinch' : 'to_taste',
      estimated: true,
      category: inferCategory(name),
    };
  }

  const parsedNum = parseLeadingNumber(cleaned);
  if (!parsedNum) {
    const name = capitalize(cleaned);
    return {
      id: fallbackId,
      name,
      quantity: null,
      unit: 'piece',
      estimated: true,
      category: inferCategory(name),
    };
  }

  const afterNum = parsedNum.rest.trimStart();
  let unit: Unit = 'piece';
  let multiplier = 1;
  let remainder = afterNum;

  for (const [pattern, matchedUnit, mult] of UNIT_ALIASES) {
    const m = afterNum.match(pattern);
    if (m) {
      unit = matchedUnit;
      multiplier = mult;
      remainder = afterNum.slice(m[0].length).trimStart();
      break;
    }
  }

  const name = capitalize(remainder || cleaned);
  if (!name) return null;

  return {
    id: fallbackId,
    name,
    quantity: Number((parsedNum.value * multiplier).toFixed(2)),
    unit,
    estimated: false,
    category: inferCategory(name),
  };
}

/**
 * Parses multi-line ingredient text into structured Ingredient[].
 */
export function parseIngredientLines(rawText: string): Ingredient[] {
  const lines = rawText.split(/\r?\n/);
  const result: Ingredient[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    const parsed = parseIngredientLine(line, `parsed-ing-${i + 1}`);
    if (parsed) result.push(parsed);
  }
  return result;
}
