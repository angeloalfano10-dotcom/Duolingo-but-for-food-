import type {
  DishBundle,
  Id,
  Ingredient,
  PersonSummary,
  TonightMode,
  TonightPick,
  Unit,
  Version,
} from './types';

/**
 * Preview state data matching TASKS.md section 2 shapes and design/screens mockups.
 * Once app/src/data/ and packages/shared/ are wired, swap these reads for Api calls.
 */
const HOUSEHOLD_ID = 'hh-home';

export const PREVIEW_PEOPLE: PersonSummary[] = [
  { id: 'p-1', name: 'Angelo', allergies: [], dislikes: [], loves: ['garlic', 'prawns'] },
  { id: 'p-2', name: 'Ben', allergies: [], dislikes: ['coriander'], loves: ['roast chicken'] },
];

export const INITIAL_DISH_BUNDLES: DishBundle[] = [
  {
    dish: {
      id: 'dish-prawn-spaghetti',
      householdId: HOUSEHOLD_ID,
      name: 'Prawn spaghetti',
      photoUrl: undefined,
      sourceUrl: 'https://example.com/prawn-spaghetti',
      currentVersionId: 'ver-ps-2',
      timesMade: 4,
      lastMadeAt: '2026-12-18T19:15:00Z',
    },
    visual: {
      presetId: 'prawn-spaghetti',
      dominantHex: '#3B2018',
      photoFocalPoint: { x: 0.5, y: 0.45 },
    },
    versions: [
      {
        id: 'ver-ps-1',
        dishId: 'dish-prawn-spaghetti',
        number: 1,
        servings: 2,
        minutes: 25,
        reason: 'First time you saved it.',
        createdAt: '2026-10-04T18:30:00Z',
        ingredients: [
          { id: 'ps-spaghetti', name: 'spaghetti', quantity: 220, unit: 'g', estimated: false },
          { id: 'ps-prawns', name: 'raw prawns', quantity: 250, unit: 'g', estimated: false },
          { id: 'ps-garlic', name: 'garlic cloves', quantity: 2, unit: 'clove', estimated: false },
          { id: 'ps-tomato', name: 'cherry tomatoes', quantity: 200, unit: 'g', estimated: false },
          { id: 'ps-parsley', name: 'flat-leaf parsley', quantity: 1, unit: 'piece', estimated: true },
        ],
        steps: [
          { id: 'ps-s1', text: 'Boil salted water for the spaghetti.', timerSeconds: 480 },
          { id: 'ps-s2', text: 'Fry the garlic and tomatoes gently until they burst.', timerSeconds: 240 },
          { id: 'ps-s3', text: 'Toss in the prawns until pink and curled.', timerSeconds: 180 },
        ],
      },
      {
        id: 'ver-ps-2',
        dishId: 'dish-prawn-spaghetti',
        number: 2,
        servings: 2,
        minutes: 22,
        reason: 'More garlic and three minutes quicker.',
        createdAt: '2026-12-18T20:05:00Z',
        ingredients: [
          { id: 'ps-spaghetti', name: 'spaghetti', quantity: 220, unit: 'g', estimated: false },
          { id: 'ps-prawns', name: 'raw prawns', quantity: 250, unit: 'g', estimated: false },
          { id: 'ps-garlic', name: 'garlic cloves', quantity: 4, unit: 'clove', estimated: false },
          { id: 'ps-tomato', name: 'cherry tomatoes', quantity: 200, unit: 'g', estimated: false },
          { id: 'ps-parsley', name: 'flat-leaf parsley', quantity: 1, unit: 'piece', estimated: true },
        ],
        steps: [
          { id: 'ps-s1', text: 'Boil salted water for the spaghetti.', timerSeconds: 420 },
          { id: 'ps-s2', text: 'Warm the garlic gently until fragrant, then add the tomatoes.', timerSeconds: 210 },
          { id: 'ps-s3', text: 'Add the prawns and toss with parsley right at the end.', timerSeconds: 180 },
        ],
      },
    ],
  },
  {
    dish: {
      id: 'dish-roast-chicken',
      householdId: HOUSEHOLD_ID,
      name: 'Roast chicken',
      photoUrl: undefined,
      currentVersionId: 'ver-rc-3',
      timesMade: 7,
      lastMadeAt: '2026-12-14T18:50:00Z',
    },
    visual: {
      presetId: 'roast-chicken',
      dominantHex: '#5E3A1E',
      photoFocalPoint: { x: 0.5, y: 0.42 },
    },
    versions: [
      {
        id: 'ver-rc-1',
        dishId: 'dish-roast-chicken',
        number: 1,
        servings: 4,
        minutes: 65,
        reason: 'Original recipe.',
        createdAt: '2026-08-12T17:40:00Z',
        ingredients: [
          { id: 'rc-chicken', name: 'chicken', quantity: 1600, unit: 'g', estimated: false },
          { id: 'rc-salt', name: 'salt', quantity: 2, unit: 'tsp', estimated: false },
          { id: 'rc-garlic', name: 'garlic cloves', quantity: 2, unit: 'clove', estimated: false },
          { id: 'rc-butter', name: 'butter', quantity: 40, unit: 'g', estimated: false },
        ],
        steps: [
          { id: 'rc-s1', text: 'Rub the chicken with butter and salt.', timerSeconds: 300 },
          {
            id: 'rc-s2',
            text: 'Roast until the skin is deep brown.',
            why: 'Good time to do the potatoes.',
            timerSeconds: 3900,
          },
        ],
      },
      {
        id: 'ver-rc-2',
        dishId: 'dish-roast-chicken',
        number: 2,
        servings: 4,
        minutes: 65,
        reason: 'Extra garlic in the tray.',
        createdAt: '2026-10-20T19:20:00Z',
        ingredients: [
          { id: 'rc-chicken', name: 'chicken', quantity: 1600, unit: 'g', estimated: false },
          { id: 'rc-salt', name: 'salt', quantity: 2, unit: 'tsp', estimated: false },
          { id: 'rc-garlic', name: 'garlic cloves', quantity: 5, unit: 'clove', estimated: false },
          { id: 'rc-butter', name: 'butter', quantity: 40, unit: 'g', estimated: false },
        ],
        steps: [
          { id: 'rc-s1', text: 'Rub the chicken with butter and salt, tuck garlic under.', timerSeconds: 300 },
          {
            id: 'rc-s2',
            text: 'Roast until the skin is deep brown.',
            why: 'Good time to do the potatoes.',
            timerSeconds: 3900,
          },
        ],
      },
      {
        id: 'ver-rc-3',
        dishId: 'dish-roast-chicken',
        number: 3,
        servings: 4,
        minutes: 75,
        reason: 'Less salt this time, and ten minutes longer.',
        createdAt: '2026-12-14T20:10:00Z',
        ingredients: [
          { id: 'rc-chicken', name: 'chicken', quantity: 1600, unit: 'g', estimated: false },
          { id: 'rc-salt', name: 'salt', quantity: 1.5, unit: 'tsp', estimated: false },
          { id: 'rc-garlic', name: 'garlic cloves', quantity: 5, unit: 'clove', estimated: false },
          { id: 'rc-butter', name: 'butter', quantity: 40, unit: 'g', estimated: false },
        ],
        steps: [
          { id: 'rc-s1', text: 'Rub the chicken with butter and 1½ tsp salt.', timerSeconds: 300 },
          {
            id: 'rc-s2',
            text: 'Leave it in until the skin is deep brown.',
            why: 'Good time to do the potatoes.',
            timerSeconds: 4500,
          },
        ],
      },
    ],
  },
  {
    dish: {
      id: 'dish-chickpea-curry',
      householdId: HOUSEHOLD_ID,
      name: 'Chickpea curry',
      photoUrl: undefined,
      currentVersionId: 'ver-cc-1',
      timesMade: 3,
      lastMadeAt: '2026-12-09T19:00:00Z',
    },
    visual: {
      presetId: 'chickpea-curry',
      dominantHex: '#6E4B16',
      photoFocalPoint: { x: 0.5, y: 0.5 },
    },
    versions: [
      {
        id: 'ver-cc-1',
        dishId: 'dish-chickpea-curry',
        number: 1,
        servings: 3,
        minutes: 30,
        reason: 'Warm, quick, cupboard-friendly.',
        createdAt: '2026-12-09T19:45:00Z',
        ingredients: [
          { id: 'cc-chickpeas', name: 'chickpeas', quantity: 400, unit: 'g', estimated: false },
          { id: 'cc-tomato', name: 'tinned tomatoes', quantity: 400, unit: 'g', estimated: false },
          { id: 'cc-garlic', name: 'garlic cloves', quantity: 3, unit: 'clove', estimated: false },
          { id: 'cc-oil', name: 'olive oil', quantity: 2, unit: 'tbsp', estimated: false },
        ],
        steps: [
          { id: 'cc-s1', text: 'Soften the garlic in warm oil.', timerSeconds: 180 },
          { id: 'cc-s2', text: 'Simmer the chickpeas and tomatoes until thick.', timerSeconds: 1200 },
        ],
      },
    ],
  },
  {
    dish: {
      id: 'dish-butter-pasta',
      householdId: HOUSEHOLD_ID,
      name: 'Butter pasta',
      photoUrl: undefined,
      currentVersionId: 'ver-bp-1',
      timesMade: 9,
      lastMadeAt: '2026-12-21T20:10:00Z',
    },
    visual: {
      presetId: 'chickpea-curry',
      dominantHex: '#FFD257',
      photoFocalPoint: { x: 0.5, y: 0.5 },
    },
    versions: [
      {
        id: 'ver-bp-1',
        dishId: 'dish-butter-pasta',
        number: 1,
        servings: 2,
        minutes: 12,
        reason: 'Easy fallback for tired nights.',
        createdAt: '2026-11-03T20:00:00Z',
        ingredients: [
          { id: 'bp-pasta', name: 'pasta', quantity: 200, unit: 'g', estimated: false },
          { id: 'bp-butter', name: 'butter', quantity: 35, unit: 'g', estimated: false },
          { id: 'bp-salt', name: 'salt', quantity: 1, unit: 'pinch', estimated: true },
        ],
        steps: [
          { id: 'bp-s1', text: 'Boil the pasta in salted water.', timerSeconds: 600 },
          { id: 'bp-s2', text: 'Toss straight through cold butter and a splash of pasta water.', timerSeconds: 60 },
        ],
      },
    ],
  },
];

export const TONIGHT_PICKS: Record<TonightMode, TonightPick[]> = {
  normal: [
    {
      dishId: 'dish-prawn-spaghetti',
      reason: '22 minutes. Just grab some parsley.',
      missing: ['parsley'],
      minutes: 22,
    },
    {
      dishId: 'dish-roast-chicken',
      reason: "75 minutes. You've made it 7 times.",
      missing: [],
      minutes: 75,
    },
    {
      dishId: 'dish-chickpea-curry',
      reason: "30 minutes. Everything's in the cupboard.",
      missing: [],
      minutes: 30,
    },
  ],
  quick: [
    {
      dishId: 'dish-prawn-spaghetti',
      reason: '22 minutes. Just grab some parsley.',
      missing: ['parsley'],
      minutes: 22,
    },
    {
      dishId: 'dish-butter-pasta',
      reason: '12 minutes. Just butter and pasta.',
      missing: [],
      minutes: 12,
    },
  ],
  cant_be_bothered: [
    {
      dishId: 'dish-butter-pasta',
      reason: "12 minutes. Minimal washing up.",
      missing: [],
      minutes: 12,
    },
    {
      dishId: 'dish-prawn-spaghetti',
      reason: '22 minutes. One pan and a pot.',
      missing: ['parsley'],
      minutes: 22,
    },
  ],
};

/**
 * In-memory preview store for version history restores during a session.
 * Never overwrites old versions — restoring always appends a new version.
 */
const runtimeVersions = new Map<Id, Version[]>();
const runtimeCurrentVersionId = new Map<Id, Id>();

export function getDishBundle(id: Id | undefined): DishBundle | undefined {
  const base = INITIAL_DISH_BUNDLES.find((entry) => entry.dish.id === id);
  if (!base) return undefined;

  const versions = runtimeVersions.get(base.dish.id) ?? base.versions;
  const currentVersionId = runtimeCurrentVersionId.get(base.dish.id) ?? base.dish.currentVersionId;

  return {
    dish: { ...base.dish, currentVersionId },
    versions,
    visual: base.visual,
  };
}

export function getDefaultDishBundle(): DishBundle {
  const fallback = INITIAL_DISH_BUNDLES[0];
  if (!fallback) {
    throw new Error('Preview dish list is empty.');
  }
  return getDishBundle(fallback.dish.id) ?? fallback;
}

export function getCurrentAndPreviousVersion(bundle: DishBundle): {
  current: Version;
  previous?: Version;
} {
  const sorted = [...bundle.versions].sort((a, b) => b.number - a.number);
  const current =
    sorted.find((v) => v.id === bundle.dish.currentVersionId) ?? sorted[0];

  if (!current) {
    throw new Error(`Dish ${bundle.dish.id} has no versions.`);
  }

  const currentIdx = sorted.findIndex((v) => v.id === current.id);
  const previous = currentIdx >= 0 ? sorted[currentIdx + 1] : undefined;

  return { current, previous };
}

/**
 * Restores a previous version as a brand-new version.
 * Old versions are never modified or deleted.
 */
export function restoreVersionAsNew(dishId: Id, sourceVersionId: Id): Version | undefined {
  const bundle = getDishBundle(dishId);
  if (!bundle) return undefined;

  const source = bundle.versions.find((v) => v.id === sourceVersionId);
  if (!source) return undefined;

  const maxNumber = bundle.versions.reduce((max, v) => Math.max(max, v.number), 0);
  const nextNumber = maxNumber + 1;

  const restored: Version = {
    id: `ver-${dishId}-${nextNumber}-${Date.now()}`,
    dishId,
    number: nextNumber,
    servings: source.servings,
    minutes: source.minutes,
    ingredients: source.ingredients.map((ing) => ({ ...ing })),
    steps: source.steps.map((step) => ({ ...step })),
    reason: `Brought back from version ${source.number}.`,
    createdAt: new Date().toISOString(),
  };

  const nextVersions = [...bundle.versions, restored];
  runtimeVersions.set(dishId, nextVersions);
  runtimeCurrentVersionId.set(dishId, restored.id);

  return restored;
}

function formatNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  const whole = Math.floor(value);
  const frac = value - whole;

  const glyphs: Array<[number, string]> = [
    [0.25, '¼'],
    [0.5, '½'],
    [0.75, '¾'],
  ];

  for (const [target, glyph] of glyphs) {
    if (Math.abs(frac - target) < 0.02) {
      return whole > 0 ? `${whole}${glyph}` : glyph;
    }
  }

  return String(Number(value.toFixed(1)));
}

export function formatIngredientAmount(quantity: number | null, unit: Unit): string {
  if (unit === 'to_taste') return 'to taste';
  if (quantity === null) return unit === 'piece' ? '' : unit;

  if (unit === 'g' && quantity >= 1000) {
    return `${formatNumber(quantity / 1000)} kg`;
  }

  const num = formatNumber(quantity);
  switch (unit) {
    case 'g':
      return `${num} g`;
    case 'ml':
      return `${num} ml`;
    case 'tsp':
      return `${num} tsp`;
    case 'tbsp':
      return `${num} tbsp`;
    case 'clove':
      return num;
    case 'pinch':
      return `${num} pinch`;
    case 'piece':
    default:
      return num;
  }
}

export function formatIngredientDiff(
  current: Ingredient,
  previous?: Version
): { amount: string; previousAmount?: string } {
  const amount = formatIngredientAmount(current.quantity, current.unit);
  if (!previous) return { amount };

  const prevIng = previous.ingredients.find((item) => item.id === current.id);
  if (!prevIng) return { amount };

  if (prevIng.quantity !== current.quantity || prevIng.unit !== current.unit) {
    const prevFormatted = formatIngredientAmount(prevIng.quantity, prevIng.unit);
    if (prevFormatted && prevFormatted !== amount) {
      return { amount, previousAmount: prevFormatted };
    }
  }

  return { amount };
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  });
}

export function buildDishHistoryLine(dish: DishBundle['dish'], current: Version): string {
  const madePart =
    dish.timesMade === 0
      ? "You haven't made this one yet."
      : dish.timesMade === 1
        ? "You've made this once."
        : `You've made this ${dish.timesMade} times.`;

  if (current.reason && current.number > 1) {
    return `${madePart} ${current.reason}`;
  }

  return `${madePart} About ${current.minutes} minutes.`;
}
