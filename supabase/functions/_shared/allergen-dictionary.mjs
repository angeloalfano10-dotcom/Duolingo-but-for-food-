// One maintained allergen dictionary shared by C4 living recipes and C6 Tonight.
// The C6 SQL migration (20261226164000_allergen_dictionary.sql) is generated from these
// definitions; supabase/scripts/generate-allergen-migration.mjs rewrites its generated blocks
// and supabase/functions/tests/allergen-dictionary.test.mjs keeps the two in sync.
//
// This is a conservative filter, not a guarantee. A dish whose ingredient list contains a
// matching word is excluded for that allergy, and all output reminds the cook to check labels
// and avoid cross-contamination.

export const ALLERGEN_REMINDER =
  'Check product labels for hidden allergens and avoid cross-contamination.';

// Spelling/punctuation normalisation applied to both allergy text and food text before matching.
// The sql string is the PostgreSQL POSIX regex form; js is the equivalent JavaScript RegExp.
export const TEXT_ALIAS_RULES = [
  {
    sql: '\\m(?:seafoods?|sea[^[:alnum:]]+foods?)\\M',
    js: /\b(?:seafoods?|sea[^a-z0-9]+foods?)\b/g,
    replacement: ' seafood ',
  },
  {
    sql: '\\mshellfish(?:es)?\\M',
    js: /\bshellfish(?:es)?\b/g,
    replacement: ' shellfish ',
  },
  {
    sql: '\\mshell[^[:alnum:]]+fish(?:es)?\\M',
    js: /\bshell[^a-z0-9]+fish(?:es)?\b/g,
    replacement: ' shellfish fish ',
  },
  {
    sql: '\\mground[^[:alnum:]]+nuts?\\M',
    js: /\bground[^a-z0-9]+nuts?\b/g,
    replacement: ' groundnut ',
  },
  {
    sql: '\\m(?:soy|soya)[^[:alnum:]]*beans?\\M',
    js: /\b(?:soy|soya)[^a-z0-9]*beans?\b/g,
    replacement: ' soybean ',
  },
  {
    sql: '\\mza[^[:alnum:]]?atar\\M',
    js: /\bza['’]?atar\b/g,
    replacement: ' zaatar ',
  },
];

// Terms are singular base words or short phrases. Multi-word phrases are matched as a single
// compound token (soy_sauce, dried_apricot) so generic words such as "sauce" do not leak into
// unrelated allergies.
export const ALLERGEN_GROUPS = [
  {
    id: 'peanut',
    terms: [
      'peanut', 'peanuts', 'groundnut', 'groundnuts', 'monkey nut', 'monkey nuts',
      'nut', 'nuts', 'satay', 'peanut butter', 'peanut flour', 'peanut oil',
    ],
  },
  {
    id: 'dairy',
    terms: [
      'milk', 'dairy', 'butter', 'cheese', 'cream', 'yoghurt', 'yogurt', 'ghee',
      'buttermilk', 'paneer', 'creme fraiche', 'lactose', 'whey', 'casein', 'caseinate',
      'milk powder', 'custard', 'buttercream', 'ice cream', 'milk chocolate',
      'condensed milk', 'evaporated milk', 'kefir', 'quark', 'fromage frais', 'curd', 'labneh',
      'mozzarella', 'parmesan', 'cheddar', 'feta', 'ricotta', 'mascarpone', 'halloumi',
      'brie', 'camembert', 'stilton', 'gorgonzola', 'roquefort', 'blue cheese', 'goat cheese',
      'cream cheese', 'pecorino', 'romano', 'gruyere', 'emmental', 'gouda', 'edam',
      'manchego', 'raclette', 'burrata', 'bechamel', 'tzatziki', 'pesto',
    ],
  },
  {
    id: 'egg',
    terms: [
      'egg', 'eggs', 'mayonnaise', 'mayo', 'meringue', 'aioli', 'albumen', 'albumin',
      'egg white', 'egg yolk', 'hollandaise', 'custard', 'nougat', 'lemon curd',
      'fresh pasta', 'egg pasta', 'egg noodle', 'egg wash', 'batter', 'battered', 'breaded',
    ],
  },
  {
    id: 'gluten',
    terms: [
      'wheat', 'gluten', 'flour', 'bread', 'pasta', 'spaghetti', 'noodle', 'couscous',
      'barley', 'rye', 'semolina', 'breadcrumb', 'pastry', 'dough', 'batter', 'battered',
      'breaded', 'tortilla', 'panko', 'bulgur', 'farro', 'spelt', 'seitan',
      'orzo', 'penne', 'fusilli', 'macaroni', 'tagliatelle', 'lasagne', 'lasagna', 'gnocchi',
      'udon', 'ramen', 'vermicelli', 'soy sauce', 'soya sauce', 'teriyaki', 'teriyaki sauce',
      'hoisin', 'hoisin sauce', 'oyster sauce', 'malt', 'malt extract', 'malt vinegar',
      'barley malt', 'beer', 'ale', 'lager', 'stout', 'stock', 'broth', 'bouillon',
      'stock cube', 'gravy', 'gravy granules', 'cous cous', 'wheat flour', 'wholemeal',
      'wholewheat', 'sourdough', 'crouton', 'stuffing', 'sausage', 'sausage meat',
      'cake', 'biscuit', 'cookie',
    ],
  },
  {
    id: 'fish',
    terms: [
      'fish', 'fishes', 'seafood', 'whitefish', 'white fish', 'herring', 'pilchard',
      'tilapia', 'turbot', 'monkfish', 'catfish', 'eel', 'kipper', 'whitebait', 'salmon',
      'tuna', 'cod', 'haddock', 'anchovy', 'anchovies', 'sardine', 'sardines', 'mackerel',
      'trout', 'bass', 'bream', 'sole', 'halibut', 'hake', 'pollock', 'snapper', 'swordfish',
      'coley', 'saithe', 'plaice', 'lemon sole', 'dab', 'gurnard', 'mullet', 'red mullet',
      'roe', 'caviar', 'fish sauce', 'fish stock', 'worcestershire sauce', 'worcestershire',
      'caesar dressing', 'caesar', 'puttanesca', 'surimi', 'dashi', 'bonito',
      'anchovy essence', 'seafood stick', 'crab stick', 'fish finger', 'fish cake',
    ],
  },
  {
    id: 'shellfish',
    terms: [
      'shellfish', 'seafood', 'crustacean', 'crustaceans', 'mollusc', 'molluscs',
      'mollusk', 'mollusks', 'prawn', 'shrimp', 'crab', 'lobster', 'mussel', 'clam',
      'oyster', 'scallop', 'squid', 'calamari', 'octopus', 'crayfish', 'crawfish',
      'langoustine', 'scampi', 'krill', 'cuttlefish', 'cockle', 'whelk', 'barnacle',
      'oyster sauce', 'shrimp paste', 'prawn paste', 'belacan', 'crab stick', 'seafood stick',
    ],
  },
  {
    id: 'soy',
    terms: [
      'soy', 'soya', 'soybean', 'soybeans', 'soy bean', 'soy beans', 'tofu', 'edamame',
      'tempeh', 'miso', 'tamari', 'soy sauce', 'soya sauce', 'teriyaki', 'teriyaki sauce',
      'hoisin', 'hoisin sauce', 'soy lecithin', 'soya lecithin', 'natto', 'okara',
      'bean curd', 'soy protein', 'textured vegetable protein', 'tvp',
    ],
  },
  {
    id: 'sesame',
    terms: [
      'sesame', 'tahini', 'sesame seed', 'sesame oil', 'sesame paste', 'hummus', 'houmous',
      'humus', 'halva', 'halvah', 'gomasio', 'zaatar', 'dukkah', 'duqqa', 'benne',
    ],
  },
  {
    id: 'tree_nut',
    terms: [
      'almond', 'cashew', 'walnut', 'pecan', 'pistachio', 'hazelnut', 'macadamia', 'brazil',
      'brazil nut', 'chestnut', 'pine nut', 'tree nut', 'treenut', 'nut', 'nuts',
      'pesto', 'romesco', 'marzipan', 'praline', 'frangipane', 'nougat', 'baklava',
      'amaretto', 'almond flour', 'almond meal', 'almond milk', 'nut butter', 'mixed nuts',
      'gianduja', 'dacquoise', 'nutella',
    ],
  },
  {
    id: 'mustard',
    terms: [
      'mustard', 'dijon', 'wholegrain mustard', 'english mustard', 'mustard seed',
      'mustard powder', 'mustard oil', 'mustard sauce', 'honey mustard',
    ],
  },
  {
    id: 'celery',
    terms: [
      'celery', 'celeriac', 'celery salt', 'celery seed', 'stock', 'broth', 'bouillon',
      'stock cube', 'stock pot',
    ],
  },
  {
    id: 'sulphite',
    terms: [
      'sulphite', 'sulfite', 'sulphur', 'sulfur', 'sulphur dioxide', 'sulfur dioxide',
      'wine', 'vinegar', 'malt vinegar', 'cider vinegar', 'sausage', 'chorizo', 'salami',
      'bacon', 'ham', 'prosciutto', 'pancetta', 'pepperoni', 'sausage meat', 'dried fruit',
      'dried apricot', 'raisin', 'sultana', 'currant', 'prune', 'dried tomato',
      'sun-dried tomato', 'pickle', 'cider', 'beer',
    ],
  },
  {
    id: 'corn',
    terms: [
      'corn', 'maize', 'polenta', 'popcorn', 'cornflour', 'cornstarch', 'cornmeal',
      'sweetcorn', 'corn syrup', 'corn tortilla',
    ],
  },
  {
    id: 'lupin',
    terms: ['lupin', 'lupins', 'lupini', 'lupin flour', 'lupin bean'],
  },
];

function plain(value) {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/ß/g, 'ss')
    .toLowerCase();
}

function singular(word) {
  if (word.length > 4 && word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (word.length > 4 && /(?:ches|shes|sses|xes|zes|oes)$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !/(?:ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

function phraseWords(term) {
  return (plain(term).match(/[a-z0-9]+/g) ?? []).map(singular);
}

const GROUPS = ALLERGEN_GROUPS.map(({ id, terms }) => {
  const singles = new Set();
  const compounds = new Set();
  for (const term of terms) {
    const ws = phraseWords(term);
    if (ws.length === 0) continue;
    if (ws.length === 1) singles.add(ws[0]);
    else compounds.add(ws.join('_'));
  }
  return {
    id,
    singleTerms: [...singles],
    compoundTokens: [...compounds].sort(),
  };
});

const COMPOUND_PHRASES = new Map();
for (const group of GROUPS) {
  for (const token of group.compoundTokens) {
    const words = token.split('_');
    COMPOUND_PHRASES.set(words.join(' '), token);
  }
}

function compoundPattern(words) {
  const parts = words.map((word, index) => {
    const safe = word.replace(/[^a-z0-9]/g, '');
    if (index === words.length - 1) return `${safe}(?:es|s)?`;
    return safe;
  });
  return `\\m${parts.join('[^[:alnum:]]+')}\\M`;
}

export const COMPOUND_DEFINITIONS = [...COMPOUND_PHRASES.entries()]
  .map(([phrase, token]) => ({
    token,
    phrase,
    pattern: compoundPattern(phrase.split(' ')),
  }))
  .sort((a, b) => (a.token < b.token ? -1 : a.token > b.token ? 1 : 0));

function normaliseText(value) {
  let text = plain(value);
  for (const rule of TEXT_ALIAS_RULES) {
    text = text.replace(rule.js, rule.replacement);
  }
  return ` ${text.replace(/[^a-z0-9]+/g, ' ')} `;
}

export function allergenTokens(value) {
  const words = (normaliseText(value).trim().match(/[a-z0-9]+/g) ?? []).map(singular);
  const tokens = new Set(words);
  for (const { token } of COMPOUND_DEFINITIONS) {
    const needle = token.split('_');
    if (needle.length === 0 || needle.length > words.length) continue;
    outer: for (let i = 0; i <= words.length - needle.length; i += 1) {
      for (let j = 0; j < needle.length; j += 1) {
        if (words[i + j] !== needle[j]) continue outer;
      }
      tokens.add(token);
      break;
    }
  }
  return tokens;
}

export function allergenGroupDefinitions() {
  return GROUPS.map((group) => ({
    id: group.id,
    singleTerms: [...group.singleTerms],
    compoundTokens: [...group.compoundTokens],
  }));
}

export function allergenTermTokens(allergy) {
  const direct = allergenTokens(allergy);
  const terms = new Set(direct);
  for (const group of GROUPS) {
    const groupTokens = [...group.singleTerms, ...group.compoundTokens];
    if (groupTokens.some((token) => direct.has(token))) {
      for (const token of groupTokens) terms.add(token);
    }
  }
  return terms;
}

export function matchesAllergen(text, allergy) {
  const target = allergenTokens(text);
  if (target.size === 0) return false;
  const terms = allergenTermTokens(allergy);
  if (terms.size === 0) return false;
  for (const token of target) {
    if (terms.has(token)) return true;
  }
  return false;
}
