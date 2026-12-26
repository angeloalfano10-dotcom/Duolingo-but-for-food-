import type { FoodPresetId } from '@/ui';

/**
 * Shared contract types matching TASKS.md section 2 exactly.
 * Local to S3/S4 screens until packages/shared is wired in.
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

export interface TonightPick {
  dishId: Id;
  reason: string;
  missing: string[];
  minutes: number;
}

export type TonightMode = 'normal' | 'quick' | 'cant_be_bothered';

export type ScreenViewState = 'ready' | 'loading' | 'empty' | 'error' | 'offline';

export interface PersonSummary {
  id: Id;
  name: string;
  allergies: string[];
  dislikes: string[];
  loves: string[];
}

export interface DishVisualMeta {
  presetId: FoodPresetId;
  dominantHex: string;
  photoFocalPoint?: { x: number; y: number };
}

export interface DishBundle {
  dish: Dish;
  versions: Version[];
  visual: DishVisualMeta;
}
