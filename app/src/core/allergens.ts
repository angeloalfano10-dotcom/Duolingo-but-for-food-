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

function matchesTerm(haystack: string, term: string): boolean {
  const re = new RegExp(`\\b${escapeRegex(term.toLowerCase())}\\b`, 'i');
  return re.test(haystack);
}

/**
 * Normalizes a user-typed allergy string (e.g. "Peanuts", "shell fish", "tree nuts")
 * to a KnownAllergen id when possible, or returns its cleaned lowercase string.
 */
export function normalizeAllergenName(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (!cleaned) return '';

  const aliases: Array<[KnownAllergen, string[]]> = [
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

  for (const [id, names] of aliases) {
    if (names.includes(cleaned)) return id;
  }

  return cleaned;
}

function detectKnownAllergensForIngredient(ingredientName: string): KnownAllergen[] {
  const lower = ingredientName.toLowerCase();
  const matched: KnownAllergen[] = [];

  for (const rule of ALLERGEN_RULES) {
    if (rule.exclusions && rule.exclusions.some((ex) => lower.includes(ex))) {
      continue;
    }
    if (rule.terms.some((term) => matchesTerm(lower, term))) {
      matched.push(rule.id);
    }
  }

  return matched;
}

/**
 * Deterministic, explicit allergen detection for a dish version against a list of people.
 * Only checks the allergies explicitly listed on each person — never guesses a person's diet.
 */
export function detectAllergensForDish(version: Version, people: readonly Person[]): AllergenAlert[] {
  const peopleWithAllergies = people.filter((p) => p.allergies.length > 0);
  if (peopleWithAllergies.length === 0) return [];

  const alertMap = new Map<string, AllergenAlert>();

  for (const ingredient of version.ingredients) {
    const knownFound = detectKnownAllergensForIngredient(ingredient.name);

    for (const person of peopleWithAllergies) {
      for (const rawAllergy of person.allergies) {
        const normalized = normalizeAllergenName(rawAllergy);
        if (!normalized) continue;

        const isKnownMatch = knownFound.includes(normalized as KnownAllergen);
        const isDirectTextMatch =
          !ALLERGEN_IDS.includes(normalized as KnownAllergen) &&
          (matchesTerm(ingredient.name, normalized) ||
            matchesTerm(ingredient.name, normalized.replace(/s$/, '')));

        if (!isKnownMatch && !isDirectTextMatch) continue;

        const key = `${normalized}::${ingredient.name.toLowerCase()}`;
        const existing = alertMap.get(key);
        if (existing) {
          if (!existing.personNames.includes(person.name)) {
            existing.personNames.push(person.name);
          }
        } else {
          const displayAllergen =
            normalized in ALLERGEN_LABELS
              ? ALLERGEN_LABELS[normalized as KnownAllergen]
              : rawAllergy.trim().toLowerCase();
          alertMap.set(key, {
            allergen: displayAllergen,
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
