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

const DAY_MS = 1000 * 60 * 60 * 24;

function getDaysSince(iso: string | undefined, nowMs: number): number {
  if (!iso) return 999;
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return 999;
  return Math.max(0, Math.floor((nowMs - time) / DAY_MS));
}

function buildVersionIndex(versions: readonly Version[]) {
  const byId = new Map<string, Version>();
  const byDish = new Map<string, Version[]>();
  for (const version of versions) {
    if (!byId.has(version.id)) byId.set(version.id, version);
    const list = byDish.get(version.dishId);
    if (list) list.push(version);
    else byDish.set(version.dishId, [version]);
  }
  return { byId, byDish };
}

function findCurrentVersion(
  dish: Dish,
  index: ReturnType<typeof buildVersionIndex>,
): Version | undefined {
  const exact = index.byId.get(dish.currentVersionId);
  if (exact) return exact;
  const dishVersions = index.byDish.get(dish.id);
  if (!dishVersions || dishVersions.length === 0) return undefined;
  if (dishVersions.length > 1) dishVersions.sort((a, b) => b.number - a.number);
  return dishVersions[0];
}

function findMissingIngredients(
  ingredientNames: readonly string[],
  uncheckedNames: readonly string[],
): string[] {
  const missing: string[] = [];
  for (const lower of ingredientNames) {
    const isNeeded = uncheckedNames.some(
      (name) => lower.includes(name) || name.includes(lower)
    );
    if (isNeeded) {
      missing.push(lower);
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
  const nowMs = (options.now ?? new Date('2026-12-26T16:30:00Z')).getTime();
  const activePeople = people.filter((p) => p.isActiveTonight);
  const traitRows = activePeople.map((person) => ({
    dislikes: person.dislikes.map((value) => value.toLowerCase()),
    loves: person.loves.map((value) => value.toLowerCase()),
  }));
  const ownedAppliances = new Set(kitchenProfile.appliances);
  const versionIndex = buildVersionIndex(versions);
  const uncheckedNames = Array.from(new Set(
    shoppingItems
      .filter((item) => !item.checked && !item.probablyHave)
      .map((item) => item.name.toLowerCase()),
  ));

  const effectiveMaxMinutes =
    options.maxMinutes ??
    (mode === 'quick' ? 25 : mode === 'cant_be_bothered' ? 22 : undefined);

  const picks: TonightPick[] = [];

  for (const dish of dishes) {
    if (options.dishlistId && !dish.dishlistIds.includes(options.dishlistId)) {
      continue;
    }

    const version = findCurrentVersion(dish, versionIndex);
    if (!version) continue;

    const minutes = version.minutes || dish.minutes;
    const allergens = detectAllergensForDish(version, activePeople);

    if (options.excludeAllergens && allergens.length > 0) {
      continue;
    }

    const ingredientNames = version.ingredients.map((ingredient) => ingredient.name.toLowerCase());
    const dishNameLower = dish.name.toLowerCase();
    let score = 50;

    // 1. Allergies — heavy demotion so safe dinners always float to the top
    if (allergens.length > 0) {
      score -= 80 * allergens.length;
    }

    // 2. Dislikes check
    for (const traits of traitRows) {
      for (const lowerDislike of traits.dislikes) {
        const hasDislike = ingredientNames.some((name) => name.includes(lowerDislike));
        if (hasDislike) score -= 25;
      }
      for (const lowerLove of traits.loves) {
        const hasLove =
          dishNameLower.includes(lowerLove) ||
          ingredientNames.some((name) => name.includes(lowerLove));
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
    const daysSince = getDaysSince(dish.lastMadeAt, nowMs);
    if (daysSince >= 7 && daysSince <= 45) {
      score += 12;
    } else if (daysSince <= 2) {
      score -= 8;
    }

    // 6. Repeat love
    score += Math.min(18, dish.timesMade * 2.5);

    const missing = findMissingIngredients(ingredientNames, uncheckedNames);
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
