import { detectAllergensForDish } from './allergens';
import type {
  Appliance,
  Dish,
  KitchenProfile,
  Person,
  ShoppingItem,
  TonightOptions,
  TonightPick,
  Version,
} from './types';

export interface TonightEngineInput {
  dishes: readonly Dish[];
  versions: readonly Version[];
  people: readonly Person[];
  kitchenProfile: KitchenProfile;
  shoppingItems?: readonly ShoppingItem[];
  options?: TonightOptions;
}

function getDaysSince(iso: string | undefined, now: Date): number {
  if (!iso) return 999;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 999;
  return Math.max(0, Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24)));
}

function findCurrentVersion(dish: Dish, versions: readonly Version[]): Version | undefined {
  const exact = versions.find((v) => v.id === dish.currentVersionId);
  if (exact) return exact;
  const dishVersions = versions
    .filter((v) => v.dishId === dish.id)
    .sort((a, b) => b.number - a.number);
  return dishVersions[0];
}

function findMissingIngredients(version: Version, shoppingItems: readonly ShoppingItem[]): string[] {
  const uncheckedNames = shoppingItems
    .filter((item) => !item.checked && !item.probablyHave)
    .map((item) => item.name.toLowerCase());

  const missing: string[] = [];
  for (const ing of version.ingredients) {
    const lower = ing.name.toLowerCase();
    const isNeeded = uncheckedNames.some(
      (name) => lower.includes(name) || name.includes(lower)
    );
    if (isNeeded) {
      missing.push(ing.name.toLowerCase());
    }
  }
  return missing;
}

function buildWarmReason(
  dish: Dish,
  version: Version,
  missing: string[],
  allergensCount: number,
  daysSince: number,
  mode: TonightOptions['mode']
): string {
  if (allergensCount > 0) {
    return `${version.minutes} minutes, but check the allergy note for tonight's table.`;
  }

  if (mode === 'cant_be_bothered' && version.minutes <= 20) {
    return missing.length === 0
      ? `${version.minutes} minutes. Minimal washing up.`
      : `${version.minutes} minutes. Just grab ${missing[0]}.`;
  }

  if (missing.length === 1) {
    return `${version.minutes} minutes. Just grab some ${missing[0]}.`;
  }

  if (daysSince >= 18 && daysSince < 900) {
    return `Haven't made this in ${daysSince} days. ${version.minutes} minutes.`;
  }

  if (dish.timesMade >= 5) {
    return `${version.minutes} minutes. You've made it ${dish.timesMade} times.`;
  }

  if (missing.length === 0 && dish.tags.includes('pantry')) {
    return `${version.minutes} minutes. Everything's in the cupboard.`;
  }

  if (version.reason && version.number > 1) {
    return `${version.minutes} minutes. ${version.reason}`;
  }

  return `${version.minutes} minutes. Solid pick for tonight.`;
}

/**
 * Deterministic scoring engine for Tonight picks based on who's eating,
 * owned appliances, time budget, energy mode, recency, and repeat love.
 */
export function getTonightPicksFromState(input: TonightEngineInput): TonightPick[] {
  const {
    dishes,
    versions,
    people,
    kitchenProfile,
    shoppingItems = [],
    options = {},
  } = input;

  const mode = options.mode ?? 'normal';
  const now = options.now ?? new Date('2026-12-26T16:30:00Z');
  const activePeople = people.filter((p) => p.isActiveTonight);
  const ownedAppliances = new Set(kitchenProfile.appliances);

  const effectiveMaxMinutes =
    options.maxMinutes ??
    (mode === 'quick' ? 25 : mode === 'cant_be_bothered' ? 22 : undefined);

  const picks: TonightPick[] = [];

  for (const dish of dishes) {
    if (options.dishlistId && !dish.dishlistIds.includes(options.dishlistId)) {
      continue;
    }

    const version = findCurrentVersion(dish, versions);
    if (!version) continue;

    const minutes = version.minutes || dish.minutes;
    const allergens = detectAllergensForDish(version, activePeople);

    if (options.excludeAllergens && allergens.length > 0) {
      continue;
    }

    let score = 50;

    // 1. Allergies — heavy demotion so safe dinners always float to the top
    if (allergens.length > 0) {
      score -= 80 * allergens.length;
    }

    // 2. Dislikes check
    for (const person of activePeople) {
      for (const dislike of person.dislikes) {
        const lowerDislike = dislike.toLowerCase();
        const hasDislike = version.ingredients.some((ing) =>
          ing.name.toLowerCase().includes(lowerDislike)
        );
        if (hasDislike) score -= 25;
      }
      for (const love of person.loves) {
        const lowerLove = love.toLowerCase();
        const hasLove =
          dish.name.toLowerCase().includes(lowerLove) ||
          version.ingredients.some((ing) => ing.name.toLowerCase().includes(lowerLove));
        if (hasLove) score += 10;
      }
    }

    // 3. Appliances match
    if (dish.requiredAppliances && dish.requiredAppliances.length > 0) {
      const hasAll = dish.requiredAppliances.every((app) => ownedAppliances.has(app));
      if (!hasAll) {
        const hasAlt = version.steps.some(
          (step) =>
            step.applianceAlt &&
            Object.keys(step.applianceAlt).some((alt) => ownedAppliances.has(alt as Appliance))
        );
        score -= hasAlt ? 5 : 35;
      }
    }

    // 4. Time budget and mode
    if (effectiveMaxMinutes !== undefined) {
      if (minutes <= effectiveMaxMinutes) {
        score += 20;
      } else {
        score -= Math.min(45, (minutes - effectiveMaxMinutes) * 1.5);
      }
    }

    if (mode === 'cant_be_bothered') {
      if (dish.effort === 'easy') score += 22;
      else if (dish.effort === 'project') score -= 35;
      if (minutes <= 20) score += 18;
    } else if (mode === 'quick') {
      if (minutes <= 20) score += 20;
      else if (minutes > 35) score -= 25;
    }

    // 5. Days since last made (forgotten favourites)
    const daysSince = getDaysSince(dish.lastMadeAt, now);
    if (daysSince >= 7 && daysSince <= 45) {
      score += 12;
    } else if (daysSince <= 2) {
      score -= 8;
    }

    // 6. Repeat love
    score += Math.min(18, dish.timesMade * 2.5);

    const missing = findMissingIngredients(version, shoppingItems);
    if (missing.length === 0) score += 5;

    picks.push({
      dish,
      version,
      reason: buildWarmReason(dish, version, missing, allergens.length, daysSince, mode),
      missing,
      minutes,
      allergens,
      matchScore: Math.round(score),
    });
  }

  return picks.sort((a, b) => b.matchScore - a.matchScore);
}
