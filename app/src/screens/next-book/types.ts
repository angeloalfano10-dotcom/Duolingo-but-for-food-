/**
 * Local types matching TASKS.md section 2 agreement verbatim.
 * Kept inside screens/next-book so we do not touch packages/shared/.
 */
import type { FoodPresetId } from '@/ui';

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

export interface Change {
  target: 'ingredient' | 'step';
  targetId: Id;
  field: 'quantity' | 'timerSeconds' | 'text';
  from: string | number | null;
  to: string | number;
}

export interface Proposal {
  id: Id;
  dishId: Id;
  baseVersionId: Id;
  changes: Change[];
  reason: string;
  confidence: 'high' | 'low';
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

export interface Person {
  id: Id;
  name: string;
  allergies: string[];
  dislikes: string[];
  loves: string[];
}

export type ScreenLoadState = 'ready' | 'loading' | 'empty' | 'error' | 'offline';

export interface DishWithMeta extends Dish {
  dominantHex: string;
  preset: FoodPresetId;
  minutes: number;
}

export type ImportMode = 'link' | 'photo' | 'text';
