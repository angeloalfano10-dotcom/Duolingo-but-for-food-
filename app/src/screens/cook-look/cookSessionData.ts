import type { Appliance } from '../../core/types';
import type { CookTimer } from './types';

export interface SavedCookSession {
  versionId: string;
  stepIndex: number;
  checkedIngredientIds: Record<string, boolean>;
  usingAltByStep: Record<string, Appliance | null>;
  timers: CookTimer[];
  activeTimerId: string;
  savedAt: number;
}

export const COOK_SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function cookSessionKey(actorId: string, householdId: string, dishId: string): string {
  return `butterthumb:ui:${actorId}:${householdId}:cook:${dishId}`;
}

const TIMER_STATUSES: ReadonlyArray<CookTimer['status']> = ['idle', 'running', 'paused', 'done'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseTimers(value: unknown): CookTimer[] | null {
  if (!Array.isArray(value)) return null;
  const timers: CookTimer[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) return null;
    const { id, label, durationSeconds, remainingMs, endAt, status, stepId } = entry;
    if (typeof id !== 'string' || id === '' || typeof label !== 'string') return null;
    if (typeof durationSeconds !== 'number' || !Number.isFinite(durationSeconds) || durationSeconds <= 0) return null;
    if (typeof remainingMs !== 'number' || !Number.isFinite(remainingMs) || remainingMs < 0) return null;
    if (endAt !== null && (typeof endAt !== 'number' || !Number.isFinite(endAt))) return null;
    if (typeof status !== 'string' || !TIMER_STATUSES.includes(status as CookTimer['status'])) return null;
    const timer: CookTimer = {
      id,
      label,
      durationSeconds,
      remainingMs,
      endAt,
      status: status as CookTimer['status'],
    };
    if (typeof stepId === 'string' && stepId !== '') timer.stepId = stepId;
    timers.push(timer);
  }
  return timers;
}

function parseChecked(value: unknown): Record<string, boolean> {
  if (!isRecord(value)) return {};
  const out: Record<string, boolean> = {};
  for (const [key, flag] of Object.entries(value)) {
    if (typeof flag === 'boolean') out[key] = flag;
  }
  return out;
}

function parseMethods(value: unknown): Record<string, Appliance | null> {
  if (!isRecord(value)) return {};
  const out: Record<string, Appliance | null> = {};
  for (const [key, method] of Object.entries(value)) {
    if (method === null || typeof method === 'string') out[key] = method as Appliance | null;
  }
  return out;
}

/** Validates a persisted cook session before it is allowed back into the cooking UI. */
export function parseCookSession(
  raw: string | null,
  now: number,
  versionId?: string,
): SavedCookSession | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  const savedAt = value.savedAt;
  if (typeof savedAt !== 'number' || !Number.isFinite(savedAt)) return null;
  const age = now - savedAt;
  if (age > COOK_SESSION_MAX_AGE_MS || age < -60_000) return null;
  const savedVersion = typeof value.versionId === 'string' ? value.versionId : '';
  if (versionId !== undefined && savedVersion !== versionId) return null;
  const timers = parseTimers(value.timers);
  if (!timers || timers.length === 0) return null;
  const stepIndex = value.stepIndex;
  if (typeof stepIndex !== 'number' || !Number.isInteger(stepIndex) || stepIndex < 0) return null;
  const activeTimerId = typeof value.activeTimerId === 'string' && value.activeTimerId !== ''
    ? value.activeTimerId
    : timers[0]?.id ?? 'timer-main';
  return {
    versionId: savedVersion,
    stepIndex,
    checkedIngredientIds: parseChecked(value.checkedIngredientIds),
    usingAltByStep: parseMethods(value.usingAltByStep),
    timers,
    activeTimerId,
    savedAt,
  };
}
