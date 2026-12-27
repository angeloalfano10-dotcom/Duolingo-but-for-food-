import type { AllergenAlert, Person, Version } from './types';

export const ALLERGEN_IDS = [
  'peanut',
  'tree_nut',
  'shellfish',
  'fish',
  'dairy',
  'egg',
  'gluten',
  'soy',
  'sesame',
  'celery',
  'mustard',
] as const;

export type KnownAllergen = (typeof ALLERGEN_IDS)[number];

export const ALLERGEN_LABELS: Record<KnownAllergen, string> = {
  peanut: 'peanuts',
  tree_nut: 'tree nuts',
  shellfish: 'shellfish',
  fish: 'fish',
  dairy: 'dairy',
  egg: 'egg',
  gluten: 'gluten',
  soy: 'soy',
  sesame: 'sesame',
  celery: 'celery',
  mustard: 'mustard',
};

interface AllergenRule {
  id: KnownAllergen;
  /** Exact ingredient terms matched on word boundaries. */
  terms: string[];
  /** Phrases that look similar but do NOT contain this allergen. */
  exclusions?: string[];
}

const ALLERGEN_RULES: AllergenRule[] = [
  {
    id: 'peanut',
    terms: ['peanut', 'peanuts', 'groundnut', 'groundnuts', 'satay', 'peanut oil'],
  },
  {
    id: 'tree_nut',
    terms: [
      'almond',
      'almonds',
      'walnut',
      'walnuts',
      'cashew',
      'cashews',
      'pistachio',
      'pistachios',
      'hazelnut',
      'hazelnuts',
      'pecan',
      'pecans',
      'pine nut',
      'pine nuts',
      'macadamia',
      'brazil nut',
      'chestnut',
      'pesto',
      'marzipan',
      'praline',
    ],
  },
  {
    id: 'shellfish',
    terms: [
      'shrimp',
      'prawn',
      'prawns',
      'crab',
      'lobster',
      'mussel',
      'mussels',
      'clam',
      'clams',
      'oyster',
      'oysters',
      'scallop',
      'scallops',
      'langoustine',
      'crayfish',
      'squid',
      'calamari',
      'octopus',
    ],
  },
  {
    id: 'fish',
    terms: [
      'fish',
      'white fish',
      'salmon',
      'cod',
      'tuna',
      'haddock',
      'mackerel',
      'sardine',
      'sardines',
      'anchovy',
      'anchovies',
      'trout',
      'sea bass',
      'fish sauce',
      'worcestershire',
      'halibut',
      'snapper',
    ],
  },
  {
    id: 'dairy',
    terms: [
      'butter',
      'cream',
      'parmesan',
      'milk',
      'yogurt',
      'yoghurt',
      'cheese',
      'cheddar',
      'mozzarella',
      'feta',
      'ricotta',
      'ghee',
      'creme fraiche',
      'buttermilk',
      'whey',
      'casein',
    ],
    exclusions: [
      'coconut milk',
      'oat milk',
      'almond milk',
      'soy milk',
      'soya milk',
      'rice milk',
      'coconut cream',
      'peanut butter',
      'almond butter',
      'cashew butter',
      'dairy-free',
      'vegan butter',
    ],
  },
  {
    id: 'egg',
    terms: ['egg', 'eggs', 'egg yolk', 'egg white', 'albumen', 'mayonnaise', 'mayo', 'aioli'],
    exclusions: ['eggplant', 'vegan mayo'],
  },
  {
    id: 'gluten',
    terms: [
      'wheat',
      'flour',
      'pasta',
      'spaghetti',
      'penne',
      'linguine',
      'tagliatelle',
      'gnocchi',
      'orzo',
      'noodle',
      'noodles',
      'ramen',
      'udon',
      'bread',
      'breadcrumbs',
      'panko',
      'couscous',
      'barley',
      'rye',
      'tortilla',
      'tortillas',
      'soy sauce',
      'teriyaki',
      'malt vinegar',
    ],
    exclusions: [
      'rice noodle',
      'rice noodles',
      'gluten-free',
      'gluten free',
      'cornflour',
      'corn flour',
      'chickpea flour',
      'almond flour',
    ],
  },
  {
    id: 'soy',
    terms: ['soy', 'soya', 'soy sauce', 'tamari', 'miso', 'tofu', 'edamame', 'tempeh', 'teriyaki'],
  },
  {
    id: 'sesame',
    terms: ['sesame', 'tahini', 'hummus', 'sesame oil', 'sesame seed', 'sesame seeds', 'gomasio'],
  },
  {
    id: 'celery',
    terms: ['celery', 'celeriac', 'celery salt', 'celery seed', 'vegetable stock', 'veg stock'],
  },
  {
    id: 'mustard',
    terms: ['mustard', 'wholegrain mustard', 'dijon', 'english mustard', 'mustard seed', 'mustard seeds', 'mustard powder'],
  },
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const KNOWN_ALLERGEN_SET = new Set<string>(ALLERGEN_IDS);
const ALLERGEN_ALIASES: ReadonlyArray<readonly [KnownAllergen, readonly string[]]> = [
  ['peanut', ['peanut', 'peanuts', 'groundnut', 'groundnuts', 'satay']],
  ['tree_nut', ['tree nut', 'tree nuts', 'nut', 'nuts', 'almond', 'almonds', 'cashew', 'walnut', 'pesto', 'marzipan']],
  ['shellfish', ['shellfish', 'shell fish', 'prawn', 'prawns', 'shrimp', 'crustacean', 'crustaceans']],
  ['fish', ['fish', 'worcestershire']],
  ['dairy', ['dairy', 'milk', 'lactose', 'cheese', 'whey', 'casein']],
  ['egg', ['egg', 'eggs', 'albumen']],
  ['gluten', ['gluten', 'wheat', 'coeliac', 'celiac', 'orzo', 'malt vinegar']],
  ['soy', ['soy', 'soya', 'soybean', 'soybeans', 'teriyaki']],
  ['sesame', ['sesame', 'tahini', 'hummus']],
  ['celery', ['celery', 'celeriac', 'vegetable stock', 'veg stock']],
  ['mustard', ['mustard', 'dijon']],
];
const ALLERGEN_ALIAS_LOOKUP = new Map<string, KnownAllergen>();
for (const [id, names] of ALLERGEN_ALIASES) {
  for (const name of names) {
    if (!ALLERGEN_ALIAS_LOOKUP.has(name)) ALLERGEN_ALIAS_LOOKUP.set(name, id);
  }
}

const MAX_REGEX_CACHE = 4096;
const termRegexCache = new Map<string, RegExp>();

function termRegex(term: string): RegExp {
  const key = term.toLowerCase();
  const existing = termRegexCache.get(key);
  if (existing) return existing;
  const compiled = new RegExp(`\\b${escapeRegex(key)}\\b`, 'i');
  if (termRegexCache.size >= MAX_REGEX_CACHE) {
    const oldest = termRegexCache.keys().next().value;
    if (oldest !== undefined) termRegexCache.delete(oldest);
  }
  termRegexCache.set(key, compiled);
  return compiled;
}

/**
 * Normalizes a user-typed allergy string (e.g. "Peanuts", "shell fish", "tree nuts")
 * to a KnownAllergen id when possible, or returns its cleaned lowercase string.
 */
export function normalizeAllergenName(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (!cleaned) return '';
  return ALLERGEN_ALIAS_LOOKUP.get(cleaned) ?? cleaned;
}

interface CompiledAllergenRule {
  id: KnownAllergen;
  terms: RegExp[];
  exclusions?: string[];
}

let compiledRules: CompiledAllergenRule[] | null = null;

function getCompiledRules(): CompiledAllergenRule[] {
  compiledRules ??= ALLERGEN_RULES.map((rule) => ({
    id: rule.id,
    terms: rule.terms.map((term) => termRegex(term)),
    ...(rule.exclusions ? { exclusions: rule.exclusions.map((value) => value.toLowerCase()) } : {}),
  }));
  return compiledRules;
}

const MAX_INGREDIENT_CACHE = 4096;
const ingredientAllergenCache = new Map<string, readonly KnownAllergen[]>();

function detectKnownAllergensForIngredient(ingredientName: string): readonly KnownAllergen[] {
  const lower = ingredientName.toLowerCase();
  const cached = ingredientAllergenCache.get(lower);
  if (cached) return cached;

  const matched: KnownAllergen[] = [];
  for (const rule of getCompiledRules()) {
    if (rule.exclusions && rule.exclusions.some((exclusion) => lower.includes(exclusion))) {
      continue;
    }
    if (rule.terms.some((pattern) => pattern.test(lower))) {
      matched.push(rule.id);
    }
  }
  if (ingredientAllergenCache.size >= MAX_INGREDIENT_CACHE) {
    const oldest = ingredientAllergenCache.keys().next().value;
    if (oldest !== undefined) ingredientAllergenCache.delete(oldest);
  }
  ingredientAllergenCache.set(lower, matched);
  return matched;
}

interface PreparedAllergy {
  normalized: string;
  known: boolean;
  display: string;
  direct: RegExp[];
}

function prepareAllergicPeople(people: readonly Person[]) {
  const prepared: Array<{ name: string; allergies: PreparedAllergy[] }> = [];
  for (const person of people) {
    if (person.allergies.length === 0) continue;
    const allergies: PreparedAllergy[] = [];
    for (const rawAllergy of person.allergies) {
      const normalized = normalizeAllergenName(rawAllergy);
      if (!normalized) continue;
      const known = KNOWN_ALLERGEN_SET.has(normalized);
      const display = normalized in ALLERGEN_LABELS
        ? ALLERGEN_LABELS[normalized as KnownAllergen]
        : rawAllergy.trim().toLowerCase();
      allergies.push({
        normalized,
        known,
        display,
        direct: known ? [] : [termRegex(normalized), termRegex(normalized.replace(/s$/, ''))],
      });
    }
    if (allergies.length > 0) prepared.push({ name: person.name, allergies });
  }
  return prepared;
}

/**
 * Deterministic, explicit allergen detection for a dish version against a list of people.
 * Only checks the allergies explicitly listed on each person — never guesses a person's diet.
 */
export function detectAllergensForDish(version: Version, people: readonly Person[]): AllergenAlert[] {
  const preparedPeople = prepareAllergicPeople(people);
  if (preparedPeople.length === 0) return [];

  const alertMap = new Map<string, AllergenAlert>();

  for (const ingredient of version.ingredients) {
    const knownFound = detectKnownAllergensForIngredient(ingredient.name);

    for (const person of preparedPeople) {
      for (const allergy of person.allergies) {
        const isKnownMatch = allergy.known && knownFound.includes(allergy.normalized as KnownAllergen);
        const isDirectTextMatch = !allergy.known && allergy.direct.some((pattern) => pattern.test(ingredient.name));

        if (!isKnownMatch && !isDirectTextMatch) continue;

        const key = `${allergy.normalized}::${ingredient.name.toLowerCase()}`;
        const existing = alertMap.get(key);
        if (existing) {
          if (!existing.personNames.includes(person.name)) {
            existing.personNames.push(person.name);
          }
        } else {
          alertMap.set(key, {
            allergen: allergy.display,
            ingredientName: ingredient.name,
            personNames: [person.name],
          });
        }
      }
    }
  }

  return Array.from(alertMap.values());
}

export function hasAllergenConflict(version: Version, people: readonly Person[]): boolean {
  return detectAllergensForDish(version, people).length > 0;
}

