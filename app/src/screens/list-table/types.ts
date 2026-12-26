/**
 * Local types mirroring TASKS.md section 2 agreement verbatim.
 * Kept local to S9/S10 so screens stay decoupled until `packages/shared` is wired in `app/src/data/`.
 */
export type Id = string;

export interface Person {
  id: Id;
  name: string;
  allergies: string[];
  dislikes: string[];
  loves: string[];
}

export interface ListItem {
  id: Id;
  name: string;
  amount: string;
  aisle: string;
  forDishes: string[];
  probablyHave: boolean;
  ticked: boolean;
}

export type ScreenState = 'ready' | 'loading' | 'empty' | 'error' | 'offline';
