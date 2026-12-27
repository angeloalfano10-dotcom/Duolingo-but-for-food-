
export type Id = string;

export type Unit =
  | 'g'
  | 'ml'
  | 'tsp'
  | 'tbsp'
  | 'cup'
  | 'piece'
  | 'clove'
  | 'pinch'
  | 'to_taste'
  | 'bunch'
  | 'can'
  | 'pack'
  | 'packet'
  | 'bottle'
  | 'jar'
  | 'bag'
  | 'box'
  | 'carton'
  | 'punnet'
  | 'loaf'
  | 'head'
  | 'dozen'
  | 'tin'
  | 'roll'
  | 'slice'
  | 'sprig';

export type Appliance =
  | 'oven'
  | 'stovetop'
  | 'air_fryer'
  | 'microwave'
  | 'rice_cooker'
  | 'cast_iron'
  | 'wok'
  | 'blender'
  | 'slow_cooker';

export type IngredientCategory =
  | 'produce'
  | 'pantry'
  | 'dairy'
  | 'protein'
  | 'spice'
  | 'other';

export interface Ingredient {
  id: Id;
  name: string;
  quantity: number | null;
  unit: Unit;
  estimated: boolean;
  category?: IngredientCategory;
}

export interface StepApplianceAlt {
  text: string;
  timerSeconds?: number;
}

export interface Step {
  id: Id;
  text: string;
  why?: string;
  timerSeconds?: number;
  lookFor?: string;
  safetyNote?: string;
  applianceAlt?: Partial<Record<Appliance, StepApplianceAlt>>;
}

export type DishSourceType =
  | 'web'
  | 'tiktok'
  | 'instagram'
  | 'youtube'
  | 'photo'
  | 'voice'
  | 'starter';

export type DishEffort = 'easy' | 'medium' | 'project';

export interface Dish {
  id: Id;
  name: string;
  description?: string;
  photoUrl?: string;
  sourceUrl?: string;
  sourceType?: DishSourceType;
  currentVersionId: Id;
  timesMade: number;
  lastMadeAt?: string;
  deletedAt?: string;
  tags: string[];
  dishlistIds: Id[];
  minutes: number;
  effort: DishEffort;
  requiredAppliances?: Appliance[];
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
  diffSummary?: string[];
}

export interface Change {
  target: 'ingredient' | 'step';
  targetId: Id;
  field: 'quantity' | 'timerSeconds' | 'text';
  from: string | number | null;
  to: string | number;
  label: string;
}

export interface Proposal {
  id: Id;
  dishId: Id;
  baseVersionId: Id;
  changes: Change[];
  reason: string;
  confidence: 'high' | 'low';
  patternNote?: string;
}

export type CookRating = 'again' | 'solid' | 'tweak';

export interface Cook {
  id: Id;
  dishId?: Id;
  versionId?: Id;
  title: string;
  cookedAt: string;
  photoUrl?: string;
  feedback?: string;
  eaterIds: Id[];
  rating?: CookRating;
  appliedVersionNumber?: number;
}

export interface Person {
  id: Id;
  name: string;
  allergies: string[];
  dislikes: string[];
  loves: string[];
  isActiveTonight: boolean;
}

export interface Dishlist {
  id: Id;
  name: string;
  description: string;
  icon?: string;
  createdAt: string;
  isSystem?: boolean;
}

export type UnitSystem = 'metric' | 'cups';
export type SkillStyle = 'helpful' | 'concise';

export interface KitchenProfile {
  appliances: Appliance[];
  ovenOffsetMinutes: number;
  ovenTempNote: string;
  defaultUnitSystem: UnitSystem;
  skillStyle: SkillStyle;
}

export interface ShoppingItem {
  id: Id;
  name: string;
  quantity: number | null;
  unit: Unit;
  /** Optional preformatted amount (e.g. "3 + 200 g") when multiple units are present. */
  amountText?: string;
  aisle: string;
  /** C8 server-authored display amount, if connected. */
  amount?: string;
  tickedByName?: string;
  checked: boolean;
  fromDishId?: Id;
  fromDishName?: string;
  probablyHave?: boolean;
}

export type PatternKind = 'oven' | 'seasoning' | 'technique' | 'habit';

export interface PatternInsight {
  id: Id;
  text: string;
  kind: PatternKind;
  dishCount: number;
}

export interface AllergenAlert {
  allergen: string;
  ingredientName: string;
  personNames: string[];
}

export interface TonightPick {
  dish: Dish;
  version: Version;
  reason: string;
  missing: string[];
  minutes: number;
  allergens: AllergenAlert[];
  matchScore: number;
}

export type TonightMode = 'normal' | 'quick' | 'cant_be_bothered';

export interface TonightOptions {
  mode?: TonightMode;
  maxMinutes?: number;
  excludeAllergens?: boolean;
  dishlistId?: Id;
  now?: Date;
}

export interface AddDishInput {
  name: string;
  description?: string;
  photoUrl?: string;
  sourceUrl?: string;
  sourceType?: DishSourceType;
  servings?: number;
  minutes: number;
  effort?: DishEffort;
  tags?: string[];
  dishlistIds?: Id[];
  requiredAppliances?: Appliance[];
  ingredients: Array<Omit<Ingredient, 'id'> & { id?: Id }>;
  steps: Array<Omit<Step, 'id'> & { id?: Id }>;
  reason?: string;
}
