import type { ListItem, Person } from './types';

/**
 * Preview shopping list matching design/screens/list.png and TASKS.md section 2.
 */
export const PREVIEW_SHOPPING_ITEMS: readonly ListItem[] = [
  {
    id: 'prawns',
    name: 'Prawns',
    amount: '300 g',
    aisle: 'Fish & meat',
    forDishes: ['Prawn spaghetti'],
    probablyHave: false,
    ticked: false,
  },
  {
    id: 'chicken',
    name: 'Chicken',
    amount: '1.6 kg',
    aisle: 'Fish & meat',
    forDishes: ['Roast chicken'],
    probablyHave: false,
    ticked: false,
  },
  {
    id: 'tomatoes',
    name: 'Tomatoes',
    amount: '250 g',
    aisle: 'Veg & herbs',
    forDishes: ['Prawn spaghetti'],
    probablyHave: false,
    ticked: true,
  },
  {
    id: 'parsley',
    name: 'Parsley',
    amount: 'a bunch',
    aisle: 'Veg & herbs',
    forDishes: ['Prawn spaghetti'],
    probablyHave: false,
    ticked: false,
  },
  {
    id: 'garlic',
    name: 'Garlic',
    amount: '1 bulb',
    aisle: 'Veg & herbs',
    forDishes: ['Prawn spaghetti', 'Roast chicken'],
    probablyHave: false,
    ticked: false,
  },
  {
    id: 'lemons',
    name: 'Lemons',
    amount: '2',
    aisle: 'Veg & herbs',
    forDishes: ['Roast chicken'],
    probablyHave: false,
    ticked: false,
  },
  {
    id: 'spaghetti',
    name: 'Spaghetti',
    amount: '250 g',
    aisle: 'Cupboard',
    forDishes: ['Prawn spaghetti'],
    probablyHave: true,
    ticked: false,
  },
  {
    id: 'salt',
    name: 'Salt',
    amount: 'a pinch',
    aisle: 'Cupboard',
    forDishes: ['Roast chicken', 'Prawn spaghetti'],
    probablyHave: true,
    ticked: false,
  },
];

/** Warm household sync note matching design/screens/list.png */
export const PREVIEW_HOUSEHOLD_NOTE = "Sam's already got the tomatoes.";

/**
 * Preview household people matching design/screens/table.png and TASKS.md section 2.
 * Note: allergies are only ever typed by people, never guessed or auto-filled.
 */
export const PREVIEW_PEOPLE: readonly Person[] = [
  {
    id: 'you',
    name: 'You',
    allergies: [],
    dislikes: [],
    loves: ['Lemon', 'Garlic'],
  },
  {
    id: 'sam',
    name: 'Sam',
    allergies: [],
    dislikes: ['Coriander'],
    loves: ['Prawns', 'Chilli'],
  },
  {
    id: 'nan',
    name: 'Nan',
    allergies: ['Peanuts'],
    dislikes: [],
    loves: ['Roast chicken', 'Potatoes'],
  },
  {
    id: 'ben',
    name: 'Ben',
    allergies: [],
    dislikes: ['Mushrooms'],
    loves: ['Pasta', 'Butter'],
  },
];

export const DEFAULT_IN_IDS: readonly string[] = ['you', 'sam', 'nan'];

export interface AisleGroup {
  aisle: string;
  items: ListItem[];
}

export function groupItemsByAisle(items: readonly ListItem[]): {
  groups: AisleGroup[];
  probablyHaveItems: ListItem[];
} {
  const aisleOrder: string[] = [];
  const byAisle = new Map<string, ListItem[]>();
  const probablyHaveItems: ListItem[] = [];

  for (const item of items) {
    if (item.probablyHave) {
      probablyHaveItems.push(item);
      continue;
    }

    const existing = byAisle.get(item.aisle);
    if (existing) {
      existing.push(item);
    } else {
      aisleOrder.push(item.aisle);
      byAisle.set(item.aisle, [item]);
    }
  }

  return {
    groups: aisleOrder.map((aisle) => ({
      aisle,
      items: byAisle.get(aisle) ?? [],
    })),
    probablyHaveItems,
  };
}

export function formatProbablyHaveNote(items: readonly ListItem[]): string | null {
  if (items.length === 0) return null;
  const names = items.map((item) => item.name.toLowerCase());
  if (names.length === 1) {
    return `You've probably got ${names[0]}.`;
  }
  const last = names[names.length - 1];
  const rest = names.slice(0, -1).join(', ');
  return `You've probably got ${rest} and ${last}.`;
}

export function formatShoppingShareText(items: readonly ListItem[]): string {
  const toBuy = items.filter((item) => !item.probablyHave && !item.ticked);
  const lines = toBuy.map((item) =>
    item.amount ? `- ${item.name} (${item.amount})` : `- ${item.name}`
  );
  if (lines.length === 0) {
    return "Shopping list — you've got everything already.";
  }
  return `Shopping list\n${lines.join('\n')}`;
}

/**
 * Builds the calm table constraint sentence shown under the people toggles,
 * matching "No coriander for Sam, no peanuts for Nan." in table.png.
 */
export function formatTableConstraints(
  people: readonly Person[],
  inIds: Readonly<Record<string, boolean>>
): string {
  const activePeople = people.filter((p) => Boolean(inIds[p.id]));
  if (activePeople.length === 0) {
    return "Tap who's eating tonight.";
  }

  const phrases: string[] = [];
  for (const person of activePeople) {
    const items = [...person.dislikes, ...person.allergies];
    if (items.length > 0) {
      const lowered = items.map((entry) => entry.toLowerCase());
      const joined =
        lowered.length === 1
          ? lowered[0]
          : `${lowered.slice(0, -1).join(', ')} or ${lowered[lowered.length - 1]}`;
      phrases.push(`no ${joined} for ${person.name}`);
    }
  }

  if (phrases.length === 0) {
    return activePeople.length === 1
      ? "Just you tonight. Anything's on the table."
      : "Everyone's easy tonight.";
  }

  const first = phrases[0] ?? '';
  const capitalizedFirst = first.charAt(0).toUpperCase() + first.slice(1);
  if (phrases.length === 1) {
    return `${capitalizedFirst}.`;
  }
  return `${capitalizedFirst},\n${phrases.slice(1).join(',\n')}.`;
}

export function parseCommaList(raw: string): string[] {
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}
