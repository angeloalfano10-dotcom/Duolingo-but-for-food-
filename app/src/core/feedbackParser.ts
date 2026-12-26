import type { Change, Cook, Ingredient, PatternInsight, Proposal, Step, Version } from './types';
import { formatAmount, roundKitchenQuantity } from './units';

export interface FeedbackParserContext {
  pastCooks?: readonly Cook[];
  patternInsights?: readonly PatternInsight[];
}

const PURE_POSITIVE_PATTERNS: RegExp[] = [
  /^(it was |was |that was |dinner was |this was )?(so |really |super |very )?(good|great|amazing|delicious|perfect|lovely|brilliant|fantastic|awesome|yum|yummy|tasty|spot on|banging|unreal|incredible)\s*[!.]*$/i,
  /^loved it\s*[!.]*$/i,
  /^no changes?\s*[!.]*$/i,
  /^10\s*\/\s*10\s*[!.]*$/i,
  /^make (this |it )?again\s*[!.]*$/i,
  /^would make again\s*[!.]*$/i,
  /^keep as is\s*[!.]*$/i,
  /^nothing to change\s*[!.]*$/i,
];

const CHANGE_CUE_PATTERN =
  /\b(salt|salty|unsalted|bland|season|spicy|hot|chilli|chili|garlic|sweet|sugar|honey|lemon|lime|acid|sour|flat|longer|undercooked|underdone|raw|more time|overcooked|burnt|burned|dry|too long|thick|thin|watery|runny|less|more|bit|little|too|next time|reduce|cut|add|extra|halve|double)\b/i;

function isPurePositiveFeedback(text: string): boolean {
  const cleaned = text.trim();
  if (!cleaned) return true;
  if (PURE_POSITIVE_PATTERNS.some((re) => re.test(cleaned))) return true;

  // Multi-clause praise with zero change cues (e.g., "So good, loved it, 10/10!")
  const positiveWord =
    /\b(love|loved|good|great|amazing|delicious|perfect|lovely|brilliant|fantastic|awesome|yum|yummy|tasty|spot on|happy|best)\b/i;
  if (positiveWord.test(cleaned) && !CHANGE_CUE_PATTERN.test(cleaned)) {
    return true;
  }

  return false;
}

function findIngredient(version: Version, keywords: string[]): Ingredient | undefined {
  return version.ingredients.find((ing) => {
    const lower = ing.name.toLowerCase();
    return keywords.some((kw) => lower.includes(kw));
  });
}

function findMainTimedStep(version: Version): Step | undefined {
  const timed = version.steps.filter((s) => typeof s.timerSeconds === 'number' && s.timerSeconds > 0);
  if (timed.length === 0) return undefined;
  return timed.reduce((best, curr) =>
    (curr.timerSeconds ?? 0) > (best.timerSeconds ?? 0) ? curr : best
  );
}

function formatTimerMins(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  return `${mins} min`;
}

function parseExtraMinutes(text: string, fallback: number): number {
  const match = text.match(/(\d+)\s*(?:more\s+|extra\s+)?(?:min|mins|minute|minutes)\b/i);
  if (match && match[1]) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 45) return parsed;
  }
  return fallback;
}

/**
 * Parses natural-language cook feedback into a structured Proposal against the ACTUAL
 * supplied Version. Pure positive feedback always returns null (never bogus edits).
 */
export function parseFeedbackToProposal(
  dishId: string,
  version: Version,
  feedback: string,
  context: FeedbackParserContext = {}
): Proposal | null {
  const trimmed = feedback.trim();
  if (!trimmed || isPurePositiveFeedback(trimmed)) {
    return null;
  }

  const lower = trimmed.toLowerCase();
  const changes: Change[] = [];
  const usedTargets = new Set<string>();

  const pushIngredientChange = (
    ing: Ingredient,
    newQty: number,
    verb: string
  ) => {
    const key = `ingredient:${ing.id}`;
    if (usedTargets.has(key)) return;
    if (ing.quantity === null || ing.unit === 'to_taste') return;
    const rounded = roundKitchenQuantity(newQty, ing.unit);
    if (rounded === ing.quantity) return;
    usedTargets.add(key);
    changes.push({
      target: 'ingredient',
      targetId: ing.id,
      field: 'quantity',
      from: ing.quantity,
      to: rounded,
      label: `${verb} ${ing.name.toLowerCase()} (${formatAmount(ing.quantity, ing.unit)} → ${formatAmount(rounded, ing.unit)})`,
    });
  };

  // 1. Saltiness
  if (/\b(too salty|bit salty|a bit salty|less salt|cut salt|salty|oversalted)\b/i.test(lower)) {
    const saltIng = findIngredient(version, ['salt', 'soy sauce', 'tamari', 'miso', 'fish sauce']);
    if (saltIng && saltIng.quantity !== null && saltIng.unit !== 'to_taste') {
      pushIngredientChange(saltIng, saltIng.quantity * 0.75, 'Less');
    }
  } else if (/\b(more salt|needs salt|need salt|underseasoned|undersalted|bland|needs seasoning)\b/i.test(lower)) {
    const saltIng = findIngredient(version, ['salt', 'soy sauce', 'tamari', 'miso']);
    if (saltIng && saltIng.quantity !== null && saltIng.unit !== 'to_taste') {
      pushIngredientChange(saltIng, saltIng.quantity * 1.25, 'More');
    }
  }

  // 2. Spice / heat
  if (/\b(too spicy|too hot|less spicy|less chilli|less chili|too fiery|milder)\b/i.test(lower)) {
    const chilli = findIngredient(version, ['chilli', 'chili', 'cayenne', 'jalapeno', 'sriracha', 'pepper flakes']);
    if (chilli && chilli.quantity !== null && chilli.unit !== 'to_taste') {
      pushIngredientChange(chilli, chilli.quantity * 0.5, 'Halve');
    }
  } else if (/\b(more spicy|spicier|more heat|more chilli|more chili|hotter)\b/i.test(lower)) {
    const chilli = findIngredient(version, ['chilli', 'chili', 'cayenne', 'jalapeno', 'sriracha', 'pepper flakes']);
    if (chilli && chilli.quantity !== null && chilli.unit !== 'to_taste') {
      pushIngredientChange(chilli, chilli.quantity * 1.5, 'More');
    }
  }

  // 3. Garlic
  if (/\b(more garlic|extra garlic|garlickier|lots of garlic)\b/i.test(lower)) {
    const garlic = findIngredient(version, ['garlic']);
    if (garlic && garlic.quantity !== null && garlic.unit !== 'to_taste') {
      const next = garlic.unit === 'clove' ? garlic.quantity + 1 : garlic.quantity * 1.5;
      pushIngredientChange(garlic, next, 'More');
    }
  } else if (/\b(less garlic|too garlicky|too much garlic)\b/i.test(lower)) {
    const garlic = findIngredient(version, ['garlic']);
    if (garlic && garlic.quantity !== null && garlic.unit !== 'to_taste') {
      pushIngredientChange(garlic, garlic.quantity * 0.5, 'Less');
    }
  }

  // 4. Sweetness
  if (/\b(too sweet|less sweet|less sugar|less honey)\b/i.test(lower)) {
    const sweet = findIngredient(version, ['sugar', 'honey', 'maple', 'syrup']);
    if (sweet && sweet.quantity !== null && sweet.unit !== 'to_taste') {
      pushIngredientChange(sweet, sweet.quantity * 0.75, 'Less');
    }
  } else if (/\b(more sweet|sweeter|needs sugar|more honey)\b/i.test(lower)) {
    const sweet = findIngredient(version, ['sugar', 'honey', 'maple', 'syrup']);
    if (sweet && sweet.quantity !== null && sweet.unit !== 'to_taste') {
      pushIngredientChange(sweet, sweet.quantity * 1.25, 'More');
    }
  }

  // 5. Acidity (lemon / lime)
  if (/\b(needs lemon|more lemon|needs lime|more lime|needs acid|a bit flat|needs brightness)\b/i.test(lower)) {
    const acid = findIngredient(version, ['lemon', 'lime', 'vinegar']);
    if (acid && acid.quantity !== null && acid.unit !== 'to_taste') {
      const next = acid.unit === 'piece' ? acid.quantity + 0.5 : acid.quantity * 1.5;
      pushIngredientChange(acid, next, 'More');
    } else {
      const lastStep = version.steps[version.steps.length - 1];
      if (lastStep && !usedTargets.has(`step:${lastStep.id}`)) {
        const nextText = `${lastStep.text.replace(/\.$/, '')}. Finish with a squeeze of lemon.`;
        usedTargets.add(`step:${lastStep.id}`);
        changes.push({
          target: 'step',
          targetId: lastStep.id,
          field: 'text',
          from: lastStep.text,
          to: nextText,
          label: 'Finish with a squeeze of lemon',
        });
      }
    }
  }

  // 6. Timing: undercooked / needed longer vs overcooked / burnt
  const needsLonger =
    /\b(needed longer|need longer|undercooked|underdone|raw|more time|another \d+|(?:needed|need)\s+\d+\s*(?:more\s+|extra\s+)?(?:min|mins|minute|minutes)|\d+\s+more\s+(?:min|mins|minute|minutes)|extra \d+ (?:min|mins|minute|minutes)|took longer|not done)\b/i.test(
      lower
    );
  const cookedTooLong =
    /\b(overcooked|burnt|burned|too long|a bit dry|too dry|slightly dry|charred)\b/i.test(lower);

  let touchedTimer = false;
  if (needsLonger) {
    const mainStep = findMainTimedStep(version);
    if (mainStep && typeof mainStep.timerSeconds === 'number') {
      const deltaMins = parseExtraMinutes(lower, 5);
      const nextSeconds = mainStep.timerSeconds + deltaMins * 60;
      const key = `step:${mainStep.id}:timer`;
      if (!usedTargets.has(key)) {
        usedTargets.add(key);
        touchedTimer = true;
        changes.push({
          target: 'step',
          targetId: mainStep.id,
          field: 'timerSeconds',
          from: mainStep.timerSeconds,
          to: nextSeconds,
          label: `Cook ${deltaMins} min longer (${formatTimerMins(mainStep.timerSeconds)} → ${formatTimerMins(nextSeconds)})`,
        });
      }
    }
  } else if (cookedTooLong) {
    const mainStep = findMainTimedStep(version);
    if (mainStep && typeof mainStep.timerSeconds === 'number') {
      const deltaMins = parseExtraMinutes(lower, 3);
      const nextSeconds = Math.max(60, mainStep.timerSeconds - deltaMins * 60);
      const key = `step:${mainStep.id}:timer`;
      if (!usedTargets.has(key) && nextSeconds !== mainStep.timerSeconds) {
        usedTargets.add(key);
        touchedTimer = true;
        changes.push({
          target: 'step',
          targetId: mainStep.id,
          field: 'timerSeconds',
          from: mainStep.timerSeconds,
          to: nextSeconds,
          label: `Check ${deltaMins} min earlier (${formatTimerMins(mainStep.timerSeconds)} → ${formatTimerMins(nextSeconds)})`,
        });
      }
    }
  }

  // 7. Sauce consistency
  if (/\b(too thick|very thick|reduced too much)\b/i.test(lower)) {
    const lastStep = version.steps[version.steps.length - 1];
    if (lastStep && !usedTargets.has(`step:${lastStep.id}`)) {
      const nextText = `${lastStep.text.replace(/\.$/, '')} — loosen with a splash of warm water if thick.`;
      usedTargets.add(`step:${lastStep.id}`);
      changes.push({
        target: 'step',
        targetId: lastStep.id,
        field: 'text',
        from: lastStep.text,
        to: nextText,
        label: 'Loosen with a splash of warm water',
      });
    }
  } else if (/\b(too thin|watery|too runny|runny)\b/i.test(lower)) {
    const simmerStep =
      version.steps.find((s) => /simmer|reduce|boil|sauce/i.test(s.text) && s.timerSeconds) ??
      findMainTimedStep(version);
    if (simmerStep && typeof simmerStep.timerSeconds === 'number' && !touchedTimer) {
      const nextSeconds = simmerStep.timerSeconds + 300;
      changes.push({
        target: 'step',
        targetId: simmerStep.id,
        field: 'timerSeconds',
        from: simmerStep.timerSeconds,
        to: nextSeconds,
        label: `Simmer 5 min longer to thicken (${formatTimerMins(simmerStep.timerSeconds)} → ${formatTimerMins(nextSeconds)})`,
      });
    }
  }

  if (changes.length === 0) {
    return null;
  }

  // Cross-dish pattern note when oven timing keeps running long
  let patternNote: string | undefined;
  if (needsLonger) {
    const pastLongCount = (context.pastCooks ?? []).filter(
      (c) =>
        c.dishId !== dishId &&
        typeof c.feedback === 'string' &&
        /\b(longer|undercooked|underdone|more time)\b/i.test(c.feedback)
    ).length;

    const existingOvenInsight = (context.patternInsights ?? []).find((p) => p.kind === 'oven');
    if (pastLongCount >= 1) {
      const total = pastLongCount + 1;
      patternNote = `Your last ${total} roasts and traybakes also ran long — might just be your oven.`;
    } else if (existingOvenInsight) {
      patternNote = existingOvenInsight.text;
    }
  }

  return {
    id: `prop-${dishId}-v${version.number + 1}-${Date.now()}`,
    dishId,
    baseVersionId: version.id,
    changes,
    reason: trimmed,
    confidence: changes.length > 0 ? 'high' : 'low',
    patternNote,
  };
}
