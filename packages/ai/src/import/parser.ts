// Recipe import (task C5): turn pasted text, a link's page text or a photo transcription into
// a draft recipe that fits the shared Version shape. The fixtures in
// packages/ai/fixtures/import/cases.json are the specification.

import { SAMPLE_ERRORS } from '@butterthumb/shared';
import type { Ingredient, Step, Unit } from '@butterthumb/shared';

export type ImportErrorCode = 'importUnreadable';

export class ImportError extends Error {
  readonly code: ImportErrorCode;

  constructor(code: ImportErrorCode) {
    super(SAMPLE_ERRORS[code]);
    this.name = 'ImportError';
    this.code = code;
  }
}

export interface ParseOptions {
  sourceUrl?: string;
  photoUri?: string;
}

export interface RecipeDraft {
  name: string;
  servings: number;
  minutes: number;
  ingredients: Ingredient[];
  steps: Step[];
  sourceUrl?: string;
  photoUri?: string;
}

export interface ImportMeta {
  /** True when the source stated how many it serves, so a wrong number is a real miss. */
  servingsStated: boolean;
  /** True when the source stated a total time, so a wrong number is a real miss. */
  minutesStated: boolean;
}

export interface ParsedImport {
  draft: RecipeDraft;
  meta: ImportMeta;
}

const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  half: 0.5,
  quarter: 0.25,
};

const NUMBER_TOKEN =
  'a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|\\d+(?:\\.\\d+)?';

// Lines that are page furniture rather than the recipe.
const JUNK_PATTERNS: RegExp[] = [
  /cookies?\b.*\b(accept|settings|experience|manage)/i,
  /^we use cookies/i,
  /^(jump to|print|save|share|pin|email)\b.*recipe/i,
  /^share this recipe/i,
  /^newsletter\b/i,
  /^follow us\b/i,
  /^subscribe to read\b/i,
  /^\d[\d,]*\s+likes?$/i,
  /^\d+\s+comments?$/i,
  /^\d{1,2}:\d{2}$/,
  /^today\s+\d{1,2}:\d{2}$/i,
  /^(messages|notes)$/i,
  /^calories\b/i,
  /^contains\s*:/i,
  /^no method text\b/i,
  /^recipe in the comments\b/i,
  /^skip to (recipe|content)\b/i,
  /^advertisement$/i,
  /^(lol|lmao|haha|omg)\b/i,
];

const NAV_LINE = /^.*\s\|\s.*\b(home|recipes?|about|shop|menu|blog)\b/i;
const BREADCRUMB = / > |\s>\s/;
const COOK_VERBS = new Set([
  'add', 'bake', 'baste', 'beat', 'blend', 'boil', 'brown', 'brush', 'bubble', 'chill', 'chop',
  'coat', 'combine', 'cool', 'cover', 'cream', 'cut', 'drain', 'drizzle', 'fill', 'fold', 'freeze',
  'fry', 'grate', 'grill', 'heat', 'keep', 'layer', 'leave', 'let', 'line', 'melt', 'mix', 'peel',
  'place', 'pour', 'preheat', 'put', 'reheat', 'remove', 'rest', 'return', 'roast', 'roll', 'rub',
  'scatter', 'scoop', 'sear', 'season', 'serve', 'shake', 'shred', 'simmer', 'skim', 'slice',
  'soften', 'spoon', 'spread', 'steam', 'stew', 'stir', 'strain', 'take', 'taste', 'tip', 'toss',
  'transfer', 'warm', 'wash', 'whisk', 'wilt',
]);
const COOK_VERB_PROSE = /\b(simmers?|simmering|roasts?|roasting|bakes?|baking|fries?|frying|boils?|boiling|grills?|grilling|cooks?|cooking|stews?|stewing|braises?|braising)\b/i;

interface LexiconEntry {
  pattern: RegExp;
  name: string;
  unit: Unit;
  /** Cooking-medium words are only taken from lists and amounts, not from prose. */
  skipInProse?: boolean;
}

// Food words the prose fallback understands, with the unit a sensible guess would use.
const LEXICON: LexiconEntry[] = [
  { pattern: /\bbeef mince\b/i, name: 'Beef mince', unit: 'g' },
  { pattern: /\bonions?\b/i, name: 'Onion', unit: 'piece' },
  { pattern: /\bgarlic\b/i, name: 'Garlic', unit: 'clove' },
  { pattern: /\b(?:chopped |tinned |canned )?tomatoes?\b/i, name: 'Chopped tomatoes', unit: 'piece' },
  { pattern: /\bstock\b/i, name: 'Stock', unit: 'ml' },
  { pattern: /\bcream\b/i, name: 'Cream', unit: 'ml' },
  { pattern: /\bmilk\b/i, name: 'Milk', unit: 'ml' },
  { pattern: /\bchicken\b/i, name: 'Chicken', unit: 'piece' },
  { pattern: /\b(?:beef|steak)\b/i, name: 'Beef', unit: 'piece' },
  { pattern: /\blamb\b/i, name: 'Lamb', unit: 'piece' },
  { pattern: /\bpork\b/i, name: 'Pork', unit: 'piece' },
  { pattern: /\bprawns?\b/i, name: 'Prawns', unit: 'piece' },
  { pattern: /\bsalmon\b/i, name: 'Salmon', unit: 'piece' },
  { pattern: /\bmushrooms?\b/i, name: 'Mushrooms', unit: 'g' },
  { pattern: /\bspinach\b/i, name: 'Spinach', unit: 'piece' },
  { pattern: /\brice\b/i, name: 'Rice', unit: 'g' },
  { pattern: /\bcheese\b/i, name: 'Cheese', unit: 'piece' },
  { pattern: /\bbread\b/i, name: 'Bread', unit: 'piece' },
  { pattern: /\beggs?\b/i, name: 'Egg', unit: 'piece' },
  { pattern: /\bflour\b/i, name: 'Flour', unit: 'piece' },
  { pattern: /\bpotatoes?\b/i, name: 'Potatoes', unit: 'g' },
  { pattern: /\bcarrots?\b/i, name: 'Carrots', unit: 'piece' },
  { pattern: /\bpaprika\b/i, name: 'Paprika', unit: 'tsp' },
  { pattern: /\boregano\b/i, name: 'Oregano', unit: 'piece' },
  { pattern: /\bbutter\b/i, name: 'Butter', unit: 'piece', skipInProse: true },
  { pattern: /\boil\b/i, name: 'Olive oil', unit: 'tbsp', skipInProse: true },
  { pattern: /\bwater\b/i, name: 'Water', unit: 'ml', skipInProse: true },
  { pattern: /\bsalt\b/i, name: 'Salt', unit: 'to_taste', skipInProse: true },
  { pattern: /\bpepper\b/i, name: 'Black pepper', unit: 'to_taste', skipInProse: true },
];

// Units people write and the unit the shared enum can hold for them.
const UNIT_WORDS: Record<string, Unit> = {
  g: 'g',
  gram: 'g',
  grams: 'g',
  kg: 'g',
  kilo: 'g',
  kilos: 'g',
  kilogram: 'g',
  kilograms: 'g',
  ml: 'ml',
  millilitre: 'ml',
  millilitres: 'ml',
  milliliter: 'ml',
  milliliters: 'ml',
  l: 'ml',
  litre: 'ml',
  litres: 'ml',
  liter: 'ml',
  liters: 'ml',
  tsp: 'tsp',
  teaspoon: 'tsp',
  teaspoons: 'tsp',
  tbsp: 'tbsp',
  tablespoon: 'tbsp',
  tablespoons: 'tbsp',
  clove: 'clove',
  cloves: 'clove',
  pinch: 'pinch',
  pinches: 'pinch',
  piece: 'piece',
  pieces: 'piece',
  tin: 'piece',
  tins: 'piece',
  can: 'piece',
  cans: 'piece',
  jar: 'piece',
  jars: 'piece',
  pack: 'piece',
  packs: 'piece',
  packet: 'piece',
  packets: 'piece',
  stick: 'piece',
  sticks: 'piece',
  bulb: 'piece',
  bulbs: 'piece',
  slice: 'piece',
  slices: 'piece',
  sprig: 'piece',
  sprigs: 'piece',
  bunch: 'piece',
  bunches: 'piece',
  handful: 'piece',
  handfuls: 'piece',
  cup: 'piece',
  cups: 'piece',
  pint: 'ml',
  pints: 'ml',
  lb: 'g',
  lbs: 'g',
  pound: 'g',
  pounds: 'g',
  oz: 'g',
  ounce: 'g',
  ounces: 'g',
};

const LIQUID_WORDS = /\b(stock|milk|buttermilk|cream|water|wine|oil|juice|passata|tomatoes)\b/i;

const NAME_CANON: Array<[RegExp, string]> = [
  [/^oil$/i, 'Olive oil'],
  [/^olive oil$/i, 'Olive oil'],
  [/^vegetable oil$/i, 'Vegetable oil'],
  [/^sesame oil$/i, 'Sesame oil'],
  [/^goose fat or vegetable oil$/i, 'Goose fat'],
  [/^(tinned |canned )?(chopped )?tomatoes$/i, 'Chopped tomatoes'],
  [/^ground beef$/i, 'Beef mince'],
  [/^beef mince$/i, 'Beef mince'],
];

const NAME_PREFIX_STRIP = /^(raw|grated|stale|finely|thinly|fresh)\s+/i;
const NOTE_LINE = /^(make-ahead|make ahead|tip|note|variation|to serve|serving suggestion)\s*:?\s*(.*)$/i;
const SAFETY_NOTE_CUE = /\b(?:thermometer|internal temperature|temperature check|food safety|cross[- ]?contaminat\w*|cooked through|cook(?:ed)? (?:all the way )?through|piping hot|hot all the way through|no pink|until opaque|opaque all the way|flakes? easily|clear juices|juices? run clear|run clear|raw (?:chicken|meat|beef|pork|lamb|fish|prawns?|eggs?)|wash (?:your )?hands|hands and boards?|separate boards?|refrigerat\w*|cool quickly|reheat)\b|\b\d{2,3}\s*(?:°\s*[CF]|degrees?\s*[CF]|[CF]\b)/i;
const SECONDARY_DURATION_CONTEXT = /\b(?:rest(?:ing|ed)?|stand(?:ing)?|cool(?:ing)?|stir(?:ring)?|turn(?:ing)?|baste|basting|marinat(?:e|ing)|soak(?:ing)?)\b[^.;]*$/i;
const INGREDIENT_HEADING = /^(ingredients?|shopping list)\s*:?$/i;
const METHOD_HEADING = /^(method|instructions?|directions?|steps)\s*:?$/i;
const INLINE_METHOD = /^(?:method|instructions?|directions?|steps|cooking instructions?)\s*:\s*(.+)$/i;
const DISH_HINT = /^for (?:the|my|our|a)?\s*([a-z][a-z\s-]*)$/i;
const LEADING_PUNCTUATION = /^[^a-z0-9]+/i;

interface Duration {
  index: number;
  end: number;
  seconds: number;
}

interface ClauseTime {
  seconds: number;
  context: string;
}

interface RawIngredient {
  name: string;
  quantity: number | null;
  unit: Unit;
  estimated: boolean;
}

function wordValue(token: string): number | null {
  const key = token.trim().toLowerCase();
  if (key === '') return null;
  if (/^\d+(?:\.\d+)?$/.test(key)) return Number(key);
  if (key in NUMBER_WORDS) return NUMBER_WORDS[key]!;
  return null;
}

function normaliseWordedTimes(text: string): string {
  return text
    .replace(/\ban?\s+hour\s+and\s+a\s+quarter\b/gi, '75 minutes')
    .replace(/\ban?\s+hour\s+and\s+a\s+half\b/gi, '90 minutes')
    .replace(/\bquarter\s+of\s+an?\s+hour\b/gi, '15 minutes')
    .replace(/\bhalf\s+an?\s+hour\b/gi, '30 minutes');
}

function findDurations(input: string): Duration[] {
  const text = normaliseWordedTimes(input);
  const found: Duration[] = [];
  const pattern = new RegExp(`\\b(${NUMBER_TOKEN})\\s*(hours?|hrs?|minutes?|mins?|seconds?|secs?)\\b`, 'gi');
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const value = wordValue(match[1]!);
    if (value === null) continue;
    const unitText = match[2]!.toLowerCase();
    const per = unitText.startsWith('h') ? 3600 : unitText.startsWith('m') ? 60 : 1;
    const seconds = Math.round(value * per);
    if (seconds <= 0) continue;
    found.push({ index: match.index, end: match.index + match[0].length, seconds });
  }
  // "1 hr 20 mins" and "3 hours 30 minutes" are one duration.
  const merged: Duration[] = [];
  for (const item of found) {
    const previous = merged[merged.length - 1];
    if (previous && /^[\s,and]+$/i.test(text.slice(previous.end, item.index))) {
      previous.seconds += item.seconds;
      previous.end = item.end;
    } else {
      merged.push({ ...item });
    }
  }
  return merged;
}

function hasHoursWord(text: string): boolean {
  return /\bhours?\b|\bhrs?\b/i.test(text);
}

function capitalise(text: string): string {
  if (text.length === 0) return text;
  return text[0]!.toUpperCase() + text.slice(1);
}

function cleanTitle(raw: string): string {
  let title = raw.trim();
  title = title.replace(/^(?:ok(?:ay)?|so|yeah|hi|hey|update)[,\s]+/i, '');
  title = title.replace(/^(?:ok(?:ay)?|so|yeah)[,\s]+/i, '');
  title = title.replace(/\([^)]*\)/g, ' ');
  const dashSplit = /\s+[-]\s+(.+)$/.exec(title);
  if (dashSplit && /[a-z]/i.test(dashSplit[1]!)) {
    const head = title.slice(0, dashSplit.index).trim();
    if (head.length > 0) title = head;
  }
  title = title.replace(/\.+$/, '').trim();
  title = title.replace(/\s*[-,;:]\s*$/, '').trim();
  title = title.replace(/\s+/g, ' ');
  return capitalise(title);
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length;
}

function startsWithCookVerb(line: string): boolean {
  const first = line.replace(/^[-*\u2022]\s*/, '').split(/\s+/)[0] ?? '';
  return COOK_VERBS.has(first.toLowerCase().replace(/[^a-z]/g, ''));
}

function isNumberedStep(line: string): boolean {
  return /^\d+[.)]\s+\S/.test(line);
}

function hasAmountPattern(line: string): boolean {
  return new RegExp(
    `^(?:\\.\\.\\.)?\\s*(?:(?:${NUMBER_TOKEN}|\\d+\\s*/\\s*\\d+)(?:\\s*[a-zA-Z]+)?\\b|handful|pinch|splash|little|couple|some|few)\\b`,
    'i',
  ).test(line.trim());
}

function slugify(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug.length > 0 ? slug.slice(0, 40) : 'dish';
}

function defaultUnitFor(name: string): Unit {
  for (const entry of LEXICON) {
    if (entry.pattern.test(name)) return entry.unit;
  }
  return 'piece';
}

function readNumber(token: string): number | null {
  const cleaned = token.trim();
  const first = cleaned.split(/\s*[-\u2013]\s*/)[0]!.trim();
  if (first.includes('/')) {
    const [a, b] = first.split('/').map((part) => Number(part.trim()));
    if (a === undefined || b === undefined || !Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
    return a / b;
  }
  return wordValue(first);
}

const NUMBER_EXPR = new RegExp(`^(?:${NUMBER_TOKEN}|\\d+\\s*/\\s*\\d+)(?:\\s*-\\s*(?:${NUMBER_TOKEN}|\\d+\\s*/\\s*\\d+))?$`, 'i');

interface ParsedAmount {
  quantity: number | null;
  unit: Unit;
  estimated: boolean;
  rest: string;
}

function parseAmount(rawPiece: string): ParsedAmount | null {
  let piece = rawPiece.trim().replace(/\.$/, '').trim();
  piece = piece.replace(/^(about|roughly|approximately|approx\.?)\s+/i, '').trim();
  let unreadable = false;
  if (piece.startsWith('...')) {
    unreadable = true;
    piece = piece.replace(/^\.\.\.\s*/, '').trim();
  }
  // Weight or vague amount written in brackets: "8 chicken thighs (about 1.2 kg)".
  let bracketText: string | null = null;
  const bracket = /\(([^)]*)\)/.exec(piece);
  if (bracket) {
    bracketText = bracket[1]!.trim();
    piece = (piece.slice(0, bracket.index) + ' ' + piece.slice(bracket.index + bracket[0].length)).trim();
  }
  piece = piece.replace(/^plus\s+/i, '').replace(/\s+/g, ' ').trim();
  if (piece === '') return null;

  const tokens = piece.split(/\s+/);
  let quantity: number | null = null;
  let unitWord: string | null = null;
  let index = 0;
  let vague = false;

  const first = tokens[0]!;
  const firstLower = first.toLowerCase();
  const second = (tokens[1] ?? '').toLowerCase();
  if (firstLower === 'a' || firstLower === 'an') {
    if (['good', 'little', 'big', 'few', 'splash', 'couple', 'handful', 'some'].includes(second)) {
      vague = true;
      index = 1;
    } else if (second in UNIT_WORDS || second === 'of') {
      quantity = 1;
      index = 1;
    } else {
      vague = true;
      index = 1;
    }
  } else if (NUMBER_EXPR.test(first) && readNumber(first) !== null) {
    quantity = readNumber(first);
    index = 1;
    // Mixed numbers: "1 1/2 tbsp salt".
    if (/^\d+$/.test(first) && tokens[1] && /^\d+\s*\/\s*\d+$/.test(tokens[1])) {
      const fraction = readNumber(tokens[1]);
      if (fraction !== null) {
        quantity = quantity! + fraction;
        index = 2;
      }
    }
  } else if (/^(handful|couple|some|splash|little|few)$/i.test(firstLower)) {
    vague = true;
    index = 1;
  } else {
    // Attached amounts: "400g tomatoes", "500ml stock", "1/2tsp salt".
    const attached = /^((?:\d+(?:\.\d+)?|\d+\s*\/\s*\d+))([a-zA-Z]+)$/.exec(first);
    if (attached && attached[2]!.toLowerCase() in UNIT_WORDS) {
      const value = readNumber(attached[1]!);
      if (value !== null) {
        quantity = value;
        unitWord = attached[2]!.toLowerCase();
        index = 1;
      }
    }
  }

  // Skip filler between an amount and a unit: "a good handful of", "2 big".
  while (
    index < tokens.length &&
    /^(good|big|small|large|heaped|level|heaping|of|handful|splash|little|couple|some)$/i.test(tokens[index]!)
  ) {
    index += 1;
  }
  if (index < tokens.length && unitWord === null) {
    const candidate = tokens[index]!.toLowerCase().replace(/[^a-z]/g, '');
    if (candidate in UNIT_WORDS) {
      unitWord = candidate;
      index += 1;
      if ((tokens[index] ?? '').toLowerCase() === 'of') index += 1;
    }
  }
  const rest = tokens.slice(index).join(' ').trim();
  if (rest === '' && unitWord === null && quantity === null && !vague) return null;

  // A bracketed weight or vague amount: "8 chicken thighs (about 1.2 kg)",
  // "beef mince (a big pack)".
  if (bracketText && !vague) {
    const inner = parseAmount(bracketText);
    if (inner && inner.quantity !== null && inner.unit !== 'piece') {
      return { ...inner, rest: rest === '' ? inner.rest : rest };
    }
    if (quantity === null) {
      if (inner && inner.quantity !== null) {
        return { ...inner, rest: rest === '' ? inner.rest : rest };
      }
      if (/pack|handful|splash|little|couple|some/i.test(bracketText)) vague = true;
    }
  }

  let unit: Unit = unitWord ? UNIT_WORDS[unitWord]! : 'piece';
  let estimated = vague || unreadable;
  const isLiquid = LIQUID_WORDS.test(rest);

  if (quantity === null && unitWord && !vague) estimated = true;

  if (unitWord) {
    const lower = unitWord;
    if (lower === 'kg' || lower === 'kilo' || lower === 'kilos' || lower === 'kilogram' || lower === 'kilograms') {
      if (quantity !== null) quantity = quantity * 1000;
    } else if (lower === 'l' || lower === 'litre' || lower === 'litres' || lower === 'liter' || lower === 'liters') {
      if (quantity !== null) quantity = quantity * 1000;
    } else if (lower === 'pint' || lower === 'pints') {
      if (quantity !== null) quantity = quantity * 568;
      estimated = true;
    } else if (lower === 'lb' || lower === 'lbs' || lower === 'pound' || lower === 'pounds') {
      if (quantity !== null) quantity = quantity * 450;
      estimated = true;
    } else if (lower === 'oz' || lower === 'ounce' || lower === 'ounces') {
      if (quantity !== null) quantity = quantity * 28;
      estimated = true;
    } else if (lower === 'cup' || lower === 'cups') {
      if (isLiquid) {
        if (quantity !== null) quantity = quantity * 240;
        unit = 'ml';
      } else {
        quantity = null;
      }
      estimated = true;
    } else if (lower === 'sprig' || lower === 'sprigs' || lower === 'bunch' || lower === 'bunches') {
      estimated = true;
    } else if (lower === 'handful' || lower === 'handfuls') {
      quantity = null;
      unit = 'piece';
      estimated = true;
    }
  }

  if (quantity === null && !unitWord && !vague && !unreadable) {
    // Bare item: "oregano", "salt".
    const bare = rest.toLowerCase();
    if (/^(salt|pepper|salt and pepper)$/.test(bare)) {
      return { quantity: null, unit: 'to_taste', estimated: false, rest };
    }
  }

  if (quantity !== null && (!Number.isFinite(quantity) || quantity <= 0)) quantity = null;
  if (quantity === null && unit !== 'to_taste') estimated = true;

  return { quantity, unit, estimated, rest };
}

function canonicalName(raw: string): string | null {
  let name = raw.replace(/^of\s+/i, '').trim();
  name = name.replace(/\s+from a (jar|tin|pack|packet|bottle|tub)$/i, '');
  name = name.replace(/,\s*(crushed|cubed|chopped|sliced|diced|minced|grated|shredded|torn|halved|quartered).*$/i, '');
  name = name.replace(/\s*[-]\s*(chopped|sliced|diced|minced|cubed).*$/i, '');
  const corrected = /^(.*\?)\s*no\s*[-]\s*(.+)$/i.exec(name);
  if (corrected) name = corrected[2]!;
  name = name.replace(LEADING_PUNCTUATION, '').trim();
  name = name.replace(NAME_PREFIX_STRIP, '').trim();
  if (name === '' || /^(and|or)$/i.test(name)) return null;
  for (const [pattern, canonical] of NAME_CANON) {
    if (pattern.test(name)) return canonical;
  }
  return capitalise(name);
}

function mergeIngredients(items: Ingredient[]): Ingredient[] {
  const out: Ingredient[] = [];
  for (const item of items) {
    const existing = out.find(
      (other) => other.name.toLowerCase() === item.name.toLowerCase() && other.unit === item.unit,
    );
    if (!existing) {
      out.push(item);
      continue;
    }
    if (existing.quantity !== null && item.quantity !== null) {
      existing.quantity = Math.round((existing.quantity + item.quantity) * 1000) / 1000;
      existing.estimated = existing.estimated || item.estimated;
    } else {
      existing.quantity = null;
      existing.estimated = true;
    }
  }
  return out;
}

function parseIngredientPiece(piece: string, previous: RawIngredient | null): RawIngredient | null {
  const amount = parseAmount(piece);
  if (!amount) return null;
  const nameText = amount.rest;
  if (previous && amount.quantity !== null && (nameText === '' || /^for\b/i.test(nameText))) {
    return { name: previous.name, quantity: amount.quantity, unit: amount.unit, estimated: amount.estimated };
  }
  if (nameText === '' || /^(and|or)$/i.test(nameText)) return null;
  const name = canonicalName(nameText);
  if (!name) return null;

  let quantity = amount.quantity;
  let unit = amount.unit;
  let estimated = amount.estimated;

  if (quantity === null && unit === 'piece' && !/^(salt|pepper)$/i.test(name)) {
    // A bare ingredient takes its natural unit from what it is.
    const natural = defaultUnitFor(name);
    if (natural !== 'to_taste') unit = natural;
  }
  if (quantity === null && unit !== 'to_taste') estimated = true;
  if (unit === 'to_taste') quantity = null;
  return { name, quantity, unit, estimated };
}

function parseIngredientLine(line: string): RawIngredient[] {
  let text = line.replace(/^[-*\u2022]\s+/, '').trim();
  text = text.replace(/[,;]?\s*(?:serves|feeds)\s+\w+.*$/i, '').trim();
  text = text.replace(/,?\s*makes\s+\d+.*$/i, '').trim();
  text = text.replace(/\.$/, '').trim();
  if (text === '') return [];

  // "stale bread soaked in milk" is two ingredients on one line.
  const soaked = /^(.+?)\s+soaked in\s+(.+)$/i.exec(text);
  if (soaked) return [...parseIngredientLine(soaked[1]!), ...parseIngredientLine(soaked[2]!)];

  // "grated cheese - couple of handfuls": the name is before the dash, the amount after.
  const dashAmount = /^(.+?)\s+[-]\s+((?:a |an )?(?:couple|handful|splash|little|some|few)\b.*)$/i.exec(text);
  if (dashAmount) {
    const amount = parseAmount(dashAmount[2]!);
    const name = canonicalName(dashAmount[1]!);
    if (amount && name) {
      const natural = defaultUnitFor(name);
      const unit = amount.unit === 'piece' && natural !== 'to_taste' ? natural : amount.unit;
      return [{ name, quantity: amount.quantity, unit, estimated: true }];
    }
  }

  const amountMatches = (text.match(new RegExp(`(?:^|,\\s*)(?:${NUMBER_TOKEN})\\b`, 'gi')) ?? []).length;
  if (amountMatches >= 2 || (amountMatches >= 1 && text.includes(',') && /\d/.test(text))) {
    // An inline comma list: "2 tbsp chilli flakes, 4 tbsp oil, salt".
    const parts = text.split(/,\s*/);
    const results: RawIngredient[] = [];
    let previous: RawIngredient | null = null;
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed === '') continue;
      const isSeasoning = /^(salt|pepper)$/i.test(trimmed);
      const startsWithAmount = hasAmountPattern(trimmed) || /^plus\b/i.test(trimmed);
      if (!startsWithAmount && !isSeasoning) {
        // A descriptor for the ingredient before it ("crushed", "cubed"): it adds nothing.
        continue;
      }
      const parsed = parseIngredientPiece(trimmed, previous);
      if (parsed) {
        results.push(parsed);
        previous = parsed;
      }
    }
    return results;
  }

  // A line that is only bare item names: "oregano, salt, pepper".
  if (!hasAmountPattern(text) && text.includes(',')) {
    const first = text.split(',')[0]!.trim();
    if (/^(salt|pepper)$/i.test(first)) {
      return [{ name: 'Salt', quantity: null, unit: 'to_taste', estimated: false }];
    }
    const one = parseIngredientPiece(first, null);
    return one ? [one] : [];
  }

  // "salt and pepper to taste" is one seasoning line.
  if (!hasAmountPattern(text) && /\band\b/i.test(text) && /to taste/i.test(text)) {
    const first = text.split(/\band\b/i)[0]!.trim();
    const one = parseIngredientPiece(first, null);
    return one ? [one] : [];
  }

  const parsed = parseIngredientPiece(text, null);
  return parsed ? [parsed] : [];
}

function scanProseForIngredients(text: string): RawIngredient[] {
  const hits: Array<{ index: number; name: string; unit: Unit }> = [];
  for (const entry of LEXICON) {
    if (entry.skipInProse) continue;
    const flags = entry.pattern.flags.includes('g') ? entry.pattern.flags : entry.pattern.flags + 'g';
    const pattern = new RegExp(entry.pattern.source, flags);
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      hits.push({ index: match.index, name: entry.name, unit: entry.unit });
      if (match[0].length === 0) break;
    }
  }
  hits.sort((a, b) => a.index - b.index);
  const out: RawIngredient[] = [];
  for (const hit of hits) {
    if (out.some((item) => item.name === hit.name)) continue;
    out.push({ name: hit.name, quantity: null, unit: hit.unit, estimated: true });
  }
  return out;
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function splitStepSentence(sentence: string): string[] {
  // Keep sequential timed actions separate so each preserves its stated duration,
  // but keep a repeated action ("bake again") as one step so two primaries stay undecided.
  const thenIndex = sentence.search(/,\s*then\s+/i);
  if (thenIndex > 0) {
    const head = sentence.slice(0, thenIndex).trim();
    const tail = sentence.slice(thenIndex).replace(/^,\s*then\s+/i, '').trim();
    const shortHead = !head.includes(',') && head.length <= 32;
    const headVerb = head.match(/^[A-Za-z]+/)?.[0]?.toLowerCase() ?? '';
    const tailVerb = tail.match(/^[A-Za-z]+/)?.[0]?.toLowerCase() ?? '';
    const continuation = /\b(?:again|another)\b/i.test(tail) || (headVerb !== '' && headVerb === tailVerb);
    const timedActions = !continuation && findDurations(head).length > 0 && findDurations(tail).length > 0;
    if (tail && (shortHead || timedActions)) return [head, tail];
  }
  return [sentence];
}

function sentenceIsMetadata(sentence: string): boolean {
  const text = sentence.trim();
  if (/^(?:serves|feeds|makes)\b/i.test(text)) return true;
  return (
    /^(?:prep|cook|takes?|ready in|total)\b/i.test(text) &&
    /^[a-z]+\s*:?\s*\d/i.test(text)
  );
}

function durationIsSecondary(text: string, duration: Duration): boolean {
  const prefix = text.slice(0, duration.index);
  let clauseStart = 0;
  const delimiter = /[.,;]|\bthen\b|\band then\b/gi;
  let match: RegExpExecArray | null;
  while ((match = delimiter.exec(prefix)) !== null) {
    clauseStart = match.index + match[0].length;
  }
  return SECONDARY_DURATION_CONTEXT.test(prefix.slice(clauseStart));
}

function extractStepTimer(text: string): number | undefined {
  const normalised = normaliseWordedTimes(text);
  const durations = findDurations(normalised);
  if (durations.length === 0) return undefined;
  const primary = durations.filter((duration) => !durationIsSecondary(normalised, duration));
  if (primary.length === 1) {
    const seconds = primary[0]!.seconds;
    return seconds >= 1 ? seconds : undefined;
  }
  if (primary.length > 1) return undefined;
  if (durations.length === 1) {
    const seconds = durations[0]!.seconds;
    return seconds >= 1 ? seconds : undefined;
  }
  return undefined;
}

function deriveSafetyNote(text: string): string | undefined {
  const trimmed = text.trim();
  return trimmed !== '' && SAFETY_NOTE_CUE.test(trimmed) ? trimmed : undefined;
}

function sentenceIsJunk(sentence: string): boolean {
  return JUNK_PATTERNS.some((pattern) => pattern.test(sentence.trim()));
}

function looksLikeProseInstruction(sentence: string): boolean {
  if (COOK_VERB_PROSE.test(sentence)) return true;
  if (!startsWithCookVerb(sentence)) return false;
  const text = sentence.trim();
  if (/^(?:let\s+me\s+know|see\s+you|looking\s+forward|shall\s+we|hi!?|hey\b|thanks?\b)/i.test(text)) {
    return false;
  }
  return wordCount(text) >= 2;
}

export function parseRecipeText(sourceText: string, options: ParseOptions = {}): RecipeDraft {
  return parseRecipeTextDetailed(sourceText, options).draft;
}

export function parseRecipeTextDetailed(sourceText: string, options: ParseOptions = {}): ParsedImport {
  const rawLines = sourceText.split(/\r?\n/).map((line) => line.replace(/[\u2013\u2014]/g, '-').trim());

  const lines: string[] = [];
  let afterMessages = false;
  for (const raw of rawLines) {
    if (raw === '') continue;
    if (/^comments\s*\(\d+\)/i.test(raw) || /^you might also like\b/i.test(raw)) break;
    if (JUNK_PATTERNS.some((pattern) => pattern.test(raw))) {
      afterMessages = /^messages$/i.test(raw);
      continue;
    }
    if (NAV_LINE.test(raw) || BREADCRUMB.test(raw)) continue;
    if (afterMessages) {
      afterMessages = false;
      if (/^[A-Za-z][\w'-]*$/.test(raw)) continue; // sender name under "Messages"
    }
    lines.push(raw);
  }

  const joined = lines.join('\n');
  let servings: number | null = null;
  const servesMatch = new RegExp(`\\b(?:serves|feeds)\\s+(${NUMBER_TOKEN})\\b`, 'i').exec(joined);
  if (servesMatch) servings = wordValue(servesMatch[1]!);
  let minutes: number | null = null;
  let componentMinutes: number | null = null;
  const clauses: ClauseTime[] = [];

  const titleCandidates: string[] = [];
  const ingredientLines: string[] = [];
  const methodLines: string[] = [];
  const proseLines: string[] = [];
  const noteLines: string[] = [];
  let dishHint: string | null = null;
  let metadataSeen = false;
  let contentSeen = false;
  let state: 'front' | 'ingredients' | 'method' = 'front';

  const noteMetadata = (line: string, forceTime = false): boolean => {
    const text = line.trim();
    const startsWithMeta =
      /^(?:serves|feeds|makes|prep|takes?|ready in|total)\b/i.test(text) || /^cook(?:ing)?\s+\d/i.test(text);
    const isMeta =
      startsWithMeta ||
      (wordCount(text) <= 12 &&
        /\b(serves|feeds|makes|prep|cook|mins?|minutes?|hours?|takes|ready in|stars)\b/i.test(text) &&
        (forceTime || !hasAmountPattern(text)) &&
        !COOK_VERB_PROSE.test(text) &&
        !startsWithCookVerb(text));
    if (!isMeta) return false;

    const durations = findDurations(text);
    const isClauseLine = /\bplus\b/i.test(text) && /(oven|rest|chill|fridge|marinate|marinade|soak)/i.test(text);
    if (isClauseLine) {
      for (const duration of durations) {
        const after = text.slice(duration.end);
        const stop = after.search(/[.,;]/);
        const context = (stop >= 0 ? after.slice(0, stop) : after).trim();
        clauses.push({ seconds: duration.seconds, context });
      }
    } else if (durations.length > 0) {
      const minutesOnLine = Math.round(
        durations.reduce((sum, d) => sum + d.seconds, 0) / 60,
      );
      const lower = text.toLowerCase();
      const saysTotal = /\b(total|ready in|takes?)\b/i.test(lower);
      const saysComponent = !saysTotal && /\b(prep|cook(?:ing)?)\b/i.test(lower);
      if (saysComponent) {
        componentMinutes = (componentMinutes ?? 0) + minutesOnLine;
      } else {
        minutes = (minutes ?? 0) + minutesOnLine;
      }
    }

    // Anything left after removing the metadata words can still be the dish name
    // ("Mum's meatballs - feeds 4").
    let remainder = text;
    remainder = remainder.replace(new RegExp(`\\b(?:serves|feeds)\\s+(?:${NUMBER_TOKEN})\\b(?:\\s+generously)?`, 'gi'), ' ');
    remainder = remainder.replace(/\bmakes\s+\d+\b/gi, ' ');
    for (const duration of durations) {
      remainder = remainder.replace(
        new RegExp(`(?:${NUMBER_TOKEN})\\s*(?:hours?|hrs?|minutes?|mins?|seconds?|secs?)\\b`, 'gi'),
        ' ',
      );
    }
    remainder = remainder
      .replace(/\b(prep|cook|takes?|ready in|total(?:\s+time)?|time|generously|about|roughly|by|stars?|ratings?|mins?|minutes?|hours?)\b/gi, ' ')
      .replace(/\(?\d[\d.,]*\)?/g, ' ')
      .replace(/[|.,;:()!\u2022]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (remainder.length > 1 && !/^by\b/i.test(text) && wordCount(remainder) <= 8 && !text.includes('.')) {
      if (!metadataSeen) titleCandidates.push(remainder);
    }
    metadataSeen = true;
    return true;
  };

  for (const line of lines) {
    let text = line;
    if (/^[-*\u2022]\s+/.test(text)) text = text.replace(/^[-*\u2022]\s+/, '').trim();

    const note = NOTE_LINE.exec(text);
    if (note) {
      const body = (note[2] ?? '').trim();
      if (body !== '') noteLines.push(body);
      continue;
    }
    if (INGREDIENT_HEADING.test(text)) {
      state = 'ingredients';
      metadataSeen = true;
      continue;
    }
    if (METHOD_HEADING.test(text)) {
      state = 'method';
      metadataSeen = true;
      contentSeen = true;
      continue;
    }
    const inlineMethod = INLINE_METHOD.exec(text);
    if (inlineMethod) {
      state = 'method';
      metadataSeen = true;
      contentSeen = true;
      methodLines.push(inlineMethod[1]!);
      continue;
    }
    const hint = DISH_HINT.exec(text);
    if (hint) {
      // "For the rub", "For the soup": a section heading, or the dish's own name when there
      // is no title above it.
      if (!contentSeen && titleCandidates.length === 0) dishHint = hint[1]!.trim().toLowerCase();
      state = 'ingredients';
      metadataSeen = true;
      continue;
    }

    // A caption: several sentences on one line, the first of which names the dish.
    const startsWithMetaWord = /^(?:serves|feeds|makes|prep|takes?|ready in|total)\b/i.test(text);
    if (!metadataSeen && !startsWithMetaWord && !hasAmountPattern(text) && /\.\s+[A-Z]/.test(text)) {
      const sentences = splitSentences(text);
      const first = sentences[0]!;
      if (wordCount(first) <= 9 && !/[?!]$/.test(first)) {
        titleCandidates.push(first);
        metadataSeen = true;
        for (const rest of sentences.slice(1)) {
          if (noteMetadata(rest, true)) continue;
          if (sentenceIsJunk(rest)) continue;
          proseLines.push(rest);
        }
        continue;
      }
    }

    // A message line that carries a name and a list: "ok so chilli oil noodles: 2 tbsp chilli flakes, ...".
    const colon = /^(.+?):\s*(.+)$/.exec(text);
    if (colon && hasAmountPattern(colon[2]!) && /\d/.test(colon[2]!) && titleCandidates.length === 0) {
      titleCandidates.push(colon[1]!);
      metadataSeen = true;
      contentSeen = true;
      ingredientLines.push(colon[2]!);
      state = 'ingredients';
      continue;
    }

    if (!hasAmountPattern(text) && noteMetadata(text)) continue;

    if (!contentSeen && !metadataSeen && !hasAmountPattern(text) && !isNumberedStep(text)) {
      const endsSentence = /[.!?]$/.test(text);
      if (!endsSentence && wordCount(text) <= 12 && text.length <= 80) {
        titleCandidates.push(text);
        continue;
      }
    }

    if (isNumberedStep(text) || (startsWithCookVerb(text) && (state !== 'ingredients' || /[.!?]$/.test(text) || wordCount(text) > 6))) {
      state = 'method';
      metadataSeen = true;
      contentSeen = true;
      methodLines.push(text);
      continue;
    }

    if (hasAmountPattern(text)) {
      state = 'ingredients';
      metadataSeen = true;
      contentSeen = true;
      ingredientLines.push(text);
      continue;
    }

    if (state === 'method') {
      contentSeen = true;
      methodLines.push(text);
      continue;
    }

    if (wordCount(text) <= 10 && !/[.!?]$/.test(text)) {
      state = 'ingredients';
      metadataSeen = true;
      contentSeen = true;
      ingredientLines.push(text);
      continue;
    }

    contentSeen = true;
    proseLines.push(text);
  }

  // --- title ---
  let title = '';
  for (let i = titleCandidates.length - 1; i >= 0; i -= 1) {
    const candidate = cleanTitle(titleCandidates[i]!);
    if (candidate.length > 0) {
      title = candidate;
      break;
    }
  }

  // --- ingredients ---
  const rawIngredients: RawIngredient[] = [];
  for (const line of ingredientLines) {
    for (const piece of parseIngredientLine(line)) rawIngredients.push(piece);
  }
  if (rawIngredients.length === 0) {
    const proseText = [...methodLines, ...proseLines, ...(methodLines.length === 0 ? [title] : [])].join(' ');
    rawIngredients.push(...scanProseForIngredients(proseText));
  }

  if (title === '' && dishHint) {
    const grams = rawIngredients
      .filter((item): item is RawIngredient & { quantity: number } => item.unit === 'g' && item.quantity !== null)
      .sort((a, b) => b.quantity - a.quantity);
    const head = grams[0]?.name ?? rawIngredients.find((i) => !/oil|salt|pepper|water|stock/i.test(i.name))?.name;
    if (head) title = `${head} ${dishHint}`.trim();
  }
  if (title === '') title = 'Untitled dish';

  // --- steps ---
  const stepTexts: string[] = [];
  for (const line of methodLines) {
    const unnumbered = line
      .replace(/^\d+[.)]\s+/, '')
      .replace(/\s+\d+[.)]\s+(?=[A-Z])/g, ' ');
    for (const sentence of splitSentences(unnumbered)) {
      if (sentenceIsMetadata(sentence)) continue;
      if (sentenceIsJunk(sentence)) continue;
      for (const part of splitStepSentence(sentence)) {
        const trimmed = part.trim();
        if (trimmed.length > 1) stepTexts.push(trimmed);
      }
    }
  }

  if (stepTexts.length === 0) {
    for (const line of proseLines) {
      for (const sentence of splitSentences(line)) {
        if (looksLikeProseInstruction(sentence)) stepTexts.push(sentence.trim());
      }
    }
  }
  if (stepTexts.length === 0 && rawIngredients.length === 0) {
    throw new ImportError('importUnreadable');
  }
  const stepsFromSource = stepTexts.length > 0;
  if (!stepsFromSource) stepTexts.push('Check the recipe and fill in the steps.');

  const slug = slugify(title);
  const steps: Step[] = stepTexts.map((text, index) => {
    const step: Step = { id: `step_${slug}_${index + 1}`, text };
    if (stepsFromSource) {
      const timer = extractStepTimer(text);
      if (timer !== undefined) step.timerSeconds = timer;
      const safety = deriveSafetyNote(text);
      if (safety) step.safetyNote = safety;
    }
    return step;
  });

  // Tip and Note lines are part of the recipe source, not page furniture. Safety guidance and
  // temperatures are kept in a safetyNote; other tips remain with the last step's why field.
  if (noteLines.length > 0) {
    const target = steps[steps.length - 1] ?? steps[0];
    if (target) {
      for (const note of noteLines) {
        if (SAFETY_NOTE_CUE.test(note)) {
          target.safetyNote = target.safetyNote ? `${target.safetyNote} ${note}` : note;
        } else {
          target.why = target.why ? `${target.why} ${note}` : note;
        }
      }
    }
  }

  // Prose time clauses ("an hour and a quarter in the oven, plus 20 minutes resting").
  for (const clause of clauses) {
    let target: Step | undefined;
    if (/rest/i.test(clause.context)) target = steps.find((s) => /\brest(ing)?\b/i.test(s.text));
    else if (/oven/i.test(clause.context)) target = steps.find((s) => /\b(roast|bake|oven)\b/i.test(s.text));
    if (!target) target = steps.find((s) => s.timerSeconds === undefined);
    if (target && target.timerSeconds === undefined) target.timerSeconds = clause.seconds;
  }

  // --- minutes and servings ---
  // Read through a cast: these are set inside noteMetadata, which TypeScript's control flow
  // analysis does not follow.
  const statedMinutes = (minutes ?? componentMinutes) as number | null;
  const statedServings = servings as number | null;
  let minutesStated = false;
  let totalMinutes: number;
  if (statedMinutes === null) {
    const timers = steps
      .map((s) => s.timerSeconds)
      .filter((value): value is number => typeof value === 'number');
    if (timers.length > 0) {
      totalMinutes = 10 + Math.round(timers.reduce((sum, value) => sum + value, 0) / 60);
    } else if (hasHoursWord(joined)) {
      totalMinutes = 120;
    } else {
      totalMinutes = 30;
    }
  } else {
    minutesStated = true;
    totalMinutes = statedMinutes;
  }
  const finalServings = statedServings !== null ? Math.round(statedServings) : 4;

  // --- assemble ---
  const ingredients: Ingredient[] = mergeIngredients(
    rawIngredients.map((item, index) => ({
      id: `ing_${slug}_${index + 1}`,
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      estimated: item.unit === 'to_taste' ? false : item.estimated,
    })),
  );

  const draft: RecipeDraft = {
    name: title,
    servings: Math.max(1, finalServings),
    minutes: Math.max(1, Math.round(totalMinutes)),
    ingredients,
    steps,
  };
  if (options.sourceUrl) draft.sourceUrl = options.sourceUrl;
  if (options.photoUri) draft.photoUri = options.photoUri;

  return {
    draft,
    meta: { servingsStated: statedServings !== null, minutesStated },
  };
}

/** Arguments for the C3 `create_recipe` RPC, minus the actor and household the server supplies. */
export interface CreateRecipeArgs {
  dish_name: string;
  serving_count: number;
  total_minutes: number;
  ingredient_list: Ingredient[];
  step_list: Step[];
  source: string | null;
  photo: string | null;
}

export function toCreateRecipeArgs(draft: RecipeDraft, photoKey: string | null = null): CreateRecipeArgs {
  return {
    dish_name: draft.name,
    serving_count: draft.servings,
    total_minutes: draft.minutes,
    ingredient_list: draft.ingredients,
    step_list: draft.steps,
    source: draft.sourceUrl ?? null,
    photo: photoKey,
  };
}
