// Runtime checks on incoming data. Everything that crosses into the app or the server
// gets parsed through one of these before anything trusts it.

import {
  API_METHODS,
  LOOK_VERDICTS,
  UNITS,
  type Api,
  type Change,
  type Cook,
  type Dish,
  type DishWithVersion,
  type Ingredient,
  type ListItem,
  type LookAnswer,
  type LookVerdict,
  type Person,
  type Proposal,
  type Step,
  type TonightMode,
  type TonightPick,
  type Unit,
  type Version,
} from './types.ts';

export class ValidationError extends Error {
  readonly problems: string[];

  constructor(problems: string[]) {
    super(`Invalid data:\n- ${problems.join('\n- ')}`);
    this.name = 'ValidationError';
    this.problems = problems;
  }
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; problems: string[] };

type Problems = string[];

// --- field helpers: each pushes a problem and returns null/undefined when the value is bad ---

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function isIsoDate(v: unknown): v is string {
  return typeof v === 'string' && !Number.isNaN(Date.parse(v)) && /^\d{4}-\d{2}-\d{2}/.test(v);
}

function reqString(o: Record<string, unknown>, key: string, path: string, p: Problems): string | null {
  const v = o[key];
  if (!isNonEmptyString(v)) {
    p.push(`${path}.${key}: expected a non-empty string`);
    return null;
  }
  return v;
}

function optString(o: Record<string, unknown>, key: string, path: string, p: Problems): string | undefined {
  const v = o[key];
  if (v === undefined || v === null) return undefined;
  if (!isNonEmptyString(v)) {
    p.push(`${path}.${key}: expected a non-empty string when present`);
    return undefined;
  }
  return v;
}

function reqBoolean(o: Record<string, unknown>, key: string, path: string, p: Problems): boolean | null {
  const v = o[key];
  if (typeof v !== 'boolean') {
    p.push(`${path}.${key}: expected true or false`);
    return null;
  }
  return v;
}

function reqEnum<T extends string>(
  o: Record<string, unknown>,
  key: string,
  path: string,
  p: Problems,
  allowed: readonly T[],
): T | null {
  const v = o[key];
  if (typeof v !== 'string' || !allowed.includes(v as T)) {
    p.push(`${path}.${key}: expected one of ${allowed.join(', ')}`);
    return null;
  }
  return v as T;
}

function reqTimestamp(o: Record<string, unknown>, key: string, path: string, p: Problems): string | null {
  const v = o[key];
  if (!isIsoDate(v)) {
    p.push(`${path}.${key}: expected an ISO 8601 date`);
    return null;
  }
  return v;
}

function optTimestamp(o: Record<string, unknown>, key: string, path: string, p: Problems): string | undefined {
  const v = o[key];
  if (v === undefined || v === null) return undefined;
  if (!isIsoDate(v)) {
    p.push(`${path}.${key}: expected an ISO 8601 date when present`);
    return undefined;
  }
  return v;
}

function reqArray(o: Record<string, unknown>, key: string, path: string, p: Problems): unknown[] | null {
  const v = o[key];
  if (!Array.isArray(v)) {
    p.push(`${path}.${key}: expected a list`);
    return null;
  }
  return v;
}

function reqStringArray(o: Record<string, unknown>, key: string, path: string, p: Problems): string[] | null {
  const v = reqArray(o, key, path, p);
  if (!v) return null;
  const bad = v.findIndex((item) => !isNonEmptyString(item));
  if (bad >= 0) {
    p.push(`${path}.${key}[${bad}]: expected a non-empty string`);
    return null;
  }
  return v as string[];
}

function reqInt(
  o: Record<string, unknown>,
  key: string,
  path: string,
  p: Problems,
  min: number,
): number | null {
  const v = o[key];
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min) {
    p.push(`${path}.${key}: expected a whole number of at least ${min}`);
    return null;
  }
  return v;
}

function optPositiveInt(
  o: Record<string, unknown>,
  key: string,
  path: string,
  p: Problems,
): number | undefined {
  const v = o[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) {
    p.push(`${path}.${key}: expected a whole number of at least 1 when present`);
    return undefined;
  }
  return v;
}

// --- entities ---

function ingredientAt(input: unknown, path: string, p: Problems): Ingredient | null {
  if (!isObject(input)) {
    p.push(`${path}: expected an object`);
    return null;
  }
  const start = p.length;
  const id = reqString(input, 'id', path, p);
  const name = reqString(input, 'name', path, p);
  const unit = reqEnum<Unit>(input, 'unit', path, p, UNITS);
  const estimated = reqBoolean(input, 'estimated', path, p);
  let quantity: number | null = null;
  const q = input.quantity;
  if (q === null) {
    quantity = null;
  } else if (typeof q !== 'number' || !Number.isFinite(q) || q <= 0) {
    p.push(`${path}.quantity: expected a positive number, or null when the amount is unknown`);
  } else {
    quantity = q;
  }
  if (p.length > start) return null;
  return { id: id!, name: name!, quantity, unit: unit!, estimated: estimated! };
}

function stepAt(input: unknown, path: string, p: Problems): Step | null {
  if (!isObject(input)) {
    p.push(`${path}: expected an object`);
    return null;
  }
  const start = p.length;
  const id = reqString(input, 'id', path, p);
  const text = reqString(input, 'text', path, p);
  const why = optString(input, 'why', path, p);
  const lookFor = optString(input, 'lookFor', path, p);
  const safetyNote = optString(input, 'safetyNote', path, p);
  const timerSeconds = optPositiveInt(input, 'timerSeconds', path, p);
  if (p.length > start) return null;
  const step: Step = { id: id!, text: text! };
  if (why !== undefined) step.why = why;
  if (lookFor !== undefined) step.lookFor = lookFor;
  if (safetyNote !== undefined) step.safetyNote = safetyNote;
  if (timerSeconds !== undefined) step.timerSeconds = timerSeconds;
  return step;
}

export function parseIngredient(input: unknown): Ingredient {
  const p: Problems = [];
  const v = ingredientAt(input, 'ingredient', p);
  if (!v) throw new ValidationError(p);
  return v;
}

export function parseStep(input: unknown): Step {
  const p: Problems = [];
  const v = stepAt(input, 'step', p);
  if (!v) throw new ValidationError(p);
  return v;
}

export function parseDish(input: unknown): Dish {
  const p: Problems = [];
  if (!isObject(input)) throw new ValidationError(['dish: expected an object']);
  const start = p.length;
  const id = reqString(input, 'id', 'dish', p);
  const householdId = reqString(input, 'householdId', 'dish', p);
  const name = reqString(input, 'name', 'dish', p);
  const currentVersionId = reqString(input, 'currentVersionId', 'dish', p);
  const photoUrl = optString(input, 'photoUrl', 'dish', p);
  const sourceUrl = optString(input, 'sourceUrl', 'dish', p);
  const lastMadeAt = optTimestamp(input, 'lastMadeAt', 'dish', p);
  const timesMade = reqInt(input, 'timesMade', 'dish', p, 0);
  if (p.length > start) throw new ValidationError(p);
  const dish: Dish = {
    id: id!,
    householdId: householdId!,
    name: name!,
    currentVersionId: currentVersionId!,
    timesMade: timesMade!,
  };
  if (photoUrl !== undefined) dish.photoUrl = photoUrl;
  if (sourceUrl !== undefined) dish.sourceUrl = sourceUrl;
  if (lastMadeAt !== undefined) dish.lastMadeAt = lastMadeAt;
  return dish;
}

export function parseVersion(input: unknown): Version {
  const p: Problems = [];
  if (!isObject(input)) throw new ValidationError(['version: expected an object']);
  const start = p.length;
  const id = reqString(input, 'id', 'version', p);
  const dishId = reqString(input, 'dishId', 'version', p);
  const number = reqInt(input, 'number', 'version', p, 1);
  const servings = reqInt(input, 'servings', 'version', p, 1);
  const minutes = reqInt(input, 'minutes', 'version', p, 1);
  const reason = optString(input, 'reason', 'version', p);
  const createdAt = reqTimestamp(input, 'createdAt', 'version', p);

  const rawIngredients = reqArray(input, 'ingredients', 'version', p);
  let ingredients: Ingredient[] | null = null;
  if (rawIngredients) {
    ingredients = [];
    rawIngredients.forEach((raw, i) => {
      const item = ingredientAt(raw, `version.ingredients[${i}]`, p);
      if (item) ingredients!.push(item);
    });
  }

  const rawSteps = reqArray(input, 'steps', 'version', p);
  const steps: Step[] = [];
  if (rawSteps !== null) {
    rawSteps.forEach((raw, i) => {
      const item = stepAt(raw, `version.steps[${i}]`, p);
      if (item) steps.push(item);
    });
    if (rawSteps.length === 0) p.push('version.steps: expected at least one step');
  }

  if (p.length > start) throw new ValidationError(p);
  const version: Version = {
    id: id!,
    dishId: dishId!,
    number: number!,
    servings: servings!,
    minutes: minutes!,
    ingredients: ingredients!,
    steps,
    createdAt: createdAt!,
  };
  if (reason !== undefined) version.reason = reason;
  return version;
}

function changeValue(
  v: unknown,
  path: string,
  p: Problems,
  nullable: boolean,
): string | number | null | undefined {
  if (v === null && nullable) return null;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') return v;
  p.push(`${path}: expected ${nullable ? 'a string, a number or null' : 'a string or a number'}`);
  return undefined;
}

export function parseChange(input: unknown): Change {
  const p: Problems = [];
  if (!isObject(input)) throw new ValidationError(['change: expected an object']);
  const start = p.length;
  const target = reqEnum(input, 'target', 'change', p, ['ingredient', 'step'] as const);
  const targetId = reqString(input, 'targetId', 'change', p);
  const field = reqEnum(input, 'field', 'change', p, ['quantity', 'timerSeconds', 'text'] as const);
  const from = changeValue(input.from, 'change.from', p, true);
  const to = changeValue(input.to, 'change.to', p, false);
  if (target === 'ingredient' && field && field !== 'quantity') {
    p.push(`change.field: an ingredient change can only change quantity, not ${field}`);
  }
  if (target === 'step' && field === 'quantity') {
    p.push('change.field: a step change can only change timerSeconds or text, not quantity');
  }
  if (target === 'step' && field === 'timerSeconds' && typeof to === 'number' && to < 1) {
    p.push('change.to: a timer must be at least 1 second');
  }
  if (p.length > start) throw new ValidationError(p);
  return {
    target: target!,
    targetId: targetId!,
    field: field!,
    from: from as string | number | null,
    to: to as string | number,
  };
}

export function parseProposal(input: unknown): Proposal {
  const p: Problems = [];
  if (!isObject(input)) throw new ValidationError(['proposal: expected an object']);
  const start = p.length;
  const id = reqString(input, 'id', 'proposal', p);
  const dishId = reqString(input, 'dishId', 'proposal', p);
  const baseVersionId = reqString(input, 'baseVersionId', 'proposal', p);
  const reason = reqString(input, 'reason', 'proposal', p);
  const confidence = reqEnum(input, 'confidence', 'proposal', p, ['high', 'low'] as const);
  const rawChanges = reqArray(input, 'changes', 'proposal', p);
  const changes: Change[] = [];
  if (rawChanges !== null) {
    rawChanges.forEach((raw, i) => {
      try {
        changes.push(parseChange(raw));
      } catch (err) {
        if (err instanceof ValidationError) {
          for (const problem of err.problems) p.push(`proposal.changes[${i}]: ${problem}`);
        } else {
          throw err;
        }
      }
    });
    if (rawChanges.length === 0 && confidence === 'high') {
      p.push('proposal.changes: a high-confidence proposal needs at least one change');
    }
  }
  if (p.length > start) throw new ValidationError(p);
  return {
    id: id!,
    dishId: dishId!,
    baseVersionId: baseVersionId!,
    changes,
    reason: reason!,
    confidence: confidence!,
  };
}

export function parseCook(input: unknown): Cook {
  const p: Problems = [];
  if (!isObject(input)) throw new ValidationError(['cook: expected an object']);
  const start = p.length;
  const id = reqString(input, 'id', 'cook', p);
  const title = reqString(input, 'title', 'cook', p);
  const cookedAt = reqTimestamp(input, 'cookedAt', 'cook', p);
  const dishId = optString(input, 'dishId', 'cook', p);
  const versionId = optString(input, 'versionId', 'cook', p);
  const photoUrl = optString(input, 'photoUrl', 'cook', p);
  const feedback = optString(input, 'feedback', 'cook', p);
  const eaterIds = reqStringArray(input, 'eaterIds', 'cook', p);
  if (p.length > start) throw new ValidationError(p);
  const cook: Cook = { id: id!, title: title!, cookedAt: cookedAt!, eaterIds: eaterIds! };
  if (dishId !== undefined) cook.dishId = dishId;
  if (versionId !== undefined) cook.versionId = versionId;
  if (photoUrl !== undefined) cook.photoUrl = photoUrl;
  if (feedback !== undefined) cook.feedback = feedback;
  return cook;
}

export function parsePerson(input: unknown): Person {
  const p: Problems = [];
  if (!isObject(input)) throw new ValidationError(['person: expected an object']);
  const start = p.length;
  const id = reqString(input, 'id', 'person', p);
  const name = reqString(input, 'name', 'person', p);
  const allergies = reqStringArray(input, 'allergies', 'person', p);
  const dislikes = reqStringArray(input, 'dislikes', 'person', p);
  const loves = reqStringArray(input, 'loves', 'person', p);
  if (p.length > start) throw new ValidationError(p);
  return { id: id!, name: name!, allergies: allergies!, dislikes: dislikes!, loves: loves! };
}

export function parseTonightPick(input: unknown): TonightPick {
  const p: Problems = [];
  if (!isObject(input)) throw new ValidationError(['tonightPick: expected an object']);
  const start = p.length;
  const dishId = reqString(input, 'dishId', 'tonightPick', p);
  const reason = reqString(input, 'reason', 'tonightPick', p);
  const missing = reqStringArray(input, 'missing', 'tonightPick', p);
  const minutes = reqInt(input, 'minutes', 'tonightPick', p, 0);
  if (p.length > start) throw new ValidationError(p);
  return { dishId: dishId!, reason: reason!, missing: missing!, minutes: minutes! };
}

export function parseLookAnswer(input: unknown): LookAnswer {
  const p: Problems = [];
  if (!isObject(input)) throw new ValidationError(['lookAnswer: expected an object']);
  const start = p.length;
  const verdict = reqEnum<LookVerdict>(input, 'verdict', 'lookAnswer', p, LOOK_VERDICTS);
  const headline = reqString(input, 'headline', 'lookAnswer', p);
  const detail = reqString(input, 'detail', 'lookAnswer', p);
  const addSeconds = optPositiveInt(input, 'addSeconds', 'lookAnswer', p);
  if (p.length > start) throw new ValidationError(p);
  const answer: LookAnswer = { verdict: verdict!, headline: headline!, detail: detail! };
  if (addSeconds !== undefined) answer.addSeconds = addSeconds;
  return answer;
}

export function parseListItem(input: unknown): ListItem {
  const p: Problems = [];
  if (!isObject(input)) throw new ValidationError(['listItem: expected an object']);
  const start = p.length;
  const id = reqString(input, 'id', 'listItem', p);
  if (typeof input.name !== 'string' || input.name.trim() === '') {
    p.push('listItem.name: expected a non-empty string');
  }
  if (typeof input.amount !== 'string') {
    p.push('listItem.amount: expected a string, empty when there is no amount');
  }
  if (typeof input.aisle !== 'string') {
    p.push('listItem.aisle: expected a string');
  }
  const forDishes = reqStringArray(input, 'forDishes', 'listItem', p);
  const probablyHave = reqBoolean(input, 'probablyHave', 'listItem', p);
  const ticked = reqBoolean(input, 'ticked', 'listItem', p);
  const tickedByName = optString(input, 'tickedByName', 'listItem', p);
  if (p.length > start) throw new ValidationError(p);
  const item: ListItem = {
    id: id!,
    name: input.name as string,
    amount: input.amount as string,
    aisle: input.aisle as string,
    forDishes: forDishes!,
    probablyHave: probablyHave!,
    ticked: ticked!,
  };
  if (tickedByName !== undefined) item.tickedByName = tickedByName;
  return item;
}

export function parseDishWithVersion(input: unknown): DishWithVersion {
  const p: Problems = [];
  if (!isObject(input)) throw new ValidationError(['dishWithVersion: expected an object']);
  const start = p.length;
  let dish: Dish | null = null;
  let version: Version | null = null;
  let previous: Version | undefined;
  try {
    dish = parseDish(input.dish);
  } catch (err) {
    collect(err, p);
  }
  try {
    version = parseVersion(input.version);
  } catch (err) {
    collect(err, p);
  }
  if (input.previous !== undefined && input.previous !== null) {
    try {
      previous = parseVersion(input.previous);
    } catch (err) {
      collect(err, p);
    }
  }
  if (p.length > start) throw new ValidationError(p);
  const out: DishWithVersion = { dish: dish!, version: version! };
  if (previous) out.previous = previous;
  return out;
}

export function parseTonightMode(input: unknown): TonightMode {
  if (input === 'normal' || input === 'quick' || input === 'cant_be_bothered') return input;
  throw new ValidationError([`tonightMode: expected one of normal, quick, cant_be_bothered`]);
}

// Checks that an object really has every Api method before both sides rely on it.
export function parseApi(input: unknown): Api {
  const p: Problems = [];
  if (!isObject(input)) throw new ValidationError(['api: expected an object']);
  for (const name of API_METHODS) {
    if (typeof input[name] !== 'function') p.push(`api.${name}: expected a function`);
  }
  if (p.length) throw new ValidationError(p);
  return input as unknown as Api;
}

function collect(err: unknown, p: Problems): void {
  if (err instanceof ValidationError) {
    p.push(...err.problems);
  } else {
    throw err;
  }
}

export function safeParse<T>(parse: (input: unknown) => T, input: unknown): Parsed<T> {
  try {
    return { ok: true, value: parse(input) };
  } catch (err) {
    if (err instanceof ValidationError) return { ok: false, problems: err.problems };
    throw err;
  }
}
