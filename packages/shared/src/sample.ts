// Sample data for every screen in design/screens.png, plus empty, long-text and error cases.
// The screens build against this through createSampleApi() until the real data is ready
// (TASKS.md section 1, rule 3).

import type {
  Cook,
  Dish,
  ListItem,
  LookAnswer,
  Person,
  Proposal,
  Version,
} from './types.js';

export const HOUSEHOLD_ID = 'hh_home';
export const HOUSEHOLD_NAME = 'Home';

// --- Your table (table.png) ---

export const SAMPLE_PEOPLE: Person[] = [
  {
    id: 'p_ben',
    name: 'Ben',
    allergies: [],
    dislikes: ['blue cheese'],
    loves: ['prawns', 'curries'],
  },
  {
    id: 'p_sam',
    name: 'Sam',
    allergies: ['peanuts'],
    dislikes: ['mushrooms'],
    loves: ['roast chicken'],
  },
  {
    id: 'p_angelo',
    name: 'Angelo',
    allergies: [],
    dislikes: [],
    loves: [],
  },
];

// --- Cookbook and calendar (book.png) ---

export const SAMPLE_DISHES: Dish[] = [
  {
    id: 'd_prawn',
    householdId: HOUSEHOLD_ID,
    name: 'Prawn spaghetti',
    photoUrl: 'sample://photos/prawn-spaghetti.jpg',
    sourceUrl: 'https://example.com/prawn-spaghetti',
    currentVersionId: 'v_prawn_2',
    timesMade: 2,
    lastMadeAt: '2026-12-08T19:20:00Z',
  },
  {
    id: 'd_roast',
    householdId: HOUSEHOLD_ID,
    name: 'Roast chicken',
    photoUrl: 'sample://photos/roast-chicken.jpg',
    currentVersionId: 'v_roast_2',
    timesMade: 7,
    lastMadeAt: '2026-12-24T18:05:00Z',
  },
  {
    id: 'd_curry',
    householdId: HOUSEHOLD_ID,
    name: 'Chickpea curry',
    photoUrl: 'sample://photos/chickpea-curry.jpg',
    currentVersionId: 'v_curry_1',
    timesMade: 3,
    lastMadeAt: '2026-12-20T19:40:00Z',
  },
  {
    id: 'd_pork',
    householdId: HOUSEHOLD_ID,
    name: 'Slow-roasted pork shoulder with fennel, chilli and burnt lemon',
    currentVersionId: 'v_pork_1',
    timesMade: 1,
    lastMadeAt: '2026-11-29T17:10:00Z',
  },
  {
    id: 'd_toast',
    householdId: HOUSEHOLD_ID,
    name: 'Cheese on toast',
    currentVersionId: 'v_toast_1',
    timesMade: 0,
  },
];

export const SAMPLE_VERSIONS: Version[] = [
  {
    id: 'v_prawn_1',
    dishId: 'd_prawn',
    number: 1,
    servings: 2,
    minutes: 25,
    ingredients: [
      { id: 'ing_prawn_prawns', name: 'Prawns', quantity: 300, unit: 'g', estimated: false },
      { id: 'ing_prawn_spaghetti', name: 'Spaghetti', quantity: 200, unit: 'g', estimated: false },
      { id: 'ing_prawn_tomatoes', name: 'Cherry tomatoes', quantity: 250, unit: 'g', estimated: false },
      { id: 'ing_prawn_parsley', name: 'Parsley', quantity: null, unit: 'piece', estimated: true },
      { id: 'ing_prawn_garlic', name: 'Garlic', quantity: 3, unit: 'clove', estimated: false },
      { id: 'ing_prawn_oil', name: 'Olive oil', quantity: 3, unit: 'tbsp', estimated: false },
      { id: 'ing_prawn_salt', name: 'Salt', quantity: 2, unit: 'tsp', estimated: false },
    ],
    steps: [
      {
        id: 'step_prawn_boil',
        text: 'Boil the spaghetti in well-salted water.',
        why: 'Salty water seasons the pasta all the way through.',
        timerSeconds: 540,
        lookFor: 'Tender with a little bite left.',
      },
      {
        id: 'step_prawn_fry',
        text: 'Fry the garlic in the oil, then add the prawns and tomatoes.',
        lookFor: 'The prawns should turn pink all over.',
        safetyNote: 'Check the prawns reach 63°C (145°F) in the thickest part.',
      },
      { id: 'step_prawn_toss', text: 'Toss it all together with the parsley.' },
    ],
    createdAt: '2026-12-01T10:00:00Z',
  },
  {
    id: 'v_prawn_2',
    dishId: 'd_prawn',
    number: 2,
    servings: 2,
    minutes: 22,
    ingredients: [
      { id: 'ing_prawn_prawns', name: 'Prawns', quantity: 300, unit: 'g', estimated: false },
      { id: 'ing_prawn_spaghetti', name: 'Spaghetti', quantity: 200, unit: 'g', estimated: false },
      { id: 'ing_prawn_tomatoes', name: 'Cherry tomatoes', quantity: 250, unit: 'g', estimated: false },
      { id: 'ing_prawn_parsley', name: 'Parsley', quantity: null, unit: 'piece', estimated: true },
      { id: 'ing_prawn_garlic', name: 'Garlic', quantity: 3, unit: 'clove', estimated: false },
      { id: 'ing_prawn_oil', name: 'Olive oil', quantity: 2, unit: 'tbsp', estimated: false },
      { id: 'ing_prawn_salt', name: 'Salt', quantity: 2, unit: 'tsp', estimated: false },
    ],
    steps: [
      {
        id: 'step_prawn_boil',
        text: 'Boil the spaghetti in well-salted water.',
        why: 'Salty water seasons the pasta all the way through.',
        timerSeconds: 540,
        lookFor: 'Tender with a little bite left.',
      },
      {
        id: 'step_prawn_fry',
        text: 'Fry the garlic in the oil, then add the prawns and tomatoes.',
        lookFor: 'The prawns should turn pink all over.',
        safetyNote: 'Check the prawns reach 63°C (145°F) in the thickest part.',
      },
      { id: 'step_prawn_toss', text: 'Toss it all together with the parsley.' },
    ],
    reason: 'Less oil, the same everything else.',
    createdAt: '2026-12-08T19:25:00Z',
  },
  {
    id: 'v_roast_1',
    dishId: 'd_roast',
    number: 1,
    servings: 4,
    minutes: 80,
    ingredients: [
      { id: 'ing_roast_chicken', name: 'Whole chicken', quantity: 1600, unit: 'g', estimated: false },
      { id: 'ing_roast_salt', name: 'Salt', quantity: 2, unit: 'tsp', estimated: false },
      { id: 'ing_roast_pepper', name: 'Black pepper', quantity: 1, unit: 'tsp', estimated: false },
      { id: 'ing_roast_garlic', name: 'Garlic', quantity: 4, unit: 'clove', estimated: false },
      { id: 'ing_roast_butter', name: 'Butter', quantity: 40, unit: 'g', estimated: false },
    ],
    steps: [
      {
        id: 'step_roast_heat',
        text: 'Heat the oven to 220°C.',
        why: 'Hot and fast gives you crisp skin.',
      },
      {
        id: 'step_roast_rub',
        text: 'Rub the chicken all over with the salt, pepper and crushed garlic. Push the butter under the skin.',
      },
      {
        id: 'step_roast_roast',
        text: "Leave it in until the skin's deep brown.",
        timerSeconds: 3600,
        lookFor: 'Deep brown skin and clear juices.',
        safetyNote: 'Use a thermometer. The breast and innermost thigh and wing must reach 74°C (165°F).',
      },
      {
        id: 'step_roast_rest',
        text: 'Rest the chicken for 10 minutes before carving.',
        why: 'Resting keeps the meat juicy.',
        timerSeconds: 600,
      },
    ],
    createdAt: '2026-10-04T17:00:00Z',
  },
  {
    id: 'v_roast_2',
    dishId: 'd_roast',
    number: 2,
    servings: 4,
    minutes: 80,
    ingredients: [
      { id: 'ing_roast_chicken', name: 'Whole chicken', quantity: 1600, unit: 'g', estimated: false },
      { id: 'ing_roast_salt', name: 'Salt', quantity: 2, unit: 'tsp', estimated: false },
      { id: 'ing_roast_pepper', name: 'Black pepper', quantity: 1, unit: 'tsp', estimated: false },
      { id: 'ing_roast_garlic', name: 'Garlic', quantity: 4, unit: 'clove', estimated: false },
      { id: 'ing_roast_butter', name: 'Butter', quantity: 40, unit: 'g', estimated: false },
    ],
    steps: [
      {
        id: 'step_roast_heat',
        text: 'Heat the oven to 220°C.',
        why: 'Hot and fast gives you crisp skin.',
      },
      {
        id: 'step_roast_rub',
        text: 'Rub the chicken all over with the salt, pepper and crushed garlic. Push the butter under the skin.',
      },
      {
        id: 'step_roast_roast',
        text: "Leave it in until the skin's deep brown.",
        timerSeconds: 3600,
        lookFor: 'Deep brown skin and clear juices.',
        safetyNote: 'Use a thermometer. The breast and innermost thigh and wing must reach 74°C (165°F).',
      },
      {
        id: 'step_roast_rest',
        text: 'Rest the chicken for 10 minutes before carving.',
        why: 'Resting keeps the meat juicy.',
        timerSeconds: 600,
      },
    ],
    reason: 'Baste it once halfway.',
    createdAt: '2026-11-02T18:00:00Z',
  },
  {
    id: 'v_curry_1',
    dishId: 'd_curry',
    number: 1,
    servings: 4,
    minutes: 35,
    ingredients: [
      { id: 'ing_curry_chickpeas', name: 'Chickpeas', quantity: 2, unit: 'piece', estimated: false },
      { id: 'ing_curry_onion', name: 'Onion', quantity: 2, unit: 'piece', estimated: false },
      { id: 'ing_curry_tomatoes', name: 'Chopped tomatoes', quantity: 400, unit: 'g', estimated: false },
      { id: 'ing_curry_coconut', name: 'Coconut milk', quantity: 200, unit: 'ml', estimated: false },
      { id: 'ing_curry_chilli', name: 'Chilli', quantity: 1, unit: 'piece', estimated: false },
      { id: 'ing_curry_garam', name: 'Garam masala', quantity: 2, unit: 'tsp', estimated: false },
    ],
    steps: [
      {
        id: 'step_curry_onion',
        text: 'Soften the onions in a wide pan.',
        why: 'A wide pan lets the water out so the onions sweeten instead of steaming.',
        timerSeconds: 480,
        lookFor: 'Golden at the edges.',
      },
      {
        id: 'step_curry_spice',
        text: 'Add the chilli and garam masala and stir for a minute.',
        why: 'Heating the spices in oil wakes them up.',
      },
      {
        id: 'step_curry_simmer',
        text: 'Add the tomatoes, coconut milk and chickpeas. Simmer until thick.',
        timerSeconds: 900,
        lookFor: 'Thick enough that a spoon leaves a trail.',
      },
    ],
    createdAt: '2026-11-18T19:00:00Z',
  },
  {
    id: 'v_pork_1',
    dishId: 'd_pork',
    number: 1,
    servings: 6,
    minutes: 300,
    ingredients: [
      {
        id: 'ing_pork_shoulder',
        name: 'Pork shoulder, bone in, skin scored',
        quantity: 2500,
        unit: 'g',
        estimated: false,
      },
      { id: 'ing_pork_fennel', name: 'Fennel seeds', quantity: 2, unit: 'tsp', estimated: false },
      { id: 'ing_pork_chilli', name: 'Dried chilli flakes', quantity: 1, unit: 'tsp', estimated: false },
      { id: 'ing_pork_lemon', name: 'Lemon', quantity: 2, unit: 'piece', estimated: false },
      { id: 'ing_pork_salt', name: 'Salt', quantity: null, unit: 'to_taste', estimated: true },
    ],
    steps: [
      {
        id: 'step_pork_score',
        text: 'Score the skin and rub it with salt, crushed fennel seeds and chilli flakes. Sit the lemon halves in the tray.',
      },
      {
        id: 'step_pork_roast',
        text: 'Roast low and slow until the meat falls apart under a fork.',
        timerSeconds: 16200,
        lookFor: 'The skin is glassy and the meat pulls easily.',
        safetyNote: 'Check the pork reaches at least 63°C (145°F) in the thickest part and rest it for 3 minutes.',
      },
    ],
    createdAt: '2026-11-29T17:20:00Z',
  },
  {
    id: 'v_toast_1',
    dishId: 'd_toast',
    number: 1,
    servings: 1,
    minutes: 8,
    ingredients: [
      { id: 'ing_toast_bread', name: 'Bread', quantity: 2, unit: 'piece', estimated: false },
      { id: 'ing_toast_cheese', name: 'Cheddar', quantity: 80, unit: 'g', estimated: false },
      { id: 'ing_toast_butter', name: 'Butter', quantity: null, unit: 'to_taste', estimated: true },
    ],
    steps: [
      {
        id: 'step_toast_grill',
        text: 'Toast the bread, pile on the cheese and grill until it bubbles.',
        timerSeconds: 180,
        lookFor: 'Bubbling with a few brown spots.',
      },
    ],
    createdAt: '2026-12-22T12:00:00Z',
  },
];

// --- After dinner (next.png) ---

export const SAMPLE_COOKS: Cook[] = [
  {
    id: 'c_01',
    dishId: 'd_roast',
    versionId: 'v_roast_2',
    title: 'Roast chicken',
    cookedAt: '2026-12-24T18:05:00Z',
    photoUrl: 'sample://photos/roast-chicken-24.jpg',
    feedback: 'Bit salty, and it needed longer.',
    eaterIds: ['p_ben', 'p_sam', 'p_angelo'],
  },
  {
    id: 'c_02',
    dishId: 'd_curry',
    versionId: 'v_curry_1',
    title: 'Chickpea curry',
    cookedAt: '2026-12-20T19:40:00Z',
    feedback: 'It was fine.',
    eaterIds: ['p_ben', 'p_angelo'],
  },
  {
    id: 'c_03',
    dishId: 'd_roast',
    versionId: 'v_roast_2',
    title: 'Roast chicken',
    cookedAt: '2026-12-16T18:30:00Z',
    feedback: 'Spot on.',
    eaterIds: ['p_ben', 'p_sam'],
  },
  {
    id: 'c_04',
    dishId: 'd_curry',
    versionId: 'v_curry_1',
    title: 'Chickpea curry',
    cookedAt: '2026-12-12T19:15:00Z',
    eaterIds: ['p_ben', 'p_angelo'],
  },
  {
    id: 'c_05',
    dishId: 'd_prawn',
    versionId: 'v_prawn_2',
    title: 'Prawn spaghetti',
    cookedAt: '2026-12-08T19:20:00Z',
    feedback: 'Really good.',
    eaterIds: ['p_ben', 'p_sam'],
  },
  {
    id: 'c_06',
    dishId: 'd_roast',
    versionId: 'v_roast_2',
    title: 'Roast chicken',
    cookedAt: '2026-12-04T18:00:00Z',
    eaterIds: ['p_ben', 'p_sam', 'p_angelo'],
  },
  {
    id: 'c_07',
    dishId: 'd_curry',
    versionId: 'v_curry_1',
    title: 'Chickpea curry',
    cookedAt: '2026-12-03T19:00:00Z',
    feedback: 'Not spicy enough.',
    eaterIds: ['p_ben', 'p_angelo'],
  },
  {
    id: 'c_08',
    dishId: 'd_roast',
    versionId: 'v_roast_1',
    title: 'Roast chicken',
    cookedAt: '2026-12-02T18:10:00Z',
    eaterIds: ['p_ben'],
  },
  {
    id: 'c_09',
    dishId: 'd_prawn',
    versionId: 'v_prawn_1',
    title: 'Prawn spaghetti',
    cookedAt: '2026-12-01T19:30:00Z',
    eaterIds: ['p_ben', 'p_sam'],
  },
  {
    id: 'c_10',
    dishId: 'd_roast',
    versionId: 'v_roast_1',
    title: 'Roast chicken',
    cookedAt: '2026-12-01T18:00:00Z',
    eaterIds: ['p_ben', 'p_sam'],
  },
];

// --- Proposals (next.png, dish.png) ---

export const SAMPLE_PROPOSALS: Proposal[] = [
  {
    id: 'pr_roast_1',
    dishId: 'd_roast',
    baseVersionId: 'v_roast_2',
    changes: [
      {
        target: 'ingredient',
        targetId: 'ing_roast_salt',
        field: 'quantity',
        from: 2,
        to: 1.5,
      },
      {
        target: 'step',
        targetId: 'step_roast_roast',
        field: 'timerSeconds',
        from: 3600,
        to: 4200,
      },
    ],
    reason: "Okay. Next time it's 1½ tsp of salt and 70 minutes.",
    confidence: 'high',
  },
  {
    id: 'pr_curry_1',
    dishId: 'd_curry',
    baseVersionId: 'v_curry_1',
    changes: [
      {
        target: 'ingredient',
        targetId: 'ing_curry_chilli',
        field: 'quantity',
        from: 1,
        to: 1.25,
      },
    ],
    reason: 'Only a guess: a quarter more chilli. Say if you want it hotter.',
    confidence: 'low',
  },
];

// --- Tonight (tonight.png) ---

export const SAMPLE_TONIGHT_PICK = {
  dishId: 'd_prawn',
  reason: '22 minutes. Just grab some parsley.',
  missing: ['Parsley'],
  minutes: 22,
};

export const SAMPLE_TONIGHT_PICK_CANT_BE_BOTHERED = {
  dishId: 'd_roast',
  reason: "You've got everything for it. It's a 5-minute job.",
  missing: [],
  minutes: 80,
};

// --- Look (look.png) ---

export const SAMPLE_LOOK_ANSWERS: Record<LookAnswer['verdict'], LookAnswer> = {
  ready: {
    verdict: 'ready',
    headline: 'The skin is browned.',
    detail: 'Check the internal temperature with a thermometer.'
  },
  not_yet: {
    verdict: 'not_yet',
    headline: 'Not yet.',
    detail: 'Still pale in the middle. Give it a bit longer.',
    addSeconds: 300,
  },
  fix_it: {
    verdict: 'fix_it',
    headline: 'Bit watery.',
    detail: 'Take the lid off and let it bubble down.',
    addSeconds: 180,
  },
  unclear: {
    verdict: 'unclear',
    headline: "Can't see it clearly.",
    detail: 'Hold the phone closer and out of the steam.',
  },
};

// --- Shopping list (list.png) ---

export const SAMPLE_LIST: ListItem[] = [
  {
    id: 'li_prawns',
    name: 'Prawns',
    amount: '300 g',
    aisle: 'Fish',
    forDishes: ['d_prawn'],
    probablyHave: false,
    ticked: false,
  },
  {
    id: 'li_tomatoes',
    name: 'Tomatoes',
    amount: '250 g',
    aisle: 'Produce',
    forDishes: ['d_prawn', 'd_curry'],
    probablyHave: false,
    ticked: true,
  },
  {
    id: 'li_parsley',
    name: 'Parsley',
    amount: 'a bunch',
    aisle: 'Produce',
    forDishes: ['d_prawn'],
    probablyHave: false,
    ticked: false,
  },
  {
    id: 'li_garlic',
    name: 'Garlic',
    amount: '1 bulb',
    aisle: 'Produce',
    forDishes: ['d_roast', 'd_prawn'],
    probablyHave: false,
    ticked: false,
  },
  {
    id: 'li_chicken',
    name: 'Chicken',
    amount: '1.6 kg',
    aisle: 'Meat',
    forDishes: ['d_roast'],
    probablyHave: false,
    ticked: false,
  },
  {
    id: 'li_lemons',
    name: 'Lemons',
    amount: '2',
    aisle: 'Produce',
    forDishes: ['d_curry'],
    probablyHave: false,
    ticked: false,
  },
  {
    id: 'li_chickpeas',
    name: 'Chickpeas',
    amount: '2 tins',
    aisle: 'Dry goods',
    forDishes: ['d_curry'],
    probablyHave: false,
    ticked: false,
  },
  {
    id: 'li_spaghetti',
    name: 'Spaghetti',
    amount: '200 g',
    aisle: 'Dry goods',
    forDishes: ['d_prawn'],
    probablyHave: true,
    ticked: false,
  },
  {
    id: 'li_salt',
    name: 'Salt',
    amount: 'a pinch',
    aisle: 'Dry goods',
    forDishes: ['d_roast', 'd_prawn'],
    probablyHave: true,
    ticked: false,
  },
];

export const SAMPLE_LIST_NOTE = "Sam's already got the tomatoes.";

// --- Empty states ---

export const EMPTY_DISHES: Dish[] = [];
export const EMPTY_COOKS: Cook[] = [];
export const EMPTY_LIST: ListItem[] = [];
export const EMPTY_PEOPLE: Person[] = [];

export const EMPTY_PERSON: Person = {
  id: 'p_new',
  name: 'New person',
  allergies: [],
  dislikes: [],
  loves: [],
};

// --- Long text ---

export const LONG_TEXT = {
  dishName: 'Slow-roasted pork shoulder with fennel, chilli and burnt lemon',
  ingredientName: 'Pork shoulder, bone in, skin scored by the butcher',
  feedback:
    'It was a lot saltier than last time and the crackling went soft halfway through, though everyone still ate it. Next time maybe less salt and a hotter oven?',
  reason:
    'Less salt in the rub, and twenty minutes longer in the oven so the crackling has time to go glassy.',
  personName: 'Alexandra-Beatrice',
  why: 'A wide, heavy pan keeps the heat even, so the onions sweeten in their own water instead of catching and turning bitter at the edges.',
  safetyNote: 'Check the thickest part with a thermometer, away from the bone. For whole cuts of pork, use at least 63°C (145°F) and rest for 3 minutes.',
};

// --- Errors ---

export const SAMPLE_ERRORS = {
  importUnreadable:
    "Couldn't read that link. Try pasting the recipe text instead, or take a photo of it.",
  importNoIngredients:
    "I found the recipe but no amounts. I've marked the amounts as guesses so you can check them.",
  lookFailed: "Couldn't make sense of that photo. Hold steady and try again.",
  saveFailed: "Couldn't save that just now. It's kept here and will go through when you're back online.",
  offline: "You're offline. Everything is saved here and will go up when you're back.",
  tonightNothing:
    "Nothing fits everyone tonight. Check Your table, or add a dish without the things they can't have.",
  listEmpty: 'Nothing on the list. Add a dish to start one.',
  bookEmpty: 'No dishes yet. Save the first one and it will live here.',
};

// --- Which sample fills which mockup screen ---

export const SCREEN_SAMPLES = {
  'tonight.png': {
    pick: SAMPLE_TONIGHT_PICK,
    cantBeBothered: SAMPLE_TONIGHT_PICK_CANT_BE_BOTHERED,
    dishes: SAMPLE_DISHES,
  },
  'dish.png': {
    dish: SAMPLE_DISHES[1],
    versions: SAMPLE_VERSIONS.filter((v) => v.dishId === 'd_roast'),
    proposal: SAMPLE_PROPOSALS[0],
  },
  'cook.png': {
    dish: SAMPLE_DISHES[1],
    version: SAMPLE_VERSIONS.find((v) => v.id === 'v_roast_2'),
  },
  'look.png': {
    answers: SAMPLE_LOOK_ANSWERS,
  },
  'next.png': {
    cook: SAMPLE_COOKS[0],
    proposal: SAMPLE_PROPOSALS[0],
  },
  'book.png': {
    dishes: SAMPLE_DISHES,
    cooks: SAMPLE_COOKS,
    month: '2026-12',
  },
  'list.png': {
    items: SAMPLE_LIST,
    note: SAMPLE_LIST_NOTE,
  },
  'table.png': {
    people: SAMPLE_PEOPLE,
  },
  'brand.png': {
    tagline: 'Dinner gets better every time.',
    appName: 'Butterthumb',
  },
} as const;

// --- The Api over the samples lives in api.ts (createSampleApi) ---
