// Shared manual-shopping input boundary for online and durable C8 replay.
import type { Unit } from '../../../packages/shared/src/types.ts';
import { DataError } from './errors.ts';

export interface AddListItemInput {
  name: string;
  amount?: string;
  probablyHave?: boolean;
  mutationId?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeListItemInput(input: AddListItemInput): AddListItemInput {
  if (!input || typeof input.name !== 'string' || input.name.trim() === '') {
    throw new DataError('invalid_input', 'Type an item name first.');
  }
  if (input.amount !== undefined && typeof input.amount !== 'string') {
    throw new DataError('invalid_input', 'Enter an amount as text.');
  }
  if (input.mutationId !== undefined
    && (typeof input.mutationId !== 'string' || !UUID.test(input.mutationId.trim()))) {
    throw new DataError('invalid_input', 'The request id must be a UUID.');
  }
  return {
    name: input.name.trim(),
    amount: input.amount?.trim() ?? '',
    probablyHave: input.probablyHave === true,
    ...(input.mutationId ? { mutationId: input.mutationId.trim().toLowerCase() } : {}),
  };
}

function parseNumber(raw: string): number | null {
  const cleaned = raw.trim();
  if (cleaned.includes('/')) {
    const [a, b] = cleaned.split('/').map((part) => Number(part.trim()));
    if (a === undefined || b === undefined || !Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
    return a / b;
  }
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** Parses the small free-text amount field from QuickAddRow into C8's quantity/unit fields. */
export function parseListItemAmount(raw?: string): {
  quantity: number | null;
  unit: Unit;
  estimated: boolean;
} {
  const value = (raw ?? '').trim().toLowerCase();
  if (value === '' || value === 'a bit' || value === 'some') {
    return { quantity: null, unit: 'piece', estimated: true };
  }
  if (value === 'to taste' || value === 'as needed') {
    return { quantity: null, unit: 'to_taste', estimated: false };
  }
  const mixed = /^(\d+)\s+(\d+)\s*\/\s*(\d+)\s*([a-z]+)?\.?$/.exec(value);
  let quantity: number | null = null;
  let suffix: string | undefined;
  let estimated = false;
  if (mixed) {
    const denominator = Number(mixed[3]);
    quantity = denominator === 0 ? null : Number(mixed[1]) + Number(mixed[2]) / denominator;
    suffix = mixed[4];
  } else {
    const simple = /^(\d+(?:\.\d+)?|\d+\s*\/\s*\d+)\s*([a-z]+)?\.?$/.exec(value);
    if (!simple) return { quantity: null, unit: 'piece', estimated: true };
    quantity = parseNumber(simple[1]!);
    suffix = simple[2];
  }
  if (quantity === null || !Number.isFinite(quantity) || quantity <= 0) {
    return { quantity: null, unit: 'piece', estimated: true };
  }

  const unitWord = (suffix ?? '').toLowerCase();
  let unit: Unit;
  switch (unitWord) {
    case '':
    case 'piece':
    case 'pieces':
    case 'pc':
    case 'x':
      unit = 'piece';
      break;
    case 'g':
      unit = 'g';
      break;
    case 'kg':
      unit = 'g';
      quantity *= 1000;
      estimated = true;
      break;
    case 'ml':
      unit = 'ml';
      break;
    case 'l':
    case 'litre':
    case 'litres':
    case 'liter':
    case 'liters':
      unit = 'ml';
      quantity *= 1000;
      estimated = true;
      break;
    case 'tsp':
    case 'teaspoon':
    case 'teaspoons':
      unit = 'tsp';
      break;
    case 'tbsp':
    case 'tablespoon':
    case 'tablespoons':
      unit = 'tbsp';
      break;
    case 'clove':
    case 'cloves':
      unit = 'clove';
      break;
    case 'pinch':
    case 'pinches':
      unit = 'pinch';
      break;
    case 'to':
    case 'to_taste':
      return { quantity: null, unit: 'to_taste', estimated: false };
    default:
      return { quantity: null, unit: 'piece', estimated: true };
  }
  return { quantity: Math.round(quantity * 1000) / 1000, unit, estimated };
}
