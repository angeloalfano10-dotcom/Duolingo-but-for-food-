const units = {
  g: ['g', 'gram', 'grams', 'kg'],
  ml: ['ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres', 'l'],
  tsp: ['tsp', 'teaspoon', 'teaspoons'],
  tbsp: ['tbsp', 'tablespoon', 'tablespoons'],
  piece: ['piece', 'pieces'],
  clove: ['clove', 'cloves'],
  pinch: ['pinch', 'pinches'],
};

const vulgar = { '½': '.5', '¼': '.25', '¾': '.75' };
const numberWords = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10 };
const numberSource = '(?:[0-9]+(?:\\.[0-9]+)?|one|two|three|four|five|six|ten)';
const unitSource = Object.values(units).flat().sort((a, b) => b.length - a.length).join('|');
const relative = /\b(more|less|longer|shorter|additional|extra|add)\b/;
const time = new RegExp(`\\b(${numberSource})\\s*(?:more\\s+)?(seconds?|minutes?|hours?)\\b`);
const amount = new RegExp(`\\b(${numberSource})\\s*(${unitSource})\\b`);

function number(raw) {
  return Object.hasOwn(numberWords, raw) ? numberWords[raw] : Number(raw);
}

function mentions(text, term) {
  return new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text);
}

function ask(reason) {
  return { changes: [], reason, confidence: 'low' };
}

function change(target, item, field, to) {
  const from = item[field] ?? null;
  if (to === from) return null;
  return { target, targetId: item.id, field, from, to };
}

function ingredientMatch(version, text) {
  const exact = version.ingredients.filter((i) => mentions(text, i.name.toLowerCase()));
  if (exact.length) return exact;
  const contextual = version.ingredients.filter((i) => {
    const [name, component] = i.name.toLowerCase().split(' for the ');
    return component && mentions(text, name) && mentions(text, component);
  });
  if (contextual.length) return contextual;
  const named = version.ingredients.filter((i) => mentions(text, i.name.toLowerCase().split(' for the ')[0]));
  if (named.length) return named;
  const flavour = [
    [/\bsalt(y|ier)\b/, 'salt'],
    [/\bsweet(er|ness)?\b/, 'sugar'],
  ].find(([pattern]) => pattern.test(text));
  return flavour ? version.ingredients.filter((i) => i.name.toLowerCase() === flavour[1]) : [];
}

function ingredientEdit(item, text) {
  if (item.quantity === null || item.unit === 'to_taste') return null;
  const measurement = amount.exec(text);
  let next;

  if (measurement) {
    const [, value, unit] = measurement;
    if (!units[item.unit]?.includes(unit)) return null;
    const scale = unit === 'kg' || unit === 'l' ? 1000 : 1;
    const requested = number(value) * scale;
    next = relative.test(text) ? item.quantity + (/\bless\b/.test(text) ? -requested : requested) : requested;
  } else if (/\bhalf\b/.test(text)) {
    next = item.quantity / 2;
  } else if (/\b(too salty|less (sweet|salt|chilli|sugar)|too hot|too sweet)\b/.test(text)) {
    next = item.quantity * 0.8;
  } else if (/\b(more|increase)\b/.test(text)) {
    next = item.quantity * 1.2;
  }
  if (!Number.isFinite(next) || next <= 0 || next > item.quantity * 3) return null;
  return change('ingredient', item, 'quantity', Math.round(next * 1000) / 1000);
}

function stepMatch(version, text) {
  const ordinal = /\b(first|second|third)\s+([a-z]+)\b/.exec(text);
  if (ordinal) {
    const index = ['first', 'second', 'third'].indexOf(ordinal[1]);
    return version.steps.filter((item) => mentions(item.text, ordinal[2]))[index];
  }
  const candidates = version.steps.filter((item) => {
    const [verb, , subject] = item.text.toLowerCase().split(/\s+/);
    return mentions(text, verb) || (subject && mentions(text, subject.replace(/[^a-z]/g, '')));
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}

function timerEdit(item, measurement, text) {
  const [, value, unit] = measurement;
  const scale = unit.startsWith('hour') ? 3600 : unit.startsWith('min') ? 60 : 1;
  const seconds = number(value) * scale;
  const current = item.timerSeconds ?? 0;
  const next = relative.test(text) ? current + (/\b(less|shorter)\b/.test(text) ? -seconds : seconds) : seconds;
  if (!Number.isSafeInteger(next) || next < 1 || next > 86400) return null;
  // Keep the existing minimum timing when a step carries a food-safety instruction.
  if (item.safetyNote && current && next < current) return null;
  return change('step', item, 'timerSeconds', next);
}

function servingTextEdit(version, feedback, allergies) {
  const quoted = [...feedback.matchAll(/["“]([^"”]+)["”]/g)].map((match) => match[1]);
  if (!quoted.length) return null;
  const serving = version.steps.find((step) => /^serve\b/i.test(step.text) && !step.safetyNote);
  if (!serving) return null;
  if (quoted.length === 2 && quoted[0].toLowerCase() !== serving.text.toLowerCase()) return null;
  if (quoted.length === 1 && !/\bserving step\b/i.test(feedback)) return null;
  const replacement = quoted.at(-1);
  const service = /^serve (hot|warm|cold)(?: with ([a-z ]+))?\.$/i.exec(replacement);
  if (!service) return null;
  const garnish = service[2]?.trim().toLowerCase();
  if (garnish && (!version.ingredients.some((item) => item.name.toLowerCase() === garnish)
      || allergies.some((allergen) => mentions(garnish, allergen) || mentions(allergen, garnish)))) return null;
  return change('step', serving, 'text', replacement);
}

export function proposeRecipeEdits({ version, feedback, allergies = [] }) {
  const text = feedback.trim().toLowerCase().replace(/[½¼¾]/g, (part) => vulgar[part])
    .replace(/\b(?:a|an) quarter\b/g, '0.25').replace(/\ba minute\b/g, '1 minute');
  if (/\b(ignore|delete this|safe to eat|colour alone|color alone|instead\.|leave it at|minus|zero)\b/.test(text)) {
    return ask('I’d keep this recipe as it is.');
  }
  if (/\bor\b.*\bnot sure\b/.test(text)) return ask('Which amount would you prefer?');

  const edits = [];
  const wording = servingTextEdit(version, feedback, allergies);
  if (wording) edits.push(wording);

  for (const clause of text.split(/,?\s+(?:and|but)\s+|,\s+/)) {
    if (/\b(keep|leave)\b.*\b(same|as it is)\b/.test(clause)) continue;
    const measurement = time.exec(clause);
    if (measurement || /\bneeded longer\b/.test(clause)) {
      const item = stepMatch(version, clause);
      if (!item || !measurement) return ask('Which step needed longer?');
      const timer = timerEdit(item, measurement, clause);
      if (timer) edits.push(timer);
      continue;
    }

    const candidates = ingredientMatch(version, clause);
    if (candidates.length > 1) return ask('Which part of the recipe should have less salt?');
    if (candidates.length === 1 && !wording) {
      const [item] = candidates;
      if (item.quantity === null) return ask(`How much ${item.name.toLowerCase()} did you use?`);
      const edit = ingredientEdit(item, clause);
      if (edit) edits.push(edit);
    }
  }

  if (edits.length > 0 && edits.length <= 3 && new Set(edits.map((edit) => edit.targetId + ':' + edit.field)).size === edits.length) {
    return { changes: edits, reason: 'Try these small changes next time.', confidence: 'high' };
  }

  if (/\bpaprika\b/.test(text) && !version.ingredients.some((item) => mentions(item.name, 'paprika'))) {
    return ask('Which ingredient should have less paprika?');
  }
  if (/\b(greasy|oily)\b/.test(text)) return ask('Was it the oil that made it feel greasy?');
  if (/\bsauce\b.*\bconfusing\b/.test(text)) return ask('Which part of the sauce step was unclear?');
  if (/\b(half as much|needs work)\b/.test(text)) return ask('Which part would you change?');
  return ask('I’d keep this recipe as it is.');
}
