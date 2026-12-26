/**
 * Data shapes aligned with TASKS.md section 2 agreement.
 * Local screen types for S5 (Cook mode & timers) and S6 (Look camera & rescue).
 */

export type Id = string;

export type Unit =
  | 'g'
  | 'ml'
  | 'tsp'
  | 'tbsp'
  | 'piece'
  | 'clove'
  | 'pinch'
  | 'to_taste';

export interface Ingredient {
  id: Id;
  name: string;
  quantity: number | null;
  unit: Unit;
  estimated: boolean;
}

export interface Step {
  id: Id;
  text: string;
  why?: string;
  timerSeconds?: number;
  lookFor?: string;
  safetyNote?: string;
  /** Short warm guidance shown beside the timer (e.g. "Good time to do the potatoes.") */
  meanwhile?: string;
}

export interface Dish {
  id: Id;
  householdId: Id;
  name: string;
  photoUrl?: string;
  sourceUrl?: string;
  currentVersionId: Id;
  timesMade: number;
  lastMadeAt?: string;
}

export interface Version {
  id: Id;
  dishId: Id;
  number: number;
  servings: number;
  minutes: number;
  ingredients: Ingredient[];
  steps: Step[];
  reason?: string;
  createdAt: string;
}

export interface Cook {
  id: Id;
  dishId?: Id;
  versionId?: Id;
  title: string;
  cookedAt: string;
  photoUrl?: string;
  feedback?: string;
  eaterIds: Id[];
}

export type LookVerdict = 'not_yet' | 'ready' | 'fix_it' | 'unclear';

export interface LookAnswer {
  verdict: LookVerdict;
  headline: string;
  detail: string;
  addSeconds?: number;
}

export type ScreenDataState = 'ready' | 'loading' | 'empty' | 'error' | 'offline';

export type LookFlowStage = 'camera' | 'waiting' | 'answer';

export interface CookTimer {
  id: Id;
  label: string;
  /** Total configured duration in seconds (updates when time is added) */
  durationSeconds: number;
  /** Remaining milliseconds captured when paused or initialized */
  remainingMs: number;
  /**
   * Wall-clock Unix timestamp (ms) when the timer finishes while running.
   * `null` when paused or completed.
   * Using `endAt` instead of decrementing a counter guarantees accuracy
   * when the phone is locked or the app is backgrounded.
   */
  endAt: number | null;
  status: 'idle' | 'running' | 'paused' | 'done';
  stepId?: Id;
}

/**
 * Payload shape reserved for iOS Live Activities / Dynamic Island integration.
 * Native ActivityKit binding is not imported here so TypeScript builds cleanly
 * without an unlinked native module.
 */
export interface LiveActivityTimerPayload {
  timerId: Id;
  dishId: Id;
  dishName: string;
  label: string;
  endAt: number | null;
  remainingSeconds: number;
  status: CookTimer['status'];
}
