
// The agreement in TASKS.md section 2. Both sides build to these shapes.
// Changing anything here needs both sides to agree (TASKS.md section 1, rule 4).

export type Id = string;

export const UNITS = ['g', 'ml', 'tsp', 'tbsp', 'piece', 'clove', 'pinch', 'to_taste'] as const;
export type Unit = (typeof UNITS)[number];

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
  deletedAt?: string;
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

export interface TonightPick {
  dishId: Id;
  reason: string;
  missing: string[];
  minutes: number;
}

export const LOOK_VERDICTS = ['not_yet', 'ready', 'fix_it', 'unclear'] as const;
export type LookVerdict = (typeof LOOK_VERDICTS)[number];

export interface LookAnswer {
  verdict: LookVerdict;
  headline: string;
  detail: string;
  addSeconds?: number;
}

export interface ListItem {
  id: Id;
  name: string;
  amount: string;
  aisle: string;
  forDishes: string[];
  probablyHave: boolean;
  ticked: boolean;
  /** Ticker's chosen display name when ticked and shared; absent when unknown or unticked. */
  tickedByName?: string;
}

// --- Inputs and return shapes of the Api below ---

export interface ImportDishInput {
  url?: string;
  photoUri?: string;
  text?: string;
  /** Optional stable client UUID: retrying the same import returns the original dish. */
  mutationId?: Id;
}

export interface DishWithVersion {
  dish: Dish;
  version: Version;
  previous?: Version;
}

export type TonightMode = 'normal' | 'quick' | 'cant_be_bothered';

export interface TonightInput {
  eaterIds: Id[];
  mode: TonightMode;
  exclude: Id[];
}

export interface LookInput {
  photoUri: string;
  versionId: Id;
  stepId: Id;
  /** Optional stable client UUID: retrying the same request returns the original answer. */
  mutationId?: Id;
}

export type SaveCookInput = Omit<Cook, 'id'>;
export type SavePersonInput = Omit<Person, 'id'> & { id?: Id };

export interface Api {
  importDish(input: ImportDishInput): Promise<Id>;
  getDish(id: Id): Promise<DishWithVersion>;
  searchDishes(query: string): Promise<Dish[]>;
  tonight(input: TonightInput): Promise<TonightPick>;
  look(input: LookInput): Promise<LookAnswer>;
  saveCook(input: SaveCookInput): Promise<Id>;
  propose(input: { cookId: Id; feedback: string; mutationId?: Id }): Promise<Proposal>;
  acceptProposal(id: Id, edits?: Change[]): Promise<Version>;
  rejectProposal(id: Id): Promise<void>;
  cooks(month: string): Promise<Cook[]>;
  people(): Promise<Person[]>;
  savePerson(person: SavePersonInput): Promise<Person>;
  list(): Promise<ListItem[]>;
  addDishToList(dishId: Id): Promise<void>;
  tickItem(id: Id, ticked: boolean): Promise<void>;
}

export const API_METHODS: readonly (keyof Api)[] = [
  'importDish',
  'getDish',
  'searchDishes',
  'tonight',
  'look',
  'saveCook',
  'propose',
  'acceptProposal',
  'rejectProposal',
  'cooks',
  'people',
  'savePerson',
  'list',
  'addDishToList',
  'tickItem',
];
