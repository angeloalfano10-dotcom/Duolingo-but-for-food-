
// Strict mapping/validation at the backend boundary. Payloads from PostgREST RPCs and Edge
// Functions are checked before they reach screens; raw table rows are mapped snake_case ->
// shared shapes here so incorrect server fields fail visibly instead of rendering blank.

import { DataError, invalidResponse } from './errors.ts';
import type {
  Change,
  Cook,
  Dish,
  DishWithVersion,
  Ingredient,
  ListItem,
  LookAnswer,
  Person,
  Proposal,
  Step,
  TonightPick,
  Unit,
  Version,
} from '../../../packages/shared/src/types.ts';

const UNITS: readonly Unit[] = ['g', 'ml', 'tsp', 'tbsp', 'piece', 'clove', 'pinch', 'to_taste'];
const VERDICTS = ['not_yet', 'ready', 'fix_it', 'unclear'] as const;

function record(input: unknown, what: string): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalidResponse(what, new Error('expected an object'));
  }
  return input as Record<string, unknown>;
}

function text(input: Record<string, unknown>, key: string, what: string): string {
  const value = input[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw invalidResponse(what, new Error(`${key} must be a non-empty string`));
  }
  return value;
}

function optionalText(input: Record<string, unknown>, key: string, what: string): string | undefined {
  const value = input[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string' || value.trim() === '') {
    throw invalidResponse(what, new Error(`${key} must be a non-empty string`));
  }
  return value;
}

function integer(input: Record<string, unknown>, key: string, what: string, min: number): number {
  const value = input[key];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
    throw invalidResponse(what, new Error(`${key} must be an integer >= ${min}`));
  }
  return value;
}

function boolean(input: Record<string, unknown>, key: string, what: string): boolean {
  const value = input[key];
  if (typeof value !== 'boolean') throw invalidResponse(what, new Error(`${key} must be boolean`));
  return value;
}

function stringArray(input: Record<string, unknown>, key: string, what: string): string[] {
  const value = input[key];
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw invalidResponse(what, new Error(`${key} must be an array of strings`));
  }
  return [...value] as string[];
}

function timestamp(input: Record<string, unknown>, key: string, what: string): string {
  const value = input[key];
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value)) || !/^\d{4}-\d{2}-\d{2}/.test(value)) {
    throw invalidResponse(what, new Error(`${key} must be an ISO timestamp`));
  }
  return value;
}

function optionalTimestamp(input: Record<string, unknown>, key: string, what: string): string | undefined {
  const value = input[key];
  if (value === undefined || value === null) return undefined;
  return timestamp(input, key, what);
}

function mapIngredient(input: unknown, what: string): Ingredient {
  const raw = record(input, what);
  const id = text(raw, 'id', what);
  const name = text(raw, 'name', what);
  const unit = raw.unit;
  if (typeof unit !== 'string' || !UNITS.includes(unit as Unit)) {
    throw invalidResponse(what, new Error('unknown unit'));
  }
  const quantity = raw.quantity;
  if (quantity !== null && (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0)) {
    throw invalidResponse(what, new Error('quantity must be positive or null'));
  }
  if (unit === 'to_taste' && quantity !== null) {
    throw invalidResponse(what, new Error('to_taste cannot have a quantity'));
  }
  const estimated = boolean(raw, 'estimated', what);
  return { id, name, quantity: quantity as number | null, unit: unit as Unit, estimated };
}

function mapStep(input: unknown, what: string): Step {
  const raw = record(input, what);
  const step: Step = { id: text(raw, 'id', what), text: text(raw, 'text', what) };
  const why = optionalText(raw, 'why', what);
  const lookFor = optionalText(raw, 'lookFor', what);
  const safetyNote = optionalText(raw, 'safetyNote', what);
  if (why !== undefined) step.why = why;
  if (lookFor !== undefined) step.lookFor = lookFor;
  if (safetyNote !== undefined) step.safetyNote = safetyNote;
  if (raw.timerSeconds !== undefined && raw.timerSeconds !== null) {
    const timer = raw.timerSeconds;
    if (typeof timer !== 'number' || !Number.isInteger(timer) || timer < 1) {
      throw invalidResponse(what, new Error('timerSeconds must be a positive integer'));
    }
    step.timerSeconds = timer;
  }
  return step;
}

export function mapDish(input: unknown): Dish {
  const what = 'dish';
  const raw = record(input, what);
  const dish: Dish = {
    id: text(raw, 'id', what),
    householdId: text(raw, 'householdId', what),
    name: text(raw, 'name', what),
    currentVersionId: text(raw, 'currentVersionId', what),
    timesMade: integer(raw, 'timesMade', what, 0),
  };
  const photoUrl = optionalText(raw, 'photoUrl', what);
  const sourceUrl = optionalText(raw, 'sourceUrl', what);
  const lastMadeAt = optionalTimestamp(raw, 'lastMadeAt', what);
  if (photoUrl !== undefined) dish.photoUrl = photoUrl;
  if (sourceUrl !== undefined) dish.sourceUrl = sourceUrl;
  if (lastMadeAt !== undefined) dish.lastMadeAt = lastMadeAt;
  const deletedAt = optionalTimestamp(raw, 'deletedAt', what);
  if (deletedAt !== undefined) dish.deletedAt = deletedAt;
  return dish;
}

export function mapVersion(input: unknown): Version {
  const what = 'version';
  const raw = record(input, what);
  if (!Array.isArray(raw.ingredients)) throw invalidResponse(what, new Error('ingredients must be an array'));
  if (!Array.isArray(raw.steps) || raw.steps.length === 0) {
    throw invalidResponse(what, new Error('steps must be a non-empty array'));
  }
  const version: Version = {
    id: text(raw, 'id', what),
    dishId: text(raw, 'dishId', what),
    number: integer(raw, 'number', what, 1),
    servings: integer(raw, 'servings', what, 1),
    minutes: integer(raw, 'minutes', what, 1),
    ingredients: raw.ingredients.map((item) => mapIngredient(item, `${what}.ingredient`)),
    steps: raw.steps.map((item) => mapStep(item, `${what}.step`)),
    createdAt: timestamp(raw, 'createdAt', what),
  };
  const reason = optionalText(raw, 'reason', what);
  if (reason !== undefined) version.reason = reason;
  return version;
}

export function mapDishWithVersion(input: unknown): DishWithVersion {
  const what = 'dish with version';
  const raw = record(input, what);
  const out: DishWithVersion = { dish: mapDish(raw.dish), version: mapVersion(raw.version) };
  if (raw.previous !== undefined && raw.previous !== null) out.previous = mapVersion(raw.previous);
  return out;
}

export function mapVersionRow(input: unknown): Version {
  const row = record(input, 'version row');
  const mapped: Record<string, unknown> = {
    id: row.id,
    dishId: row.dishId ?? row.dish_id,
    number: row.number,
    servings: row.servings,
    minutes: row.minutes,
    ingredients: row.ingredients,
    steps: row.steps,
    createdAt: row.createdAt ?? row.created_at,
  };
  if (row.reason !== undefined && row.reason !== null) mapped.reason = row.reason;
  return mapVersion(mapped);
}

export function mapChange(input: unknown): Change {
  const what = 'change';
  const raw = record(input, what);
  const target = raw.target;
  const field = raw.field;
  if (target !== 'ingredient' && target !== 'step') throw invalidResponse(what, new Error('bad target'));
  if (field !== 'quantity' && field !== 'timerSeconds' && field !== 'text') {
    throw invalidResponse(what, new Error('bad field'));
  }
  const from = raw.from;
  if (from !== null && typeof from !== 'string' && typeof from !== 'number') {
    throw invalidResponse(what, new Error('bad from value'));
  }
  const to = raw.to;
  if (typeof to !== 'string' && typeof to !== 'number') {
    throw invalidResponse(what, new Error('bad to value'));
  }
  if (target === 'ingredient' && field !== 'quantity') throw invalidResponse(what, new Error('bad ingredient field'));
  if (target === 'step' && field === 'quantity') throw invalidResponse(what, new Error('bad step field'));
  return {
    target,
    targetId: text(raw, 'targetId', what),
    field,
    from: from as string | number | null,
    to: to as string | number,
  };
}

export function mapProposal(input: unknown): Proposal {
  const what = 'proposal';
  const raw = record(input, what);
  if (!Array.isArray(raw.changes)) throw invalidResponse(what, new Error('changes must be an array'));
  const confidence = raw.confidence;
  if (confidence !== 'high' && confidence !== 'low') throw invalidResponse(what, new Error('bad confidence'));
  const changes = raw.changes.map(mapChange);
  if (confidence === 'high' && changes.length === 0) {
    throw invalidResponse(what, new Error('high confidence needs a change'));
  }
  return {
    id: text(raw, 'id', what),
    dishId: text(raw, 'dishId', what),
    baseVersionId: text(raw, 'baseVersionId', what),
    changes,
    reason: text(raw, 'reason', what),
    confidence,
  };
}

export function mapCook(input: unknown): Cook {
  const what = 'cook';
  const raw = record(input, what);
  const cook: Cook = {
    id: text(raw, 'id', what),
    title: text(raw, 'title', what),
    cookedAt: timestamp(raw, 'cookedAt', what),
    eaterIds: stringArray(raw, 'eaterIds', what),
  };
  const dishId = optionalText(raw, 'dishId', what);
  const versionId = optionalText(raw, 'versionId', what);
  const photoUrl = optionalText(raw, 'photoUrl', what);
  const feedback = optionalText(raw, 'feedback', what);
  if (dishId !== undefined) cook.dishId = dishId;
  if (versionId !== undefined) cook.versionId = versionId;
  if (photoUrl !== undefined) cook.photoUrl = photoUrl;
  if (feedback !== undefined) cook.feedback = feedback;
  return cook;
}

export function mapPerson(input: unknown): Person {
  const what = 'person';
  const raw = record(input, what);
  return {
    id: text(raw, 'id', what),
    name: text(raw, 'name', what),
    allergies: stringArray(raw, 'allergies', what),
    dislikes: stringArray(raw, 'dislikes', what),
    loves: stringArray(raw, 'loves', what),
  };
}

export function mapTonightPick(input: unknown): TonightPick {
  const what = 'tonight pick';
  const raw = record(input, what);
  return {
    dishId: text(raw, 'dishId', what),
    reason: text(raw, 'reason', what),
    missing: stringArray(raw, 'missing', what),
    minutes: integer(raw, 'minutes', what, 0),
  };
}

export function mapLookAnswer(input: unknown): LookAnswer {
  const what = 'look answer';
  const raw = record(input, what);
  const verdict = raw.verdict;
  if (typeof verdict !== 'string' || !VERDICTS.includes(verdict as (typeof VERDICTS)[number])) {
    throw invalidResponse(what, new Error('bad verdict'));
  }
  const answer: LookAnswer = {
    verdict: verdict as LookAnswer['verdict'],
    headline: text(raw, 'headline', what),
    detail: text(raw, 'detail', what),
  };
  if (raw.addSeconds !== undefined && raw.addSeconds !== null) {
    const seconds = raw.addSeconds;
    if (typeof seconds !== 'number' || !Number.isInteger(seconds) || seconds < 1) {
      throw invalidResponse(what, new Error('addSeconds must be a positive integer'));
    }
    answer.addSeconds = seconds;
  }
  return answer;
}

export function mapListItem(input: unknown): ListItem {
  const what = 'list item';
  const raw = record(input, what);
  const item: ListItem = {
    id: text(raw, 'id', what),
    name: text(raw, 'name', what),
    amount: typeof raw.amount === 'string' ? raw.amount : (() => { throw invalidResponse(what, new Error('amount must be a string')); })(),
    aisle: text(raw, 'aisle', what),
    forDishes: stringArray(raw, 'forDishes', what),
    probablyHave: boolean(raw, 'probablyHave', what),
    ticked: boolean(raw, 'ticked', what),
  };
  const tickedByName = optionalText(raw, 'tickedByName', what);
  if (tickedByName !== undefined) item.tickedByName = tickedByName;
  return item;
}

export interface HouseholdPlan {
  plan: 'free' | 'plus';
  aiEnabled: boolean;
  plusUntil?: string;
  householdUntil?: string;
  limits: Record<string, { period: string; allowance: number | null; used: number }>;
}

export function mapHouseholdPlan(input: unknown): HouseholdPlan {
  const what = 'household plan';
  const raw = record(input, what);
  if (raw.plan !== 'free' && raw.plan !== 'plus') throw invalidResponse(what, new Error('bad plan'));
  const aiEnabled = boolean(raw, 'aiEnabled', what);
  const limitsRaw = record(raw.limits, `${what}.limits`);
  const limits: HouseholdPlan['limits'] = {};
  for (const [feature, value] of Object.entries(limitsRaw)) {
    const limit = record(value, `${what}.limits.${feature}`);
    const period = text(limit, 'period', what);
    const allowance = limit.allowance;
    if (allowance !== null && (typeof allowance !== 'number' || !Number.isInteger(allowance) || allowance < 1)) {
      throw invalidResponse(what, new Error('bad allowance'));
    }
    const used = integer(limit, 'used', what, 0);
    limits[feature] = { period, allowance: allowance as number | null, used };
  }
  const plan: HouseholdPlan = { plan: raw.plan, aiEnabled, limits };
  const plusUntil = optionalTimestamp(raw, 'plusUntil', what);
  const householdUntil = optionalTimestamp(raw, 'householdUntil', what);
  if (plusUntil !== undefined) plan.plusUntil = plusUntil;
  if (householdUntil !== undefined) plan.householdUntil = householdUntil;
  return plan;
}

export function mapListVersions(input: unknown): Map<string, string> {
  if (!Array.isArray(input)) throw invalidResponse('shopping list revisions', new Error('expected an array'));
  const versions = new Map<string, string>();
  for (const row of input) {
    const raw = record(row, 'shopping list revision');
    const id = text(raw, 'id', 'shopping list revision');
    const version = raw.version;
    if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) {
      throw invalidResponse('shopping list revision', new Error('bad version'));
    }
    versions.set(id, String(version));
  }
  return versions;
}

export function invalidInput(message: string): DataError {
  return new DataError('invalid_input', message);
}
