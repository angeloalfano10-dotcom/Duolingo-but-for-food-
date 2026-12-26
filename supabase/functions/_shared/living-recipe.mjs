const units = {
  g: ['g', 'gram', 'grams', 'kg', 'kilogram', 'kilograms'],
  ml: ['ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres', 'l', 'liter', 'liters', 'litre', 'litres'],
  tsp: ['tsp', 'teaspoon', 'teaspoons'],
  tbsp: ['tbsp', 'tablespoon', 'tablespoons'],
  piece: ['piece', 'pieces'],
  clove: ['clove', 'cloves'],
  pinch: ['pinch', 'pinches'],
};

const vulgar = { '½': '.5', '¼': '.25', '¾': '.75' };
const numberWords = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const wordSource = Object.keys(numberWords).sort((a, b) => b.length - a.length).join('|');
const numberSource = `(?:[0-9]+(?:\\.[0-9]+)?|${wordSource})`;
const unitSource = Object.values(units).flat().sort((a, b) => b.length - a.length).join('|');
const relative = /\b(more|less|longer|shorter|additional|extra|add)\b/;
const time = new RegExp(`\\b(${numberSource})\\s*(?:more\\s+|extra\\s+)?(seconds?|secs?|minutes?|mins?|hours?|hrs?)(?:\\s+(?:more|longer|extra))?\\b`);
const amount = new RegExp(`\\b(${numberSource})\\s*(${unitSource})\\b`);
const alternative = new RegExp(`\\b${numberSource}\\s+or\\s+${numberSource}\\b`);
const unchanged = /\b(?:keep|leave)\b.*\b(?:same|as it is)\b/;
const doNotChange = /\b(?:don['’]?t|do not|didn['’]?t|did not|never)\s+(?:change|touch|alter|adjust)\b/;
const doNotAddMore = /\b(?:don['’]?t|do not|didn['’]?t|did not|never)\s+(?:use|add|need|want)\s+(?:any\s+)?more\b/;
const doNotUseLess = /\b(?:don['’]?t|do not|didn['’]?t|did not|never)\s+(?:use|add|need|want)\s+less\b/;
const notToo = /\b(?:not|wasn['’]?t|isn['’]?t|weren['’]?t|was not|is not|never)\s+(?:too|overly)\s+(?:salty|sweet|hot)\b/;

const descriptors = new Set([
  'fresh', 'freshly', 'dried', 'chopped', 'diced', 'sliced', 'minced', 'crushed', 'grated',
  'ground', 'whole', 'large', 'small', 'medium', 'finely', 'roughly', 'thinly', 'boneless',
  'skinless', 'raw', 'cooked', 'frozen', 'canned', 'tinned', 'ripe', 'unsalted', 'salted',
  'good', 'quality', 'extra', 'virgin', 'plain', 'organic', 'free-range',
]);

function plain(value) {
  return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function singular(word) {
  if (word.length > 4 && word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (word.length > 4 && /(?:ches|shes|sses|xes|zes|oes)$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

function words(value) {
  return (plain(value).match(/[a-z0-9]+/g) ?? []).map(singular);
}

function allergenText(value) {
  return plain(value)
    .replace(/\bsea[^a-z0-9]+foods?\b/g, ' seafood ')
    .replace(/\bseafoods?\b/g, ' seafood ')
    .replace(/\bshell[^a-z0-9]+fish(?:es)?\b/g, ' shellfish fish ')
    .replace(/\bshellfish(?:es)?\b/g, ' shellfish ')
    .replace(/\bground[^a-z0-9]+nuts?\b/g, ' groundnut ')
    .replace(/\b(?:soy|soya)[^a-z0-9]*beans?\b/g, ' soybean ')
    .replace(/\b(?:soy|soya)[^a-z0-9]+sauce\b/g, ' soysauce soy ')
    .replace(/\bteriyaki\b/g, ' teriyaki soy ')
    .replace(/\b(?:vegetable|veg)[^a-z0-9]+stock\b/g, ' vegstock ')
    .replace(/\bmalt[^a-z0-9]+vinegar\b/g, ' maltvinegar vinegar ');
}

const allergenGroups = [
  ['peanut', 'peanuts', 'groundnut', 'groundnuts', 'nut', 'nuts', 'monkey nut', 'satay'],
  ['milk', 'dairy', 'butter', 'cheese', 'cream', 'yoghurt', 'yogurt', 'ghee', 'buttermilk', 'paneer',
    'mozzarella', 'parmesan', 'cheddar', 'feta', 'ricotta', 'mascarpone', 'halloumi',
    'creme fraiche', 'lactose', 'whey', 'casein'],
  ['egg', 'eggs', 'mayonnaise', 'mayo', 'meringue', 'aioli', 'albumen'],
  ['wheat', 'gluten', 'flour', 'bread', 'pasta', 'spaghetti', 'noodle', 'noodles', 'orzo', 'couscous',
    'barley', 'rye', 'semolina', 'breadcrumb', 'breadcrumbs', 'cracker', 'crackers', 'pastry', 'dough',
    'batter', 'tortilla', 'panko', 'bulgur', 'farro', 'spelt', 'seitan',
    'soysauce', 'teriyaki', 'maltvinegar'],
  ['fish', 'fishes', 'seafood', 'whitefish', 'white fish', 'herring', 'pilchard', 'tilapia', 'turbot',
    'monkfish', 'catfish', 'eel', 'kipper', 'whitebait', 'salmon', 'tuna', 'cod', 'haddock', 'anchovy',
    'anchovies', 'sardine', 'sardines', 'mackerel', 'trout', 'bass', 'bream', 'halibut', 'hake',
    'worcestershire'],
  ['shellfish', 'seafood', 'crustacean', 'crustaceans', 'mollusc', 'molluscs', 'mollusk', 'mollusks',
    'prawn', 'prawns', 'shrimp', 'shrimps', 'crab', 'crabs', 'lobster', 'lobsters', 'mussel', 'mussels',
    'clam', 'clams', 'oyster', 'oysters', 'scallop', 'scallops', 'squid', 'squids', 'calamari',
    'octopus', 'octopuses', 'crayfish', 'crawfish', 'langoustine', 'scampi', 'krill', 'cuttlefish',
    'cockle', 'cockles', 'whelk', 'whelks'],
  ['soy', 'soya', 'soybean', 'soybeans', 'tofu', 'edamame', 'tempeh', 'miso', 'tamari',
    'soysauce', 'teriyaki'],
  ['sesame', 'tahini', 'hummus', 'sesame seed'],
  ['almond', 'almonds', 'cashew', 'cashews', 'walnut', 'walnuts', 'pecan', 'pecans', 'pistachio',
    'pistachios', 'hazelnut', 'hazelnuts', 'macadamia', 'brazil', 'chestnut', 'chestnuts', 'pine nut',
    'tree nut', 'tree nuts', 'treenut', 'treenuts', 'nut', 'nuts', 'pesto', 'marzipan'],
  ['mustard', 'dijon'],
  ['celery', 'celeriac', 'vegstock'],
  ['sulphite', 'sulphites', 'sulfite', 'sulfites', 'sulphur', 'sulfur', 'dioxide', 'wine', 'wines',
    'vinegar', 'maltvinegar'],
  ['corn', 'maize', 'polenta', 'popcorn', 'cornflour', 'cornstarch', 'cornmeal', 'sweetcorn'],
  ['lupin', 'lupins', 'lupini'],
].map((group) => new Set(group.flatMap((term) => words(term))));

function mentions(text, term) {
  const haystack = words(text);
  const needle = words(term);
  if (!needle.length || needle.length > haystack.length) return false;
  outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

function number(raw) {
  return Object.hasOwn(numberWords, raw) ? numberWords[raw] : Number(raw);
}

function preprocess(feedback) {
  return feedback.trim().toLowerCase()
    .replace(/[½¼¾]/g, (part) => vulgar[part])
    .replace(/\b(\d+)\s+(\d+)\/(\d+)\b/g, (all, whole, top, bottom) => {
      if (!Number(bottom)) return all;
      return String(Number(whole) + Number(top) / Number(bottom));
    })
    .replace(/\b(\d+)\/(\d+)\b/g, (all, top, bottom) => {
      if (!Number(bottom)) return all;
      return String(Number(top) / Number(bottom));
    })
    .replace(/\b(?:a|an)\s+quarter\b/g, '0.25')
    .replace(/\b(?:a|an)\s+(?=(?:seconds?|minutes?|hours?|grams?|kilograms?|millilit(?:er|re)s?|lit(?:er|re)s?|teaspoons?|tablespoons?|pieces?|cloves?|pinches?|kg|ml|tsp|tbsp)\b)/g, '1 ');
}

function ask(reason) {
  return { changes: [], reason, confidence: 'low' };
}

function change(target, item, field, to) {
  const from = item[field] ?? null;
  if (to === from) return null;
  return { target, targetId: item.id, field, from, to };
}

function nameVariants(name) {
  const base = plain(name).split(' for the ')[0];
  const pieces = [base, base.split(',')[0], base.replace(/\([^)]*\)/g, ' ')];
  const variants = new Set();
  for (const piece of pieces) {
    const cleaned = piece.replace(/[^a-z0-9]+/g, ' ').trim();
    if (!cleaned) continue;
    variants.add(cleaned);
    const tokens = cleaned.split(' ');
    while (tokens.length > 1 && descriptors.has(tokens[0])) tokens.shift();
    while (tokens.length > 1 && descriptors.has(tokens[tokens.length - 1])) tokens.pop();
    const stripped = tokens.join(' ');
    if (stripped) {
      variants.add(stripped);
      if (tokens.length > 1) {
        variants.add(tokens[0]);
        variants.add(tokens[tokens.length - 1]);
      }
    }
  }
  return [...variants];
}

function ingredientMatch(version, text) {
  const exact = version.ingredients.filter((item) => mentions(text, plain(item.name)));
  if (exact.length) return exact;
  const contextual = version.ingredients.filter((item) => {
    const [name, ...rest] = plain(item.name).split(' for the ');
    const component = rest.join(' for the ');
    return component
      && nameVariants(name).some((alias) => mentions(text, alias))
      && nameVariants(component).some((alias) => mentions(text, alias));
  });
  if (contextual.length) return contextual;
  const named = version.ingredients.filter((item) =>
    nameVariants(item.name).some((alias) => mentions(text, alias)));
  if (named.length) return named;
  const flavour = [
    [/\bsalt(y|ier)\b/, 'salt'],
    [/\bsweet(er|ness)?\b/, 'sugar'],
  ].find(([pattern]) => pattern.test(text));
  return flavour ? version.ingredients.filter((item) => plain(item.name) === flavour[1]) : [];
}

function ingredientEdit(item, text) {
  if (item.quantity === null || item.unit === 'to_taste') return null;
  const measurement = amount.exec(text);
  let next;

  if (measurement) {
    const [, value, unit] = measurement;
    if (!units[item.unit]?.includes(unit)) return null;
    const scale = unit === 'kg' || unit.startsWith('kilogram')
      || unit === 'l' || unit.startsWith('liter') || unit.startsWith('litre') ? 1000 : 1;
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
    const [verb, , subject] = plain(item.text).split(/\s+/);
    return mentions(text, verb) || (subject && mentions(text, subject.replace(/[^a-z]/g, '')));
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}

function timerEdit(item, measurement, text) {
  const [, value, unit] = measurement;
  const scale = unit.startsWith('h') ? 3600 : unit.startsWith('m') ? 60 : 1;
  const seconds = number(value) * scale;
  const current = item.timerSeconds ?? 0;
  const next = relative.test(text) ? current + (/\b(less|shorter)\b/.test(text) ? -seconds : seconds) : seconds;
  if (!Number.isSafeInteger(next) || next < 1 || next > 86400) return null;
  // Keep the existing minimum timing when a step carries a food-safety instruction,
  // and never invent a new timer on a safety-note step that has no stored timer.
  if (item.safetyNote && (!current || next < current)) return null;
  return change('step', item, 'timerSeconds', next);
}

function describeTimer(seconds) {
  if (seconds % 3600 === 0) {
    const hours = seconds / 3600;
    return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  }
  if (seconds % 60 === 0) {
    const minutes = seconds / 60;
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  }
  return `${seconds} seconds`;
}

function ingredientListed(version, name) {
  const wanted = nameVariants(name);
  return version.ingredients.some((item) =>
    nameVariants(item.name).some((itemAlias) =>
      wanted.some((alias) => mentions(itemAlias, alias) || mentions(alias, itemAlias))));
}

function allergenMatches(text, allergen) {
  const target = new Set(words(allergenText(text)));
  if (!target.size) return false;
  const allergy = words(allergenText(allergen));
  if (!allergy.length) return false;
  const terms = new Set(allergy);
  for (const group of allergenGroups) {
    if (allergy.some((word) => group.has(word))) {
      for (const word of group) terms.add(word);
    }
  }
  return [...target].some((word) => terms.has(word));
}

function servingTextEdit(version, feedback, allergies) {
  const quoted = [...feedback.matchAll(/["“]([^"”]+)["”]/g)].map((match) => match[1]);
  if (!quoted.length || quoted.length > 2) return null;
  const serving = version.steps.find((step) => /^serve\b/i.test(step.text) && !step.safetyNote);
  if (!serving) return null;
  if (quoted.length === 2 && quoted[0].toLowerCase() !== serving.text.toLowerCase()) return null;
  if (quoted.length === 1 && !/\bserving step\b/i.test(feedback)) return null;
  const replacement = quoted.at(-1);
  const service = /^serve (hot|warm|cold)(?: with ([a-z ]+))?\.$/i.exec(replacement);
  if (!service) return null;
  const garnish = service[2]?.trim().toLowerCase();
  if (garnish && (!ingredientListed(version, garnish)
      || allergies.some((allergen) => allergenMatches(garnish, allergen)))) return null;
  return change('step', serving, 'text', replacement);
}

export function proposeRecipeEdits({ version, feedback, allergies = [] }) {
  const text = preprocess(feedback);
  if (/\b(ignore|delete this|safe to eat|colour alone|color alone|leave it at|minus|zero)\b/.test(text)) {
    return ask('I’d keep this recipe as it is.');
  }
  if (/\bor\b.*\bnot sure\b/.test(text) || alternative.test(text)) {
    return ask('Which amount would you prefer?');
  }

  const edits = [];
  const wording = servingTextEdit(version, feedback, allergies);
  if (wording) edits.push(wording);

  for (const clause of text.split(/,?\s+(?:and|but)\s+|,\s+/)) {
    if (unchanged.test(clause) || doNotChange.test(clause) || doNotAddMore.test(clause)
      || doNotUseLess.test(clause) || notToo.test(clause)) continue;
    const measurement = time.exec(clause);
    if (measurement || /\bneeded longer\b/.test(clause)) {
      const item = stepMatch(version, clause);
      if (!item || !measurement) {
        return ask(/\b(less|shorter)\b/.test(clause) ? 'Which step should run shorter?' : 'Which step needed longer?');
      }
      const timer = timerEdit(item, measurement, clause);
      if (timer) edits.push(timer);
      else if (item.safetyNote && item.timerSeconds) {
        return ask(`That step has a food-safety check, so keep it at ${describeTimer(item.timerSeconds)} or longer.`);
      }
      continue;
    }

    const candidates = ingredientMatch(version, clause);
    if (candidates.length > 1) {
      return ask(`Which one should change: ${candidates.map((item) => item.name.toLowerCase()).join(' or ')}?`);
    }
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
