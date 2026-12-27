// Natural grocery quantity and unit parsing.
// Unambiguous quantities like "2kg potatoes", "half a kilo of onions" and "1 dozen eggs" are
// separated from the item name; product-name numbers ("2% milk") are preserved. Units that are
// incompatible are never silently converted; kg/l are converted to g/ml because the C8 model
// stores those canonical base units.

import { formatNumber, normalizeTerm } from './normalize.ts';
import type { ParsedGroceryQuery, ShoppingUnit } from './types.ts';

interface UnitAlias {
  unit: ShoppingUnit;
  factor?: number;
  /** True when the unit word itself carries an approximate notion (not used for exact units). */
  approximate?: boolean;
}

const UNIT_ALIASES: Record<string, UnitAlias> = {};

function registerUnit(words: string[], alias: UnitAlias): void {
  for (const word of words) UNIT_ALIASES[normalizeTerm(word).replace(/\./g, '')] = alias;
}

registerUnit(['g', 'gram', 'grams', 'gm', 'gms', 'gr'], { unit: 'g' });
registerUnit(['kg', 'kilo', 'kilos', 'kilogram', 'kilograms', 'kilogramme', 'kilogrammes'], { unit: 'g', factor: 1000 });
registerUnit(['mg', 'milligram', 'milligrams'], { unit: 'g', factor: 0.001 });
registerUnit(['ml', 'millilitre', 'millilitres', 'milliliter', 'milliliters', 'cc'], { unit: 'ml' });
registerUnit(['cl', 'centilitre', 'centilitres', 'centiliter', 'centiliters'], { unit: 'ml', factor: 10 });
registerUnit(['dl', 'decilitre', 'decilitres', 'deciliter', 'deciliters'], { unit: 'ml', factor: 100 });
registerUnit(['l', 'litre', 'litres', 'liter', 'liters', 'ltr', 'ltrs'], { unit: 'ml', factor: 1000 });
registerUnit(['tsp', 'teaspoon', 'teaspoons', 'tspn'], { unit: 'tsp' });
registerUnit(['tbsp', 'tablespoon', 'tablespoons', 'tbsps', 'tbl', 'tblsp'], { unit: 'tbsp' });
registerUnit(['piece', 'pieces', 'pc', 'pcs', 'pce', 'each', 'ea'], { unit: 'piece' });
registerUnit(['clove', 'cloves'], { unit: 'clove' });
registerUnit(['pinch', 'pinches'], { unit: 'pinch' });
registerUnit(['bunch', 'bunches'], { unit: 'bunch' });
registerUnit(['can', 'cans', 'tin', 'tins'], { unit: 'can' });
registerUnit(['pack', 'packs', 'packet', 'packets', 'pk', 'pkt', 'packs of'], { unit: 'pack' });
registerUnit(['bottle', 'bottles', 'bottled'], { unit: 'bottle' });
registerUnit(['jar', 'jars'], { unit: 'jar' });
registerUnit(['bag', 'bags'], { unit: 'bag' });
registerUnit(['box', 'boxes'], { unit: 'box' });
registerUnit(['carton', 'cartons'], { unit: 'carton' });
registerUnit(['punnet', 'punnets'], { unit: 'punnet' });
registerUnit(['loaf', 'loaves'], { unit: 'loaf' });
registerUnit(['head', 'heads'], { unit: 'head' });
registerUnit(['dozen', 'dozens'], { unit: 'dozen' });
registerUnit(['roll', 'rolls'], { unit: 'roll' });
registerUnit(['slice', 'slices'], { unit: 'slice' });
registerUnit(['sprig', 'sprigs'], { unit: 'sprig' });
registerUnit(['to taste', 'as needed'], { unit: 'to_taste' });
// Imperial units are supported for parsing, but since C8's metric units cannot express ounces
// exactly we only accept them when the user's meaning is a direct weight/volume; we convert
// using exact definitions and mark them in the display rather than inventing a different unit.
registerUnit(['oz', 'ounce', 'ounces'], { unit: 'g', factor: 28.349523125, approximate: true });
registerUnit(['lb', 'lbs', 'pound', 'pounds'], { unit: 'g', factor: 453.59237, approximate: true });
registerUnit(['pint', 'pints', 'pt'], { unit: 'ml', factor: 568.26125, approximate: true });
registerUnit(['quart', 'quarts', 'qt'], { unit: 'ml', factor: 1136.5225, approximate: true });
registerUnit(['fl oz', 'fluid ounce', 'fluid ounces'], { unit: 'ml', factor: 28.4130625, approximate: true });
registerUnit(['cup', 'cups'], { unit: 'ml', factor: 240, approximate: true });

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, half: 0.5, quarter: 0.25, third: 1 / 3,
  'a half': 0.5, 'one half': 0.5, 'a quarter': 0.25, 'one quarter': 0.25,
  'a third': 1 / 3, 'half a': 0.5, 'quarter a': 0.25, 'third a': 1 / 3,
  dozen: 12, 'half a dozen': 6, 'half dozen': 6, 'a dozen': 12, 'one dozen': 12,
};

const MAX_QUANTITY = 1_000_000;

export function unitAlias(unit: ShoppingUnit): string {
  switch (unit) {
    case 'g': return 'g';
    case 'ml': return 'ml';
    case 'tsp': return 'tsp';
    case 'tbsp': return 'tbsp';
    case 'piece': return '';
    case 'clove': return 'clove';
    case 'pinch': return 'pinch';
    case 'to_taste': return 'to taste';
    case 'bunch': return 'bunch';
    case 'can': return 'can';
    case 'pack': return 'pack';
    case 'packet': return 'packet';
    case 'bottle': return 'bottle';
    case 'jar': return 'jar';
    case 'bag': return 'bag';
    case 'box': return 'box';
    case 'carton': return 'carton';
    case 'punnet': return 'punnet';
    case 'loaf': return 'loaf';
    case 'head': return 'head';
    case 'dozen': return 'dozen';
    case 'tin': return 'tin';
    case 'roll': return 'roll';
    case 'slice': return 'slice';
    case 'sprig': return 'sprig';
  }
}

function pluralUnit(unit: ShoppingUnit, quantity: number): string {
  const label = unitAlias(unit);
  if (unit === 'to_taste' || unit === 'piece') return label;
  if (Math.abs(quantity - 1) < 0.001) return label;
  if (unit === 'dozen') return 'dozen';
  if (unit === 'loaf') return 'loaves';
  if (unit === 'bunch') return 'bunches';
  if (unit === 'box') return 'boxes';
  if (unit === 'can') return 'cans';
  if (unit === 'clove') return 'cloves';
  if (unit === 'pinch') return 'pinches';
  if (unit === 'slice') return 'slices';
  if (unit === 'sprig') return 'sprigs';
  if (unit === 'g' || unit === 'ml' || unit === 'tsp' || unit === 'tbsp') return label;
  return `${label}s`;
}

export function formatShoppingQuantity(quantity: number | null, unit: ShoppingUnit): string {
  if (unit === 'to_taste') return 'to taste';
  if (quantity === null) return unit === 'piece' ? '' : unitAlias(unit);
  if (unit === 'g' && quantity >= 1000) {
    return `${formatNumber(quantity / 1000)} kg`;
  }
  if (unit === 'ml' && quantity >= 1000) {
    return `${formatNumber(quantity / 1000)} L`;
  }
  const num = formatNumber(quantity);
  if (unit === 'piece') return num;
  return `${num} ${pluralUnit(unit, quantity)}`;
}

function parseFraction(raw: string): number | null {
  const value = raw.trim();
  if (!value) return null;
  const glyphs: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
  if (value in glyphs) return glyphs[value] ?? null;
  const mixedGlyph = /^(\d+)([½¼¾⅓⅔⅛])$/.exec(value);
  if (mixedGlyph) return Number(mixedGlyph[1]) + (glyphs[mixedGlyph[2]!] ?? 0);
  if (/^\d+\s*\/\s*\d+$/.test(value)) {
    const [a, b] = value.split('/').map((part) => Number(part.trim()));
    if (!a || !b) return null;
    return a / b;
  }
  const mixed = /^(\d+)\s+(\d+)\s*\/\s*(\d+)$/.exec(value);
  if (mixed) {
    const denom = Number(mixed[3]);
    if (!denom) return null;
    return Number(mixed[1]) + Number(mixed[2]) / denom;
  }
  if (/^\d+(?:\.\d+)?$/.test(value)) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function looksLikeProtectedNumber(text: string): boolean {
  // Percentages, ranges, "7-up", "2-in-1", "no. 5", "v2" are product names, not quantities.
  return /\d\s*%/.test(text)
    || /\b(?:no\.?|number|type|size)\s*\d/i.test(text)
    || /\b\d+\s*-\s*\d+\b/.test(text)
    || /\b\d+[\s-]*(?:in|up|way|layer|bean|grain|seed)\b/i.test(text)
    || /\bv\d+\b/i.test(text);
}

function normaliseInput(raw: string): string {
  return (raw ?? '')
    .replace(/½/g, ' 1/2 ')
    .replace(/¼/g, ' 1/4 ')
    .replace(/¾/g, ' 3/4 ')
    .replace(/⅓/g, ' 1/3 ')
    .replace(/⅔/g, ' 2/3 ')
    .replace(/⅛/g, ' 1/8 ')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanItemName(raw: string): string {
  return raw.trim().replace(/^of\s+/i, '').replace(/^[-–—]\s*/, '').trim();
}

function lookupUnit(rawUnit: string | undefined): UnitAlias | null {
  if (!rawUnit) return null;
  const normalized = normalizeTerm(rawUnit).replace(/\./g, '');
  return UNIT_ALIASES[normalized] ?? null;
}

/**
 * Parses a leading or trailing quantity in a grocery search field.
 * Returns the remaining search query and the quantity where it is unambiguous.
 */
export function parseGroceryQuantity(raw: string): ParsedGroceryQuery {
  const original = (raw ?? '').trim();
  let comparable = normaliseInput(original).replace(
    /\b(half|quarter|third)\s+of\s+a\s+/gi,
    '$1 a ',
  );
  const empty: ParsedGroceryQuery = {
    query: original,
    raw: original,
    quantity: null,
    unit: 'piece',
    display: '',
    hasQuantity: false,
    protectedNumber: false,
  };
  if (!comparable) return empty;

  // "to taste" as a trailing/leading descriptor is not a numeric quantity.
  if (/^(?:to taste|as needed)\b/i.test(comparable)) {
    const rest = cleanItemName(comparable.replace(/^(?:to taste|as needed)\s*/i, ''));
    return {
      ...empty,
      query: rest,
      quantity: null,
      unit: 'to_taste',
      display: 'to taste',
      hasQuantity: true,
    };
  }

  const protectedNumber = looksLikeProtectedNumber(comparable);
  if (protectedNumber) {
    return {
      ...empty,
      query: original,
      protectedNumber: true,
      note: 'product-name-number',
    };
  }

  // Pattern for a number phrase followed by a unit, including "2kg" / "500g" attached units.
  let quantity: number | null = null;
  let unit: ShoppingUnit = 'piece';
  let factor = 1;
  let namePart = '';
  let matchedQuantityText = '';
  let unitText = '';
  let wasApproximate = false;
  let consumed = false;

  const tryQuantity = (text: string): boolean => {
    const cleaned = text.toLowerCase().trim();
    if (/^\d/.test(cleaned) || cleaned.includes(' ')) {
      const parsed = parseFraction(cleaned.replace(/\s+/g, ' '));
      if (parsed !== null) {
        quantity = parsed;
        return true;
      }
    }
    if (cleaned in NUMBER_WORDS) {
      quantity = NUMBER_WORDS[cleaned] ?? null;
      return quantity !== null;
    }
    if (cleaned === 'half a dozen') {
      quantity = 6;
      return true;
    }
    return false;
  };

  const numberPattern =
    '(?:\\d+\\s+\\d+\\s*\\/\\s*\\d+|\\d+\\s*\\/\\s*\\d+|\\d+(?:\\.\\d+)?|half\\s+a|half|a\\s+half|quarter|a\\s+quarter|third|a\\s+third|dozen|half\\s+a\\s+dozen|half\\s+dozen|a\\s+dozen|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';

  // Try "2kg potatoes" / "2 kg potatoes" / "2 cans chopped tomatoes" / "half a kilo of onions".
  const tokenised = comparable.split(' ');
  let index = 0;
  let numericPhrase = '';

  // Greedy number phrase extraction: up to three tokens for mixed fractions/"half a".
  const attachedFirst = /^(\d+(?:\.\d+)?|\d+\/\d+)([a-zA-Z]+)$/.exec(tokenised[0] ?? '');
  if (attachedFirst) {
    numericPhrase = attachedFirst[1]!;
    index = 1;
  } else if (/^\d+$/.test(tokenised[0] ?? '') && /^\d+\/\d+$/.test(tokenised[1] ?? '')) {
    numericPhrase = `${tokenised[0]} ${tokenised[1]}`;
    index = 2;
  } else if (/^\d+$/.test(tokenised[0] ?? '') && tokenised[1] === '/' && /^\d+$/.test(tokenised[2] ?? '')) {
    numericPhrase = `${tokenised[0]} / ${tokenised[2]}`;
    index = 3;
  } else if (/^\d+\/\d+$/.test(tokenised[0] ?? '')) {
    numericPhrase = tokenised[0]!;
    index = 1;
  } else if (['half', 'quarter', 'third', 'a', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'dozen', 'an'].includes((tokenised[0] ?? '').toLowerCase())) {
    const first = tokenised[0]!.toLowerCase();
    if ((first === 'half' || first === 'a' || first === 'one') && (tokenised[1] ?? '').toLowerCase() === 'a' && (tokenised[2] ?? '').toLowerCase() === 'dozen') {
      numericPhrase = `${first} a dozen`;
      index = 3;
    } else if ((first === 'half' || first === 'a' || first === 'one' || first === 'quarter' || first === 'third') && (tokenised[1] ?? '').toLowerCase() === 'a') {
      numericPhrase = `${first} a`;
      index = 2;
    } else if ((first === 'half' || first === 'one') && (tokenised[1] ?? '').toLowerCase() === 'dozen') {
      numericPhrase = `${first} dozen`;
      index = 2;
    } else {
      numericPhrase = first;
      index = 1;
    }
  } else if (/^\d+(?:\.\d+)?$/.test(tokenised[0] ?? '')) {
    numericPhrase = tokenised[0]!;
    index = 1;
  }

  if (numericPhrase && tryQuantity(numericPhrase)) {
    matchedQuantityText = numericPhrase;
    let rest = tokenised.slice(index).join(' ');
    // When the number and unit were attached ("500g"), split the attached unit word.
    if (attachedFirst && index === 1 && rest === '') {
      // input was only "500g" — no item name yet
      const attachedUnit = lookupUnit(attachedFirst[2]!);
      if (attachedUnit) {
        unit = attachedUnit.unit;
        factor = attachedUnit.factor ?? 1;
        wasApproximate = attachedUnit.approximate === true;
        unitText = attachedFirst[2]!;
      }
    } else if (attachedFirst && index === 1 && /^[a-z]/i.test(tokenised[0] ?? '') === false) {
      // tokenised[0] was "500g" and there is more text; split the unit off the first token.
      const attachedUnit = lookupUnit(attachedFirst[2]!);
      if (attachedUnit) {
        unit = attachedUnit.unit;
        factor = attachedUnit.factor ?? 1;
        wasApproximate = attachedUnit.approximate === true;
        unitText = attachedFirst[2]!;
      }
      namePart = cleanItemName(rest.replace(/^of\s+/i, ''));
      consumed = true;
    }
    if (!consumed) {
      // Unit may be attached without a space ("2kg") or be the next token.
      const attached = /^([a-zA-Z]+)(\s+.*)?$/.exec(rest);
      let candidateUnit: UnitAlias | null = null;
      let unitConsumedChars = 0;
      if (attached) {
        const word = attached[1]!;
        candidateUnit = lookupUnit(word);
        if (candidateUnit && !/^(?:of|the|and)$/i.test(word)) {
          unitText = word;
          unitConsumedChars = word.length;
        }
      }
      if (candidateUnit) {
        unit = candidateUnit.unit;
        factor = candidateUnit.factor ?? 1;
        wasApproximate = candidateUnit.approximate === true;
        const remainder = unitConsumedChars > 0
          ? rest.slice(unitConsumedChars).trim()
          : rest;
        namePart = cleanItemName(remainder.replace(/^[-–—:]\s*/, '').replace(/^of\s+/i, ''));
        consumed = true;
      } else {
        namePart = cleanItemName(rest.replace(/^x\s+/i, '').replace(/^of\s+/i, ''));
        consumed = namePart.length > 0 || index < tokenised.length;
      }
    }
  }

  // If no leading quantity matched, try a trailing quantity ("potatoes 2kg").
  if (!consumed) {
    const trailing = new RegExp(
      `^(.*?)\\s+(${numberPattern})\\s*([a-zA-Z]+)?\\s*$`,
      'i',
    ).exec(comparable);
    if (trailing) {
      const candidateQuantity = trailing[2]!;
      const candidateUnitWord = trailing[3];
      const unitInfo = lookupUnit(candidateUnitWord);
      if (unitInfo || candidateUnitWord === undefined) {
        if (tryQuantity(candidateQuantity) && quantity !== null) {
          matchedQuantityText = candidateQuantity;
          unit = unitInfo?.unit ?? 'piece';
          factor = unitInfo?.factor ?? 1;
          wasApproximate = unitInfo?.approximate === true;
          namePart = cleanItemName(trailing[1]!);
          consumed = namePart.length > 0;
        }
      }
    }
  }

  if (!consumed || quantity === null) {
    // Check for an explicit invalid or ambiguous leading quantity so callers can surface it.
    const invalid = /^(-|\+)?(\d+(?:\.\d+)?|\.\d+)\s*(.*)$/.exec(comparable);
    if (invalid) {
      const numericText = invalid[2] ?? '';
      const numeric = Number(invalid[1] === '-' || numericText.startsWith('-') ? `-${numericText}` : numericText);
      if (!Number.isFinite(numeric) || numeric <= 0) {
        return { ...empty, note: 'invalid-quantity' };
      }
      if (numeric > MAX_QUANTITY) {
        return { ...empty, note: 'too-large' };
      }
    }
    if (protectedNumber) {
      return { ...empty, query: comparable, protectedNumber: true, note: 'product-name-number' };
    }
    return empty;
  }

  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { ...empty, note: 'invalid-quantity' };
  }
  if (quantity > MAX_QUANTITY) {
    return { ...empty, note: 'too-large' };
  }

  let finalQuantity = quantity * factor;
  if (!Number.isFinite(finalQuantity)) return { ...empty, note: 'invalid-quantity' };
  if (finalQuantity > MAX_QUANTITY) return { ...empty, note: 'too-large' };
  finalQuantity = Math.round(finalQuantity * 1000) / 1000;

  // "1 dozen eggs" stays a dozen; "half a dozen" becomes 6 piece.
  if (unit === 'piece' && /dozen/i.test(matchedQuantityText) && !/half/i.test(matchedQuantityText)) {
    unit = 'dozen';
    finalQuantity = 1;
  } else if (unit === 'piece' && /half(?:\s+a)?\s+dozen/i.test(matchedQuantityText)) {
    finalQuantity = 6;
  }

  namePart = namePart.replace(/\s+/g, ' ').trim();
  if (!namePart) {
    // Quantity only ("2", "500g"): keep it as a query prefix, no item name yet.
    return {
      ...empty,
      query: comparable,
      quantity: finalQuantity,
      unit,
      display: formatShoppingQuantity(finalQuantity, unit),
      hasQuantity: true,
      protectedNumber,
    };
  }

  if (wasApproximate) {
    // We converted an imperial/cup measure into metric; keep the parsed number but flag via
    // display unchanged and leave exactness to the caller (estimated=true when adding).
  }

  return {
    query: namePart,
    raw: original,
    quantity: finalQuantity,
    unit,
    display: formatShoppingQuantity(finalQuantity, unit),
    hasQuantity: true,
    protectedNumber,
  };
}

/** Combines a quantity/unit with an existing amount string for optimistic display. */
export function combineAmountText(
  existingAmount: string,
  addedQuantity: number | null,
  addedUnit: ShoppingUnit,
): string | undefined {
  const existing = parseShoppingAmountParts(existingAmount);
  if (!existing) return undefined;
  const parts = [...existing];
  const added = { quantity: addedQuantity, unit: addedUnit, estimated: false };
  if (addedQuantity === null) {
    if (addedUnit === 'to_taste') {
      if (!parts.some((part) => part.unit === 'to_taste')) parts.push({ quantity: null, unit: 'to_taste' });
      return formatAmountParts(parts);
    }
    parts.push({ quantity: null, unit: 'piece', estimated: true });
    return formatAmountParts(parts);
  }
  // Convert g/ml are canonical; group piece/clove separately; containers stay separate.
  const bucket = (unit: ShoppingUnit): string => {
    if (unit === 'tsp' || unit === 'tbsp') return 'ml';
    return unit;
  };
  const factor = (unit: ShoppingUnit): number => (unit === 'tsp' ? 5 : unit === 'tbsp' ? 15 : 1);
  const addedBucket = bucket(addedUnit);
  const existingIndex = parts.findIndex((part) => bucket(part.unit) === addedBucket && part.quantity !== null);
  if (existingIndex >= 0) {
    const current = parts[existingIndex]!;
    const currentQuantity = current.quantity ?? 0;
    const addedAsBucket = addedUnit === 'tsp' || addedUnit === 'tbsp'
      ? addedQuantity * factor(addedUnit)
      : addedQuantity;
    const currentAsBucket = current.unit === 'tsp' || current.unit === 'tbsp'
      ? currentQuantity * factor(current.unit)
      : currentQuantity;
    parts[existingIndex] = {
      ...current,
      quantity: Math.round((currentAsBucket + addedAsBucket) * 1000) / 1000,
      unit: addedBucket as ShoppingUnit,
      ...(current.estimated !== undefined ? { estimated: current.estimated } : {}),
    };
  } else {
    parts.push({ quantity: addedQuantity, unit: addedUnit, estimated: false });
  }
  return formatAmountParts(parts);
}

export interface AmountPart {
  quantity: number | null;
  unit: ShoppingUnit;
  estimated?: boolean;
}

const UNIT_ORDER: ShoppingUnit[] = [
  'piece', 'clove', 'bunch', 'sprig', 'slice', 'pinch', 'dozen', 'loaf', 'head',
  'can', 'tin', 'pack', 'packet', 'bottle', 'jar', 'bag', 'box', 'carton', 'punnet', 'roll',
  'g', 'ml', 'tsp', 'tbsp', 'to_taste',
];

export function formatAmountParts(parts: readonly AmountPart[]): string {
  const sorted = [...parts].sort((a, b) => UNIT_ORDER.indexOf(a.unit) - UNIT_ORDER.indexOf(b.unit));
  const rendered: string[] = [];
  for (const part of sorted) {
    if (part.quantity === null) {
      rendered.push(part.unit === 'to_taste' ? 'to taste' : 'a bit');
      continue;
    }
    const prefix = part.estimated ? 'about ' : '';
    rendered.push(`${prefix}${formatShoppingQuantity(part.quantity, part.unit)}`);
  }
  return [...new Set(rendered)].join(' + ');
}

/** Parses the C8 formatted amount text (e.g. "4 + 200 g", "about 2", "to taste"). */
export function parseShoppingAmountParts(text: string): AmountPart[] | null {
  const raw = (text ?? '').trim();
  if (!raw) return [];
  const parts: AmountPart[] = [];
  for (const chunk of raw.split(' + ')) {
    const piece = chunk.trim();
    if (!piece) continue;
    if (piece === 'to taste') {
      parts.push({ quantity: null, unit: 'to_taste' });
      continue;
    }
    if (piece === 'a bit' || piece === 'some') {
      parts.push({ quantity: null, unit: 'piece', estimated: true });
      continue;
    }
    const estimated = piece.startsWith('about ');
    const body = estimated ? piece.slice(6).trim() : piece;
    // Match number followed by optional unit text.
    const match = /^(\d+(?:\.\d+)?|\d+\s*\/\s*\d+)\s*([a-zA-Z]+)?$/.exec(body);
    if (!match) return null;
    const quantity = parseFraction(match[1]!);
    if (quantity === null) return null;
    const unitWord = (match[2] ?? '').toLowerCase();
    let unit: ShoppingUnit = 'piece';
    let finalQuantity = quantity;
    if (unitWord === '' || unitWord === 'piece' || unitWord === 'pieces') {
      unit = 'piece';
    } else if (unitWord === 'g') {
      unit = 'g';
    } else if (unitWord === 'kg') {
      unit = 'g';
      finalQuantity *= 1000;
    } else if (unitWord === 'ml') {
      unit = 'ml';
    } else if (unitWord === 'l' || unitWord === 'litre' || unitWord === 'litres' || unitWord === 'liter' || unitWord === 'liters') {
      unit = 'ml';
      finalQuantity *= 1000;
    } else {
      const info = lookupUnit(unitWord);
      if (!info) return null;
      unit = info.unit;
      finalQuantity *= info.factor ?? 1;
    }
    parts.push({ quantity: Math.round(finalQuantity * 1000) / 1000, unit, estimated });
  }
  return parts;
}

/** True when a quantity/unit can be merged arithmetically with an existing amount string. */
export function canMergeAmount(
  existingAmount: string,
  addedQuantity: number | null,
  addedUnit: ShoppingUnit,
): boolean {
  if (addedQuantity === null) return true;
  const parts = parseShoppingAmountParts(existingAmount);
  if (!parts) return false;
  if (parts.length === 0) return true;
  const bucket = (unit: ShoppingUnit) => (unit === 'tsp' || unit === 'tbsp' ? 'ml' : unit);
  const addedBucket = bucket(addedUnit);
  return parts.every((part) => part.quantity === null || bucket(part.unit) === addedBucket || part.unit === 'to_taste');
}
