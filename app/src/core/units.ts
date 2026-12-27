import type { Dish, Ingredient, Unit, UnitSystem } from './types';

/**
 * Grams per US cup for common kitchen ingredients.
 * Used for honest density-aware metric <-> cups conversion.
 */
const GRAMS_PER_CUP: Array<[string, number]> = [
  ['plain flour', 125],
  ['all-purpose flour', 125],
  ['flour', 125],
  ['caster sugar', 200],
  ['sugar', 200],
  ['brown sugar', 210],
  ['icing sugar', 120],
  ['butter', 227],
  ['olive oil', 216],
  ['oil', 216],
  ['rice', 185],
  ['basmati', 185],
  ['soy sauce', 255],
  ['tamari', 255],
  ['honey', 340],
  ['broth', 240],
  ['stock', 240],
  ['water', 240],
  ['milk', 245],
  ['cream', 240],
  ['yogurt', 245],
  ['yoghurt', 245],
  ['oats', 90],
  ['parmesan', 100],
  ['cheddar', 115],
  ['cheese', 115],
  ['chickpeas', 165],
  ['pasta', 100],
  ['spaghetti', 100],
];

const ML_PER_UNIT: Partial<Record<Unit, number>> = {
  ml: 1,
  tsp: 5,
  tbsp: 15,
  cup: 240,
};

function findDensityGramsPerCup(name: string): number | undefined {
  const lower = name.toLowerCase();
  for (const [key, gPerCup] of GRAMS_PER_CUP) {
    if (lower.includes(key)) return gPerCup;
  }
  return undefined;
}

/**
 * Formats numbers with kitchen-friendly Unicode fractions: ¼, ⅓, ½, ⅔, ¾.
 */
export function formatQuantity(value: number | null): string {
  if (value === null || Number.isNaN(value)) return '';
  if (value === 0) return '0';

  const whole = Math.floor(value + 0.001);
  const frac = value - whole;

  const glyphs: Array<[number, string]> = [
    [0.25, '¼'],
    [1 / 3, '⅓'],
    [0.5, '½'],
    [2 / 3, '⅔'],
    [0.75, '¾'],
  ];

  if (frac < 0.04) return String(whole);
  if (frac > 0.96) return String(whole + 1);

  for (const [target, glyph] of glyphs) {
    if (Math.abs(frac - target) < 0.045) {
      return whole > 0 ? `${whole}${glyph}` : glyph;
    }
  }

  return String(Number(value.toFixed(1)));
}

export function formatAmount(quantity: number | null, unit: Unit): string {
  if (unit === 'to_taste') return 'to taste';
  if (quantity === null) return unit === 'piece' ? '' : unit;

  if (unit === 'g' && quantity >= 1000) {
    return `${formatQuantity(quantity / 1000)} kg`;
  }
  if (unit === 'ml' && quantity >= 1000) {
    return `${formatQuantity(quantity / 1000)} L`;
  }

  const num = formatQuantity(quantity);
  const plural = quantity > 1.01;
  switch (unit) {
    case 'g':
      return `${num} g`;
    case 'ml':
      return `${num} ml`;
    case 'tsp':
      return `${num} tsp`;
    case 'tbsp':
      return `${num} tbsp`;
    case 'cup':
      return `${num} ${quantity <= 1.01 ? 'cup' : 'cups'}`;
    case 'clove':
      return `${num} ${quantity <= 1.01 ? 'clove' : 'cloves'}`;
    case 'pinch':
      return `${num} ${quantity <= 1.01 ? 'pinch' : 'pinches'}`;
    case 'bunch':
      return `${num} ${plural ? 'bunches' : 'bunch'}`;
    case 'can':
      return `${num} ${plural ? 'cans' : 'can'}`;
    case 'pack':
      return `${num} ${plural ? 'packs' : 'pack'}`;
    case 'packet':
      return `${num} ${plural ? 'packets' : 'packet'}`;
    case 'bottle':
      return `${num} ${plural ? 'bottles' : 'bottle'}`;
    case 'jar':
      return `${num} ${plural ? 'jars' : 'jar'}`;
    case 'bag':
      return `${num} ${plural ? 'bags' : 'bag'}`;
    case 'box':
      return `${num} ${plural ? 'boxes' : 'box'}`;
    case 'carton':
      return `${num} ${plural ? 'cartons' : 'carton'}`;
    case 'punnet':
      return `${num} ${plural ? 'punnets' : 'punnet'}`;
    case 'loaf':
      return `${num} ${plural ? 'loaves' : 'loaf'}`;
    case 'head':
      return `${num} ${plural ? 'heads' : 'head'}`;
    case 'dozen':
      return `${num} dozen`;
    case 'tin':
      return `${num} ${plural ? 'tins' : 'tin'}`;
    case 'roll':
      return `${num} ${plural ? 'rolls' : 'roll'}`;
    case 'slice':
      return `${num} ${plural ? 'slices' : 'slice'}`;
    case 'sprig':
      return `${num} ${plural ? 'sprigs' : 'sprig'}`;
    case 'piece':
    default:
      return num;
  }
}

export function roundKitchenQuantity(value: number, unit: Unit): number {
  if (unit === 'g' || unit === 'ml') {
    if (value >= 100) return Math.round(value / 5) * 5;
    return Math.max(1, Math.round(value));
  }
  if (unit === 'cup' || unit === 'tsp' || unit === 'tbsp') {
    return Math.max(0.25, Math.round(value * 4) / 4);
  }
  if (unit === 'clove' || unit === 'piece' || unit === 'pinch') {
    if (value < 1) return 0.5;
    return Math.round(value * 2) / 2;
  }
  return Number(value.toFixed(1));
}

export function scaleQuantity(quantity: number | null, factor: number, unit: Unit): number | null {
  if (quantity === null || unit === 'to_taste') return quantity;
  if (!Number.isFinite(factor) || factor <= 0) return quantity;
  return roundKitchenQuantity(quantity * factor, unit);
}

export function scaleIngredients(ingredients: readonly Ingredient[], factor: number): Ingredient[] {
  return ingredients.map((ing) => ({
    ...ing,
    quantity: scaleQuantity(ing.quantity, factor, ing.unit),
  }));
}

export function convertIngredientToSystem(
  ingredient: Ingredient,
  targetSystem: UnitSystem
): Ingredient {
  if (ingredient.quantity === null || ingredient.unit === 'to_taste') return ingredient;
  const { quantity, unit, name } = ingredient;

  if (targetSystem === 'metric') {
    if (unit === 'cup' || unit === 'tbsp' || unit === 'tsp') {
      const mlFactor = ML_PER_UNIT[unit] ?? 0;
      const mlValue = quantity * mlFactor;
      const density = findDensityGramsPerCup(name);

      // Keep small spoon measures readable unless converting cups
      if (unit === 'tsp' || (unit === 'tbsp' && quantity < 4)) {
        return ingredient;
      }

      if (density && !isLiquidIngredient(name)) {
        const grams = (mlValue / 240) * density;
        return {
          ...ingredient,
          quantity: roundKitchenQuantity(grams, 'g'),
          unit: 'g',
        };
      }

      return {
        ...ingredient,
        quantity: roundKitchenQuantity(mlValue, 'ml'),
        unit: 'ml',
      };
    }
    return ingredient;
  }

  // targetSystem === 'cups'
  if (unit === 'g') {
    const density = findDensityGramsPerCup(name);
    if (!density) return ingredient;
    const cups = quantity / density;
    if (cups < 0.2) {
      const tbsp = cups * 16;
      return {
        ...ingredient,
        quantity: roundKitchenQuantity(tbsp, 'tbsp'),
        unit: 'tbsp',
      };
    }
    return {
      ...ingredient,
      quantity: roundKitchenQuantity(cups, 'cup'),
      unit: 'cup',
    };
  }

  if (unit === 'ml') {
    const cups = quantity / 240;
    if (cups < 0.2) {
      const tbsp = quantity / 15;
      return {
        ...ingredient,
        quantity: roundKitchenQuantity(tbsp, 'tbsp'),
        unit: 'tbsp',
      };
    }
    return {
      ...ingredient,
      quantity: roundKitchenQuantity(cups, 'cup'),
      unit: 'cup',
    };
  }

  return ingredient;
}

function isLiquidIngredient(name: string): boolean {
  const lower = name.toLowerCase();
  return ['water', 'broth', 'stock', 'milk', 'cream', 'oil', 'soy sauce', 'tamari', 'honey'].some(
    (term) => lower.includes(term)
  );
}

/**
 * Returns a calm, practical warning when scaling significantly changes pan size or timing.
 */
export function getScaleWarning(factor: number, dish?: Pick<Dish, 'name' | 'effort' | 'requiredAppliances'>): string | null {
  if (!Number.isFinite(factor) || Math.abs(factor - 1) < 0.05) return null;

  const isOven = dish?.requiredAppliances?.includes('oven') ?? false;
  if (factor >= 1.75) {
    if (isOven) {
      return "You're doubling an oven dish — use two trays so it roasts instead of steams, and check it 10 minutes early.";
    }
    return "Doubling up means a wider pan. Give it an extra couple of minutes if things look crowded.";
  }

  if (factor <= 0.6) {
    return 'Halving cooks faster — keep an eye on the pan a few minutes before the timer ends.';
  }

  return null;
}
