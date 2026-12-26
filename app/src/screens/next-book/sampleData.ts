import type {
  Change,
  Cook,
  DishWithMeta,
  Ingredient,
  Proposal,
  Unit,
  Version,
} from './types';

export const HOUSEHOLD_ID = 'hh-home-1';

/**
 * Sample dishes mirroring design/screens/book.png and next.png.
 * Per BRAND.md v4.2, photoUrl stays undefined until real user/launch photos
 * exist so TheStill renders the honest butter (#FFD257) fallback instead of
 * stock or AI-generated food.
 */
export const SAMPLE_DISHES: DishWithMeta[] = [
  {
    id: 'dish-roast-chicken',
    householdId: HOUSEHOLD_ID,
    name: 'Roast chicken',
    sourceUrl: 'https://offhours.example/roast-chicken',
    currentVersionId: 'ver-roast-2',
    timesMade: 7,
    lastMadeAt: '2026-12-20T19:15:00Z',
    dominantHex: '#5E3A1E',
    preset: 'roast-chicken',
    minutes: 70,
  },
  {
    id: 'dish-chickpea-curry',
    householdId: HOUSEHOLD_ID,
    name: 'Chickpea curry',
    currentVersionId: 'ver-curry-2',
    timesMade: 5,
    lastMadeAt: '2026-12-15T19:00:00Z',
    dominantHex: '#6E4B16',
    preset: 'chickpea-curry',
    minutes: 35,
  },
  {
    id: 'dish-prawn-spaghetti',
    householdId: HOUSEHOLD_ID,
    name: 'Prawn spaghetti',
    currentVersionId: 'ver-prawn-2',
    timesMade: 4,
    lastMadeAt: '2026-12-17T19:30:00Z',
    dominantHex: '#3B2018',
    preset: 'prawn-spaghetti',
    minutes: 22,
  },
  {
    id: 'dish-lemon-salmon',
    householdId: HOUSEHOLD_ID,
    name: 'Lemon salmon',
    currentVersionId: 'ver-salmon-1',
    timesMade: 3,
    lastMadeAt: '2026-12-10T18:50:00Z',
    dominantHex: '#6E4B16',
    preset: 'chickpea-curry',
    minutes: 20,
  },
  {
    id: 'dish-baked-gnocchi',
    householdId: HOUSEHOLD_ID,
    name: 'Baked gnocchi',
    currentVersionId: 'ver-gnocchi-1',
    timesMade: 3,
    lastMadeAt: '2026-12-23T19:10:00Z',
    dominantHex: '#562B1D',
    preset: 'prawn-spaghetti',
    minutes: 25,
  },
  {
    id: 'dish-miso-eggs',
    householdId: HOUSEHOLD_ID,
    name: 'Miso greens and eggs',
    currentVersionId: 'ver-miso-1',
    timesMade: 2,
    lastMadeAt: '2026-12-19T18:45:00Z',
    dominantHex: '#2B3A24',
    preset: 'roast-chicken',
    minutes: 15,
  },
  {
    id: 'dish-steak-chips',
    householdId: HOUSEHOLD_ID,
    name: 'Steak and chips',
    currentVersionId: 'ver-steak-1',
    timesMade: 2,
    lastMadeAt: '2026-12-25T19:40:00Z',
    dominantHex: '#4A2C1D',
    preset: 'roast-chicken',
    minutes: 30,
  },
];

export const SAMPLE_VERSIONS: Record<string, Version[]> = {
  'dish-roast-chicken': [
    {
      id: 'ver-roast-1',
      dishId: 'dish-roast-chicken',
      number: 1,
      servings: 4,
      minutes: 60,
      reason: 'First try from the notebook.',
      createdAt: '2026-11-28T19:00:00Z',
      ingredients: [
        { id: 'ing-chicken', name: 'Whole chicken', quantity: 1, unit: 'piece', estimated: false },
        { id: 'ing-salt', name: 'Sea salt', quantity: 2, unit: 'tsp', estimated: false },
        { id: 'ing-butter', name: 'Butter, softened', quantity: 40, unit: 'g', estimated: false },
        { id: 'ing-garlic', name: 'Garlic', quantity: 4, unit: 'clove', estimated: false },
        { id: 'ing-lemon', name: 'Lemon', quantity: 1, unit: 'piece', estimated: false },
      ],
      steps: [
        {
          id: 'step-prep',
          text: 'Pat the chicken dry and rub with butter and salt.',
          why: 'Dry skin turns golden and crisp.',
        },
        {
          id: 'step-roast',
          text: 'Roast at 200°C until the skin is deep amber.',
          timerSeconds: 3600,
          lookFor: 'Clear juices at the thigh.',
        },
        {
          id: 'step-rest',
          text: 'Rest on the board before carving.',
          timerSeconds: 600,
        },
      ],
    },
    {
      id: 'ver-roast-2',
      dishId: 'dish-roast-chicken',
      number: 2,
      servings: 4,
      minutes: 70,
      reason: 'Bit salty, and it needed longer.',
      createdAt: '2026-12-20T20:05:00Z',
      ingredients: [
        { id: 'ing-chicken', name: 'Whole chicken', quantity: 1, unit: 'piece', estimated: false },
        { id: 'ing-salt', name: 'Sea salt', quantity: 1.5, unit: 'tsp', estimated: false },
        { id: 'ing-butter', name: 'Butter, softened', quantity: 40, unit: 'g', estimated: false },
        { id: 'ing-garlic', name: 'Garlic', quantity: 4, unit: 'clove', estimated: false },
        { id: 'ing-lemon', name: 'Lemon', quantity: 1, unit: 'piece', estimated: false },
      ],
      steps: [
        {
          id: 'step-prep',
          text: 'Pat the chicken dry and rub with butter and salt.',
          why: 'Dry skin turns golden and crisp.',
        },
        {
          id: 'step-roast',
          text: 'Roast at 200°C until the skin is deep amber.',
          timerSeconds: 4200,
          lookFor: 'Clear juices at the thigh.',
        },
        {
          id: 'step-rest',
          text: 'Rest on the board before carving.',
          timerSeconds: 600,
        },
      ],
    },
  ],
  'dish-chickpea-curry': [
    {
      id: 'ver-curry-1',
      dishId: 'dish-chickpea-curry',
      number: 1,
      servings: 4,
      minutes: 30,
      reason: 'Started from a quick pantry note.',
      createdAt: '2026-11-18T19:00:00Z',
      ingredients: [
        { id: 'ing-chickpeas', name: 'Chickpeas', quantity: 400, unit: 'g', estimated: false },
        { id: 'ing-tomatoes', name: 'Chopped tomatoes', quantity: 400, unit: 'g', estimated: false },
        { id: 'ing-cumin', name: 'Ground cumin', quantity: 1, unit: 'tsp', estimated: false },
        { id: 'ing-garlic-c', name: 'Garlic', quantity: 3, unit: 'clove', estimated: false },
      ],
      steps: [
        {
          id: 'step-bloom',
          text: 'Soften onion, garlic, and cumin gently in oil.',
          timerSeconds: 480,
        },
        {
          id: 'step-simmer',
          text: 'Simmer with chickpeas and tomatoes until thick.',
          timerSeconds: 1200,
        },
      ],
    },
    {
      id: 'ver-curry-2',
      dishId: 'dish-chickpea-curry',
      number: 2,
      servings: 4,
      minutes: 35,
      reason: 'More cumin and five extra minutes to thicken.',
      createdAt: '2026-12-15T19:45:00Z',
      ingredients: [
        { id: 'ing-chickpeas', name: 'Chickpeas', quantity: 400, unit: 'g', estimated: false },
        { id: 'ing-tomatoes', name: 'Chopped tomatoes', quantity: 400, unit: 'g', estimated: false },
        { id: 'ing-cumin', name: 'Ground cumin', quantity: 2, unit: 'tsp', estimated: false },
        { id: 'ing-garlic-c', name: 'Garlic', quantity: 3, unit: 'clove', estimated: false },
      ],
      steps: [
        {
          id: 'step-bloom',
          text: 'Soften onion, garlic, and cumin gently in oil.',
          timerSeconds: 480,
        },
        {
          id: 'step-simmer',
          text: 'Simmer with chickpeas and tomatoes until thick.',
          timerSeconds: 1500,
        },
      ],
    },
  ],
  'dish-prawn-spaghetti': [
    {
      id: 'ver-prawn-1',
      dishId: 'dish-prawn-spaghetti',
      number: 1,
      servings: 2,
      minutes: 20,
      reason: 'Quick Tuesday supper.',
      createdAt: '2026-12-04T19:30:00Z',
      ingredients: [
        { id: 'ing-pasta', name: 'Spaghetti', quantity: 200, unit: 'g', estimated: false },
        { id: 'ing-prawns', name: 'Raw prawns', quantity: 220, unit: 'g', estimated: false },
        { id: 'ing-chilli', name: 'Chilli flakes', quantity: 1, unit: 'pinch', estimated: true },
      ],
      steps: [
        {
          id: 'step-boil',
          text: 'Boil spaghetti in well-salted water.',
          timerSeconds: 540,
        },
        {
          id: 'step-toss',
          text: 'Toss prawns with garlic, chilli, and pasta water.',
          timerSeconds: 240,
        },
      ],
    },
    {
      id: 'ver-prawn-2',
      dishId: 'dish-prawn-spaghetti',
      number: 2,
      servings: 2,
      minutes: 22,
      reason: 'Added more chilli and a splash more pasta water.',
      createdAt: '2026-12-17T20:00:00Z',
      ingredients: [
        { id: 'ing-pasta', name: 'Spaghetti', quantity: 200, unit: 'g', estimated: false },
        { id: 'ing-prawns', name: 'Raw prawns', quantity: 220, unit: 'g', estimated: false },
        { id: 'ing-chilli', name: 'Chilli flakes', quantity: 2, unit: 'pinch', estimated: false },
      ],
      steps: [
        {
          id: 'step-boil',
          text: 'Boil spaghetti in well-salted water.',
          timerSeconds: 540,
        },
        {
          id: 'step-toss',
          text: 'Toss prawns with garlic, chilli, and a generous ladle of pasta water.',
          timerSeconds: 240,
        },
      ],
    },
  ],
};

/** December cook log mirroring design/screens/book.png thumbnail days */
export const SAMPLE_COOKS: Cook[] = [
  { id: 'cook-dec-02', dishId: 'dish-chickpea-curry', versionId: 'ver-curry-1', title: 'Chickpea curry', cookedAt: '2026-12-02T19:00:00Z', eaterIds: ['p1', 'p2'] },
  { id: 'cook-dec-04', dishId: 'dish-prawn-spaghetti', versionId: 'ver-prawn-1', title: 'Prawn spaghetti', cookedAt: '2026-12-04T19:30:00Z', eaterIds: ['p1', 'p2'] },
  { id: 'cook-dec-06', dishId: 'dish-roast-chicken', versionId: 'ver-roast-1', title: 'Roast chicken', cookedAt: '2026-12-06T19:15:00Z', feedback: 'Bit salty, and it needed longer.', eaterIds: ['p1', 'p2'] },
  { id: 'cook-dec-09', dishId: 'dish-baked-gnocchi', versionId: 'ver-gnocchi-1', title: 'Baked gnocchi', cookedAt: '2026-12-09T19:10:00Z', eaterIds: ['p1'] },
  { id: 'cook-dec-10', dishId: 'dish-lemon-salmon', versionId: 'ver-salmon-1', title: 'Lemon salmon', cookedAt: '2026-12-10T18:50:00Z', eaterIds: ['p1', 'p2'] },
  { id: 'cook-dec-13', dishId: 'dish-roast-chicken', versionId: 'ver-roast-1', title: 'Roast chicken', cookedAt: '2026-12-13T19:20:00Z', eaterIds: ['p1', 'p2'] },
  { id: 'cook-dec-15', dishId: 'dish-chickpea-curry', versionId: 'ver-curry-2', title: 'Chickpea curry', cookedAt: '2026-12-15T19:00:00Z', eaterIds: ['p1', 'p2'] },
  { id: 'cook-dec-17', dishId: 'dish-prawn-spaghetti', versionId: 'ver-prawn-2', title: 'Prawn spaghetti', cookedAt: '2026-12-17T19:30:00Z', eaterIds: ['p1', 'p2'] },
  { id: 'cook-dec-19', dishId: 'dish-miso-eggs', versionId: 'ver-miso-1', title: 'Miso greens and eggs', cookedAt: '2026-12-19T18:45:00Z', eaterIds: ['p1'] },
  { id: 'cook-dec-20', dishId: 'dish-roast-chicken', versionId: 'ver-roast-2', title: 'Roast chicken', cookedAt: '2026-12-20T19:15:00Z', feedback: 'Bit salty, and it needed longer.', eaterIds: ['p1', 'p2'] },
  { id: 'cook-dec-23', dishId: 'dish-baked-gnocchi', versionId: 'ver-gnocchi-1', title: 'Baked gnocchi', cookedAt: '2026-12-23T19:10:00Z', eaterIds: ['p1', 'p2'] },
  { id: 'cook-dec-25', dishId: 'dish-steak-chips', versionId: 'ver-steak-1', title: 'Steak and chips', cookedAt: '2026-12-25T19:40:00Z', eaterIds: ['p1', 'p2'] },
];

export const DEFAULT_PROPOSAL: Proposal = {
  id: 'prop-roast-v2',
  dishId: 'dish-roast-chicken',
  baseVersionId: 'ver-roast-1',
  reason: 'Bit salty, and it needed longer.',
  confidence: 'high',
  changes: [
    {
      target: 'ingredient',
      targetId: 'ing-salt',
      field: 'quantity',
      from: 2,
      to: 1.5,
    },
    {
      target: 'step',
      targetId: 'step-roast',
      field: 'timerSeconds',
      from: 3600,
      to: 4200,
    },
  ],
};

export function formatFraction(value: number): string {
  const whole = Math.floor(value);
  const rem = Math.round((value - whole) * 100) / 100;
  let frac = '';
  if (Math.abs(rem - 0.5) < 0.05) frac = '½';
  else if (Math.abs(rem - 0.25) < 0.05) frac = '¼';
  else if (Math.abs(rem - 0.75) < 0.05) frac = '¾';
  else if (rem > 0) return String(value);

  if (whole === 0 && frac) return frac;
  return `${whole}${frac}`;
}

export function formatAmount(quantity: number | null, unit: Unit): string {
  if (unit === 'to_taste') return 'to taste';
  if (quantity === null) return unit;
  const qty = formatFraction(quantity);
  if (unit === 'g' || unit === 'ml') return `${qty}${unit}`;
  if (unit === 'piece') return qty;
  if (unit === 'clove') return `${qty} ${quantity === 1 ? 'clove' : 'cloves'}`;
  if (unit === 'pinch') return `${qty} ${quantity === 1 ? 'pinch' : 'pinches'}`;
  return `${qty} ${unit}`;
}

export function formatMinutes(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  return `${mins} ${mins === 1 ? 'minute' : 'minutes'}`;
}

export function formatChangeValue(change: Change, value: string | number | null): string {
  if (value === null) return 'none';
  if (change.field === 'timerSeconds' && typeof value === 'number') {
    return formatMinutes(value);
  }
  if (change.field === 'quantity' && typeof value === 'number') {
    if (change.targetId === 'ing-salt') return `${formatFraction(value)} tsp`;
    return formatFraction(value);
  }
  return String(value);
}

export function formatMonthTitle(year: number, monthIndex: number): string {
  const names = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  return names[monthIndex] ?? 'December';
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Recent';
  const day = date.getUTCDate();
  const month = formatMonthTitle(date.getUTCFullYear(), date.getUTCMonth()).slice(0, 3);
  return `${day} ${month}`;
}

/**
 * Generates a large cookbook list so search and FlatList stay smooth with 500 dishes.
 */
const EXTRA_BASES = [
  'Garlic butter',
  'Lemon herb',
  'Chilli crisp',
  'Honey mustard',
  'Roast tomato',
  'Miso ginger',
  'Brown butter',
  'Smoked paprika',
  'Rosemary',
  'Spring onion',
];

const EXTRA_MAINS = [
  'noodles',
  'cod',
  'lentil stew',
  'chicken thighs',
  'gnocchi',
  'rice bowl',
  'flatbread',
  'roast squash',
  'beans on toast',
  'egg fried rice',
  'mushrooms',
  'soup',
  'pasta',
  'potatoes',
  'traybake',
];

const PRESET_CYCLE: Array<{ dominantHex: string; preset: DishWithMeta['preset'] }> = [
  { dominantHex: '#5E3A1E', preset: 'roast-chicken' },
  { dominantHex: '#3B2018', preset: 'prawn-spaghetti' },
  { dominantHex: '#6E4B16', preset: 'chickpea-curry' },
];

export function buildCookbookDishes(targetCount = 500): DishWithMeta[] {
  const result: DishWithMeta[] = [...SAMPLE_DISHES];
  let i = 0;
  while (result.length < targetCount) {
    const base = EXTRA_BASES[i % EXTRA_BASES.length] ?? 'Weeknight';
    const main = EXTRA_MAINS[Math.floor(i / EXTRA_BASES.length) % EXTRA_MAINS.length] ?? 'pasta';
    const batch = Math.floor(i / (EXTRA_BASES.length * EXTRA_MAINS.length));
    const accent = PRESET_CYCLE[i % PRESET_CYCLE.length] ?? {
      dominantHex: '#5E3A1E',
      preset: 'roast-chicken' as const,
    };
    const name = batch === 0 ? `${base} ${main}` : `${base} ${main} ${batch + 1}`;
    result.push({
      id: `dish-extra-${i + 1}`,
      householdId: HOUSEHOLD_ID,
      name,
      currentVersionId: `ver-extra-${i + 1}`,
      timesMade: i % 5 === 0 ? 1 : 0,
      dominantHex: accent.dominantHex,
      preset: accent.preset,
      minutes: 15 + ((i * 5) % 45),
    });
    i += 1;
  }
  return result;
}

export function getDishById(id?: string): DishWithMeta {
  const found = SAMPLE_DISHES.find((d) => d.id === id);
  return found ?? SAMPLE_DISHES[0]!;
}

export function getCookById(id?: string): Cook | undefined {
  if (!id) return undefined;
  return SAMPLE_COOKS.find((c) => c.id === id);
}

export function getVersionsForDish(dishId: string): Version[] {
  const existing = SAMPLE_VERSIONS[dishId];
  if (existing && existing.length > 0) return existing;

  const dish = getDishById(dishId);
  return [
    {
      id: dish.currentVersionId,
      dishId: dish.id,
      number: 1,
      servings: 2,
      minutes: dish.minutes,
      reason: 'Saved in your cookbook.',
      createdAt: dish.lastMadeAt ?? '2026-12-10T19:00:00Z',
      ingredients: [
        { id: `${dish.id}-ing-1`, name: 'Main ingredient', quantity: 400, unit: 'g', estimated: true },
        { id: `${dish.id}-ing-2`, name: 'Sea salt', quantity: 1, unit: 'tsp', estimated: true },
        { id: `${dish.id}-ing-3`, name: 'Olive oil', quantity: 1, unit: 'tbsp', estimated: true },
      ],
      steps: [
        {
          id: `${dish.id}-step-1`,
          text: 'Cook gently until everything smells warm and ready.',
          timerSeconds: dish.minutes * 60,
        },
      ],
    },
  ];
}

export interface ParsedRecipePreview {
  title: string;
  sourceUrl?: string;
  minutes: number;
  ingredients: Ingredient[];
  estimatedCount: number;
}

export function parseImportInput(
  mode: 'link' | 'photo' | 'text',
  raw: string,
): ParsedRecipePreview | null {
  const trimmed = raw.trim();
  if (mode === 'photo') {
    return {
      title: 'Garlic herb traybake',
      minutes: 35,
      estimatedCount: 2,
      ingredients: [
        { id: 'imp-1', name: 'Chicken thighs', quantity: 6, unit: 'piece', estimated: false },
        { id: 'imp-2', name: 'Baby potatoes', quantity: 500, unit: 'g', estimated: true },
        { id: 'imp-3', name: 'Garlic', quantity: 4, unit: 'clove', estimated: false },
        { id: 'imp-4', name: 'Olive oil', quantity: 2, unit: 'tbsp', estimated: true },
      ],
    };
  }

  if (!trimmed) return null;

  if (mode === 'link') {
    const cleaned = trimmed.replace(/^https?:\/\//i, '').replace(/\/$/, '');
    const lastPart = cleaned.split('/').pop() ?? 'saved-recipe';
    const guessed = lastPart
      .replace(/[-_]+/g, ' ')
      .replace(/\?.*$/, '')
      .trim();
    const title = guessed.length > 2
      ? guessed.charAt(0).toUpperCase() + guessed.slice(1)
      : 'Weeknight pasta';

    return {
      title,
      sourceUrl: trimmed.startsWith('http') ? trimmed : `https://${trimmed}`,
      minutes: 25,
      estimatedCount: 2,
      ingredients: [
        { id: 'imp-l1', name: 'Pasta', quantity: 300, unit: 'g', estimated: false },
        { id: 'imp-l2', name: 'Butter', quantity: 30, unit: 'g', estimated: true },
        { id: 'imp-l3', name: 'Sea salt', quantity: 1, unit: 'tsp', estimated: true },
        { id: 'imp-l4', name: 'Black pepper', quantity: null, unit: 'to_taste', estimated: false },
      ],
    };
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const title = lines[0] ?? 'Pasted recipe';
  const rest = lines.slice(1);

  const ingredients: Ingredient[] = (rest.length > 0 ? rest.slice(0, 8) : ['Salt', 'Olive oil'])
    .map((line, idx) => {
      const hasNumber = /\d/.test(line);
      return {
        id: `imp-t-${idx}`,
        name: line,
        quantity: hasNumber ? null : 1,
        unit: hasNumber ? 'to_taste' : 'piece',
        estimated: !hasNumber,
      };
    });

  return {
    title: title.slice(0, 60),
    minutes: 30,
    estimatedCount: ingredients.filter((ing) => ing.estimated).length,
    ingredients,
  };
}
