import type {
  Cook,
  Dish,
  Dishlist,
  KitchenProfile,
  PatternInsight,
  Person,
  ShoppingItem,
  Version,
} from './types';

export const SEED_PEOPLE: Person[] = [
  {
    id: 'you',
    name: 'You',
    allergies: [],
    dislikes: [],
    loves: ['garlic', 'lemon'],
    isActiveTonight: true,
  },
  {
    id: 'sam',
    name: 'Sam',
    allergies: ['peanuts'],
    dislikes: ['coriander'],
    loves: ['prawns', 'chilli'],
    isActiveTonight: true,
  },
  {
    id: 'nan',
    name: 'Nan',
    allergies: ['shellfish'],
    dislikes: [],
    loves: ['chicken', 'potatoes'],
    isActiveTonight: false,
  },
];

export const SEED_KITCHEN_PROFILE: KitchenProfile = {
  appliances: ['oven', 'stovetop', 'air_fryer', 'microwave', 'rice_cooker'],
  ovenOffsetMinutes: 5,
  ovenTempNote: 'Runs about 10°C cool on the back shelf.',
  defaultUnitSystem: 'metric',
  skillStyle: 'helpful',
};

export const SEED_DISHLISTS: Dishlist[] = [
  {
    id: 'list-weeknight-20',
    name: 'Weeknight 20',
    description: 'Fast dinners for after work when nobody wants a big wash-up.',
    icon: 'clock',
    createdAt: '2026-10-01T18:00:00Z',
    isSystem: true,
  },
  {
    id: 'list-date-night',
    name: 'Date Night',
    description: 'A little nicer on the table without taking all evening.',
    icon: 'sparkles',
    createdAt: '2026-10-04T18:00:00Z',
  },
  {
    id: 'list-first-time-wins',
    name: 'First-Time Wins',
    description: 'Dishes that worked properly on the very first try.',
    icon: 'check',
    createdAt: '2026-10-12T18:00:00Z',
  },
  {
    id: 'list-make-again',
    name: 'Make Again',
    description: 'The reliable rotation you actually want to repeat.',
    icon: 'heart',
    createdAt: '2026-10-18T18:00:00Z',
    isSystem: true,
  },
];

export const SEED_DISHES: Dish[] = [
  {
    "id": "dish-lemon-garlic-chicken-thighs",
    "name": "Lemon garlic chicken thighs",
    "description": "Crisp-skinned chicken thighs roasted over golden lemony new potatoes.",
    "sourceType": "starter",
    "currentVersionId": "ver-lemon-garlic-chicken-thighs-2",
    "timesMade": 6,
    "lastMadeAt": "2026-12-18T19:15:00Z",
    "tags": [
      "roast",
      "chicken",
      "family",
      "traybake"
    ],
    "dishlistIds": [
      "list-make-again"
    ],
    "minutes": 50,
    "effort": "easy",
    "requiredAppliances": [
      "oven"
    ]
  },
  {
    "id": "dish-crispy-chickpea-traybake",
    "name": "Crispy chickpea traybake",
    "description": "Spiced roasted chickpeas and aubergine finished with lemony yogurt.",
    "sourceType": "starter",
    "currentVersionId": "ver-crispy-chickpea-traybake-1",
    "timesMade": 3,
    "lastMadeAt": "2026-12-12T19:00:00Z",
    "tags": [
      "vegetarian",
      "traybake",
      "healthy"
    ],
    "dishlistIds": [
      "list-first-time-wins",
      "list-make-again"
    ],
    "minutes": 40,
    "effort": "easy",
    "requiredAppliances": [
      "oven"
    ]
  },
  {
    "id": "dish-miso-butter-salmon",
    "name": "Miso butter salmon",
    "description": "Bubbling white miso and honey-butter salmon over warm rice.",
    "sourceType": "starter",
    "currentVersionId": "ver-miso-butter-salmon-2",
    "timesMade": 5,
    "lastMadeAt": "2026-12-15T18:50:00Z",
    "tags": [
      "fish",
      "quick",
      "rice"
    ],
    "dishlistIds": [
      "list-date-night",
      "list-make-again"
    ],
    "minutes": 25,
    "effort": "easy",
    "requiredAppliances": [
      "oven"
    ]
  },
  {
    "id": "dish-sausage-pepper-pasta",
    "name": "Sausage and pepper pasta",
    "description": "Golden sausage ragu simmered with sweet peppers, tomatoes, and parmesan.",
    "sourceType": "starter",
    "currentVersionId": "ver-sausage-pepper-pasta-1",
    "timesMade": 4,
    "lastMadeAt": "2026-12-20T19:20:00Z",
    "tags": [
      "pasta",
      "comfort",
      "family"
    ],
    "dishlistIds": [
      "list-make-again"
    ],
    "minutes": 30,
    "effort": "easy",
    "requiredAppliances": [
      "stovetop"
    ]
  },
  {
    "id": "dish-red-lentil-dal",
    "name": "Red lentil dal",
    "description": "Silky ginger and turmeric lentil dal made from cupboard staples.",
    "sourceType": "starter",
    "currentVersionId": "ver-red-lentil-dal-1",
    "timesMade": 4,
    "lastMadeAt": "2026-12-08T19:00:00Z",
    "tags": [
      "vegan",
      "pantry",
      "curry"
    ],
    "dishlistIds": [
      "list-first-time-wins",
      "list-make-again"
    ],
    "minutes": 35,
    "effort": "easy",
    "requiredAppliances": [
      "stovetop"
    ]
  },
  {
    "id": "dish-beef-broccoli-stir-fry",
    "name": "Beef and broccoli stir-fry",
    "description": "Fast seared rump steak and crisp broccoli in garlicky soy sauce.",
    "sourceType": "starter",
    "currentVersionId": "ver-beef-broccoli-stir-fry-1",
    "timesMade": 3,
    "lastMadeAt": "2026-12-16T19:10:00Z",
    "tags": [
      "stir-fry",
      "quick",
      "beef"
    ],
    "dishlistIds": [
      "list-weeknight-20",
      "list-first-time-wins"
    ],
    "minutes": 20,
    "effort": "easy",
    "requiredAppliances": [
      "stovetop"
    ]
  },
  {
    "id": "dish-mushroom-risotto",
    "name": "Mushroom risotto",
    "description": "Slow-stirred arborio rice with browned chestnut mushrooms and parmesan.",
    "sourceType": "starter",
    "currentVersionId": "ver-mushroom-risotto-1",
    "timesMade": 2,
    "lastMadeAt": "2026-12-04T19:40:00Z",
    "tags": [
      "vegetarian",
      "comfort",
      "rice"
    ],
    "dishlistIds": [
      "list-date-night"
    ],
    "minutes": 40,
    "effort": "medium",
    "requiredAppliances": [
      "stovetop"
    ]
  },
  {
    "id": "dish-shakshuka",
    "name": "Shakshuka",
    "description": "Spiced pepper and tomato pan sauce with gently poached eggs and bread.",
    "sourceType": "starter",
    "currentVersionId": "ver-shakshuka-1",
    "timesMade": 2,
    "lastMadeAt": "2026-12-14T18:30:00Z",
    "tags": [
      "vegetarian",
      "eggs",
      "one-pan"
    ],
    "dishlistIds": [
      "list-first-time-wins"
    ],
    "minutes": 30,
    "effort": "easy",
    "requiredAppliances": [
      "stovetop"
    ]
  },
  {
    "id": "dish-peanut-tofu-noodles",
    "name": "Peanut tofu noodles",
    "description": "Crisp golden tofu and rice noodles tossed in lime, soy, and peanut sauce.",
    "sourceType": "starter",
    "currentVersionId": "ver-peanut-tofu-noodles-1",
    "timesMade": 2,
    "lastMadeAt": "2026-11-28T19:30:00Z",
    "tags": [
      "vegan",
      "noodles",
      "quick"
    ],
    "dishlistIds": [
      "list-weeknight-20"
    ],
    "minutes": 25,
    "effort": "easy",
    "requiredAppliances": [
      "stovetop"
    ]
  },
  {
    "id": "dish-baked-feta-orzo",
    "name": "Baked feta orzo",
    "description": "Jammy roasted tomatoes, creamy feta, and tender baked orzo in one dish.",
    "sourceType": "starter",
    "currentVersionId": "ver-baked-feta-orzo-1",
    "timesMade": 3,
    "lastMadeAt": "2026-12-22T19:00:00Z",
    "tags": [
      "vegetarian",
      "traybake",
      "pasta"
    ],
    "dishlistIds": [
      "list-date-night",
      "list-make-again"
    ],
    "minutes": 50,
    "effort": "easy",
    "requiredAppliances": [
      "oven"
    ]
  },
  {
    "id": "dish-mustard-pork-chops-apples",
    "name": "Mustard pork chops with apples",
    "description": "Pan-seared pork chops with golden apples and wholegrain mustard butter.",
    "sourceType": "starter",
    "currentVersionId": "ver-mustard-pork-chops-apples-1",
    "timesMade": 1,
    "lastMadeAt": "2026-11-30T19:15:00Z",
    "tags": [
      "pork",
      "comfort",
      "autumn"
    ],
    "dishlistIds": [
      "list-date-night"
    ],
    "minutes": 35,
    "effort": "medium",
    "requiredAppliances": [
      "stovetop"
    ]
  },
  {
    "id": "dish-herby-fish-cakes",
    "name": "Herby fish cakes",
    "description": "Crisp homemade lemon and parsley fish cakes with flaky white fish.",
    "sourceType": "starter",
    "currentVersionId": "ver-herby-fish-cakes-1",
    "timesMade": 1,
    "lastMadeAt": "2026-12-03T19:00:00Z",
    "tags": [
      "fish",
      "family",
      "comfort"
    ],
    "dishlistIds": [
      "list-first-time-wins"
    ],
    "minutes": 40,
    "effort": "medium",
    "requiredAppliances": [
      "oven",
      "stovetop"
    ]
  },
  {
    "id": "dish-aubergine-parmigiana",
    "name": "Aubergine parmigiana",
    "description": "Layered roasted aubergine, jammy tomato sauce, mozzarella, and parmesan.",
    "sourceType": "starter",
    "currentVersionId": "ver-aubergine-parmigiana-1",
    "timesMade": 1,
    "lastMadeAt": "2026-12-01T19:30:00Z",
    "tags": [
      "vegetarian",
      "comfort",
      "project"
    ],
    "dishlistIds": [
      "list-date-night"
    ],
    "minutes": 75,
    "effort": "project",
    "requiredAppliances": [
      "oven"
    ]
  },
  {
    "id": "dish-weeknight-chicken-curry",
    "name": "Weeknight chicken curry",
    "description": "Warm coconut and tomato chicken curry with wilted spinach and rice.",
    "sourceType": "starter",
    "currentVersionId": "ver-weeknight-chicken-curry-1",
    "timesMade": 3,
    "lastMadeAt": "2026-12-19T19:00:00Z",
    "tags": [
      "chicken",
      "curry",
      "family"
    ],
    "dishlistIds": [
      "list-make-again"
    ],
    "minutes": 35,
    "effort": "easy",
    "requiredAppliances": [
      "stovetop"
    ]
  },
  {
    "id": "dish-black-bean-tacos",
    "name": "Black bean tacos",
    "description": "Warm tortillas filled with smoky mashed black beans, avocado, and lime.",
    "sourceType": "starter",
    "currentVersionId": "ver-black-bean-tacos-1",
    "timesMade": 2,
    "lastMadeAt": "2026-12-11T19:20:00Z",
    "tags": [
      "vegetarian",
      "quick",
      "tacos"
    ],
    "dishlistIds": [
      "list-weeknight-20",
      "list-first-time-wins"
    ],
    "minutes": 25,
    "effort": "easy",
    "requiredAppliances": [
      "stovetop"
    ]
  },
  {
    "id": "dish-potato-leek-soup",
    "name": "Potato and leek soup",
    "description": "Velvety buttered leek and potato soup topped with chopped chives.",
    "sourceType": "starter",
    "currentVersionId": "ver-potato-leek-soup-1",
    "timesMade": 2,
    "lastMadeAt": "2026-12-06T18:45:00Z",
    "tags": [
      "vegetarian",
      "soup",
      "comfort"
    ],
    "dishlistIds": [
      "list-first-time-wins"
    ],
    "minutes": 35,
    "effort": "easy",
    "requiredAppliances": [
      "stovetop"
    ]
  },
  {
    "id": "dish-stuffed-peppers",
    "name": "Stuffed peppers",
    "description": "Sweet roasted red peppers packed with herby tomato rice and cheddar.",
    "sourceType": "starter",
    "currentVersionId": "ver-stuffed-peppers-1",
    "timesMade": 1,
    "lastMadeAt": "2026-12-02T19:15:00Z",
    "tags": [
      "vegetarian",
      "comfort",
      "family"
    ],
    "dishlistIds": [],
    "minutes": 65,
    "effort": "medium",
    "requiredAppliances": [
      "oven"
    ]
  },
  {
    "id": "dish-chilli-prawn-stir-fry",
    "name": "Chilli prawn stir-fry",
    "description": "Wok-hot prawns and tenderstem broccoli with sweet chilli, soy, and lime.",
    "sourceType": "starter",
    "currentVersionId": "ver-chilli-prawn-stir-fry-1",
    "timesMade": 5,
    "lastMadeAt": "2026-12-23T19:15:00Z",
    "tags": [
      "seafood",
      "quick",
      "stir-fry"
    ],
    "dishlistIds": [
      "list-weeknight-20",
      "list-date-night",
      "list-make-again"
    ],
    "minutes": 20,
    "effort": "easy",
    "requiredAppliances": [
      "stovetop"
    ]
  },
  {
    "id": "dish-cauliflower-cheese-bake",
    "name": "Cauliflower cheese bake",
    "description": "Golden mustard-cheddar cauliflower bake under crisp breadcrumbs.",
    "sourceType": "starter",
    "currentVersionId": "ver-cauliflower-cheese-bake-1",
    "timesMade": 2,
    "lastMadeAt": "2026-12-17T19:00:00Z",
    "tags": [
      "vegetarian",
      "comfort",
      "bake"
    ],
    "dishlistIds": [
      "list-make-again"
    ],
    "minutes": 45,
    "effort": "medium",
    "requiredAppliances": [
      "oven",
      "stovetop"
    ]
  },
  {
    "id": "dish-beef-chilli",
    "name": "Beef chilli",
    "description": "Slow-simmered smoky beef and kidney bean chilli served over rice.",
    "sourceType": "starter",
    "currentVersionId": "ver-beef-chilli-1",
    "timesMade": 3,
    "lastMadeAt": "2026-12-10T19:30:00Z",
    "tags": [
      "beef",
      "comfort",
      "batch"
    ],
    "dishlistIds": [
      "list-make-again"
    ],
    "minutes": 75,
    "effort": "project",
    "requiredAppliances": [
      "stovetop"
    ]
  }
];

export const SEED_VERSIONS: Version[] = [
  {
    "id": "ver-lemon-garlic-chicken-thighs-1",
    "dishId": "dish-lemon-garlic-chicken-thighs",
    "number": 1,
    "servings": 4,
    "minutes": 45,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_lgc_thighs",
        "name": "Chicken thighs, bone in, skin on",
        "quantity": 1200,
        "unit": "g",
        "estimated": false,
        "category": "protein"
      },
      {
        "id": "ing_lgc_potatoes",
        "name": "New potatoes",
        "quantity": 800,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_lgc_lemon",
        "name": "Lemon",
        "quantity": 2,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_lgc_garlic",
        "name": "Garlic",
        "quantity": 6,
        "unit": "clove",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_lgc_oil",
        "name": "Olive oil",
        "quantity": 2,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_lgc_oregano",
        "name": "Dried oregano",
        "quantity": 2,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_lgc_salt",
        "name": "Salt",
        "quantity": 1.5,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_lgc_pepper",
        "name": "Black pepper",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      }
    ],
    "steps": [
      {
        "id": "step_lgc_1",
        "text": "Heat the oven to 220°C."
      },
      {
        "id": "step_lgc_2",
        "text": "Toss the potatoes with half the oil, half the salt and the pepper. Spread them in one layer in a large roasting tray.",
        "why": "One layer lets the potatoes crisp instead of steaming."
      },
      {
        "id": "step_lgc_3",
        "text": "Mix the zest and juice of one lemon with the rest of the oil, the crushed garlic, oregano and the rest of the salt. Rub it over the chicken thighs and sit them on the potatoes, skin up."
      },
      {
        "id": "step_lgc_4",
        "text": "Roast until the skin is crisp and deep golden.",
        "timerSeconds": 2100,
        "lookFor": "Crisp, deep golden skin and clear juices at the bone.",
        "safetyNote": "Use a thermometer. The thickest part of the thigh must reach 74°C (165°F)."
      },
      {
        "id": "step_lgc_5",
        "text": "Squeeze the second lemon over the tray and rest for 5 minutes before serving.",
        "timerSeconds": 300
      }
    ]
  },
  {
    "id": "ver-lemon-garlic-chicken-thighs-2",
    "dishId": "dish-lemon-garlic-chicken-thighs",
    "number": 2,
    "servings": 4,
    "minutes": 50,
    "reason": "Less salt, extra garlic, and five minutes longer for crisper skin.",
    "diffSummary": [
      "Salt 1½ tsp → 1 tsp",
      "Garlic 6 → 8 cloves",
      "Roast 35 min → 40 min"
    ],
    "createdAt": "2026-12-18T20:05:00Z",
    "ingredients": [
      {
        "id": "ing_lgc_thighs",
        "name": "Chicken thighs, bone in, skin on",
        "quantity": 1200,
        "unit": "g",
        "estimated": false,
        "category": "protein"
      },
      {
        "id": "ing_lgc_potatoes",
        "name": "New potatoes",
        "quantity": 800,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_lgc_lemon",
        "name": "Lemon",
        "quantity": 2,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_lgc_garlic",
        "name": "Garlic",
        "quantity": 8,
        "unit": "clove",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_lgc_oil",
        "name": "Olive oil",
        "quantity": 2,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_lgc_oregano",
        "name": "Dried oregano",
        "quantity": 2,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_lgc_salt",
        "name": "Salt",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_lgc_pepper",
        "name": "Black pepper",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      }
    ],
    "steps": [
      {
        "id": "step_lgc_1",
        "text": "Heat the oven to 220°C."
      },
      {
        "id": "step_lgc_2",
        "text": "Toss the potatoes with half the oil, half the salt and the pepper. Spread them in one layer in a large roasting tray.",
        "why": "One layer lets the potatoes crisp instead of steaming."
      },
      {
        "id": "step_lgc_3",
        "text": "Mix the zest and juice of one lemon with the rest of the oil, the crushed garlic, oregano and the rest of the salt. Rub it over the chicken thighs and sit them on the potatoes, skin up."
      },
      {
        "id": "step_lgc_4",
        "text": "Roast until the skin is crisp and deep golden.",
        "timerSeconds": 2400,
        "lookFor": "Crisp, deep golden skin and clear juices at the bone.",
        "safetyNote": "Use a thermometer. The thickest part of the thigh must reach 74°C (165°F)."
      },
      {
        "id": "step_lgc_5",
        "text": "Squeeze the second lemon over the tray and rest for 5 minutes before serving.",
        "timerSeconds": 300
      }
    ]
  },
  {
    "id": "ver-crispy-chickpea-traybake-1",
    "dishId": "dish-crispy-chickpea-traybake",
    "number": 1,
    "servings": 4,
    "minutes": 40,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_cct_chickpeas",
        "name": "Chickpeas, drained",
        "quantity": 480,
        "unit": "g",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_cct_aubergine",
        "name": "Aubergine",
        "quantity": 1,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_cct_peppers",
        "name": "Red pepper",
        "quantity": 2,
        "unit": "piece",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_cct_onion",
        "name": "Red onion",
        "quantity": 1,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_cct_oil",
        "name": "Olive oil",
        "quantity": 3,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_cct_paprika",
        "name": "Smoked paprika",
        "quantity": 2,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_cct_cumin",
        "name": "Ground cumin",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_cct_salt",
        "name": "Salt",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_cct_yogurt",
        "name": "Greek yogurt",
        "quantity": 200,
        "unit": "g",
        "estimated": false,
        "category": "dairy"
      },
      {
        "id": "ing_cct_lemon",
        "name": "Lemon",
        "quantity": 1,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_cct_parsley",
        "name": "Flat-leaf parsley",
        "quantity": null,
        "unit": "piece",
        "estimated": true,
        "category": "produce"
      }
    ],
    "steps": [
      {
        "id": "step_cct_1",
        "text": "Heat the oven to 200°C."
      },
      {
        "id": "step_cct_2",
        "text": "Drain the chickpeas and pat them dry. Tear the aubergine and peppers into chunks and slice the onion into wedges.",
        "why": "Dry chickpeas crisp; wet ones steam."
      },
      {
        "id": "step_cct_3",
        "text": "Toss everything on a large tray with the oil, paprika, cumin and salt."
      },
      {
        "id": "step_cct_4",
        "text": "Roast, turning once halfway, until the chickpeas are crisp and the vegetables have collapsed and browned.",
        "timerSeconds": 1800,
        "lookFor": "Golden, crisp chickpeas and soft, browned aubergine."
      },
      {
        "id": "step_cct_5",
        "text": "Stir the lemon juice into the yogurt with a pinch of salt. Spoon it over the tray and scatter the parsley."
      }
    ]
  },
  {
    "id": "ver-miso-butter-salmon-1",
    "dishId": "dish-miso-butter-salmon",
    "number": 1,
    "servings": 2,
    "minutes": 25,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_mbs_salmon",
        "name": "Salmon fillets (about 150 g each)",
        "quantity": 2,
        "unit": "piece",
        "estimated": false,
        "category": "protein"
      },
      {
        "id": "ing_mbs_miso",
        "name": "White miso",
        "quantity": 2,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_mbs_butter",
        "name": "Butter",
        "quantity": 30,
        "unit": "g",
        "estimated": false,
        "category": "dairy"
      },
      {
        "id": "ing_mbs_honey",
        "name": "Runny honey",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_mbs_rice",
        "name": "Long-grain rice",
        "quantity": 150,
        "unit": "g",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_mbs_spring",
        "name": "Spring onions",
        "quantity": 3,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_mbs_sesame",
        "name": "Sesame seeds",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_mbs_lime",
        "name": "Lime",
        "quantity": 1,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      }
    ],
    "steps": [
      {
        "id": "step_mbs_1",
        "text": "Heat the oven to 200°C. Put the rice on to cook as the packet says."
      },
      {
        "id": "step_mbs_2",
        "text": "Mash the miso, butter, honey and lime zest into a paste."
      },
      {
        "id": "step_mbs_3",
        "text": "Sit the salmon on a lined tray and spread the paste over the top."
      },
      {
        "id": "step_mbs_4",
        "text": "Roast until the topping bubbles and the salmon flakes at the thickest part.",
        "timerSeconds": 720,
        "lookFor": "Bubbling golden topping and salmon that flakes easily.",
        "safetyNote": "The thickest part of the salmon must reach 63°C (145°F) and be opaque all the way through."
      },
      {
        "id": "step_mbs_5",
        "text": "Serve on the rice with sliced spring onions, sesame seeds and a squeeze of lime."
      }
    ]
  },
  {
    "id": "ver-miso-butter-salmon-2",
    "dishId": "dish-miso-butter-salmon",
    "number": 2,
    "servings": 2,
    "minutes": 25,
    "reason": "Extra teaspoon of honey for a deeper caramelised glaze.",
    "diffSummary": [
      "Runny honey 1 tsp → 2 tsp"
    ],
    "createdAt": "2026-12-15T19:30:00Z",
    "ingredients": [
      {
        "id": "ing_mbs_salmon",
        "name": "Salmon fillets (about 150 g each)",
        "quantity": 2,
        "unit": "piece",
        "estimated": false,
        "category": "protein"
      },
      {
        "id": "ing_mbs_miso",
        "name": "White miso",
        "quantity": 2,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_mbs_butter",
        "name": "Butter",
        "quantity": 30,
        "unit": "g",
        "estimated": false,
        "category": "dairy"
      },
      {
        "id": "ing_mbs_honey",
        "name": "Runny honey",
        "quantity": 2,
        "unit": "tsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_mbs_rice",
        "name": "Long-grain rice",
        "quantity": 150,
        "unit": "g",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_mbs_spring",
        "name": "Spring onions",
        "quantity": 3,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_mbs_sesame",
        "name": "Sesame seeds",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_mbs_lime",
        "name": "Lime",
        "quantity": 1,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      }
    ],
    "steps": [
      {
        "id": "step_mbs_1",
        "text": "Heat the oven to 200°C. Put the rice on to cook as the packet says."
      },
      {
        "id": "step_mbs_2",
        "text": "Mash the miso, butter, honey and lime zest into a paste."
      },
      {
        "id": "step_mbs_3",
        "text": "Sit the salmon on a lined tray and spread the paste over the top."
      },
      {
        "id": "step_mbs_4",
        "text": "Roast until the topping bubbles and the salmon flakes at the thickest part.",
        "timerSeconds": 720,
        "lookFor": "Bubbling golden topping and salmon that flakes easily.",
        "safetyNote": "The thickest part of the salmon must reach 63°C (145°F) and be opaque all the way through."
      },
      {
        "id": "step_mbs_5",
        "text": "Serve on the rice with sliced spring onions, sesame seeds and a squeeze of lime."
      }
    ]
  },
  {
    "id": "ver-sausage-pepper-pasta-1",
    "dishId": "dish-sausage-pepper-pasta",
    "number": 1,
    "servings": 4,
    "minutes": 30,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_spp_sausages",
        "name": "Pork sausages (about 70 g each)",
        "quantity": 6,
        "unit": "piece",
        "estimated": false,
        "category": "protein"
      },
      {
        "id": "ing_spp_pasta",
        "name": "Penne",
        "quantity": 350,
        "unit": "g",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_spp_peppers",
        "name": "Red pepper",
        "quantity": 2,
        "unit": "piece",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_spp_onion",
        "name": "Onion",
        "quantity": 1,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_spp_garlic",
        "name": "Garlic",
        "quantity": 3,
        "unit": "clove",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_spp_tomatoes",
        "name": "Tinned chopped tomatoes",
        "quantity": 400,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_spp_oil",
        "name": "Olive oil",
        "quantity": 1,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_spp_chilli",
        "name": "Dried chilli flakes",
        "quantity": null,
        "unit": "pinch",
        "estimated": true,
        "category": "spice"
      },
      {
        "id": "ing_spp_salt",
        "name": "Salt",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_spp_parmesan",
        "name": "Parmesan",
        "quantity": 40,
        "unit": "g",
        "estimated": false,
        "category": "dairy"
      }
    ],
    "steps": [
      {
        "id": "step_spp_1",
        "text": "Boil the pasta in well-salted water.",
        "timerSeconds": 600,
        "lookFor": "Tender with a little bite left."
      },
      {
        "id": "step_spp_2",
        "text": "While it cooks, squeeze the sausage meat out of the skins into a hot pan with the oil. Cook, breaking it up, until browned and no pink remains.",
        "safetyNote": "The sausage must reach 71°C (160°F) in the middle, with no pink left."
      },
      {
        "id": "step_spp_3",
        "text": "Add the sliced peppers, onion and garlic and cook until soft."
      },
      {
        "id": "step_spp_4",
        "text": "Tip in the tomatoes, chilli and salt. Simmer until the sauce is thick.",
        "timerSeconds": 600,
        "lookFor": "Thick and glossy, with the oil starting to separate."
      },
      {
        "id": "step_spp_5",
        "text": "Drain the pasta, toss it through the sauce and finish with grated parmesan."
      }
    ]
  },
  {
    "id": "ver-red-lentil-dal-1",
    "dishId": "dish-red-lentil-dal",
    "number": 1,
    "servings": 4,
    "minutes": 35,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_rld_lentils",
        "name": "Red lentils",
        "quantity": 250,
        "unit": "g",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_rld_onion",
        "name": "Onion",
        "quantity": 1,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_rld_garlic",
        "name": "Garlic",
        "quantity": 4,
        "unit": "clove",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_rld_ginger",
        "name": "Fresh ginger",
        "quantity": 30,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_rld_turmeric",
        "name": "Ground turmeric",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_rld_cumin",
        "name": "Ground cumin",
        "quantity": 2,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_rld_tomatoes",
        "name": "Tinned chopped tomatoes",
        "quantity": 400,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_rld_water",
        "name": "Water",
        "quantity": 700,
        "unit": "ml",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_rld_coconut",
        "name": "Coconut milk",
        "quantity": 200,
        "unit": "ml",
        "estimated": false,
        "category": "dairy"
      },
      {
        "id": "ing_rld_oil",
        "name": "Vegetable oil",
        "quantity": 2,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_rld_salt",
        "name": "Salt",
        "quantity": 1.5,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_rld_lemon",
        "name": "Lemon",
        "quantity": 1,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      }
    ],
    "steps": [
      {
        "id": "step_rld_1",
        "text": "Slice the onion and soften it in the oil in a deep pan.",
        "timerSeconds": 300,
        "lookFor": "Golden at the edges."
      },
      {
        "id": "step_rld_2",
        "text": "Add the crushed garlic, grated ginger, turmeric and cumin. Stir for a minute.",
        "timerSeconds": 60,
        "why": "A minute in hot oil wakes the spices up."
      },
      {
        "id": "step_rld_3",
        "text": "Rinse the lentils and add them with the tomatoes and water. Simmer uncovered, stirring now and then so nothing sticks.",
        "timerSeconds": 1200,
        "lookFor": "The lentils have collapsed and the dal is as thick as porridge."
      },
      {
        "id": "step_rld_4",
        "text": "Stir in the coconut milk, salt and lemon juice and warm through before serving."
      }
    ]
  },
  {
    "id": "ver-beef-broccoli-stir-fry-1",
    "dishId": "dish-beef-broccoli-stir-fry",
    "number": 1,
    "servings": 4,
    "minutes": 20,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_bbs_beef",
        "name": "Beef rump steak",
        "quantity": 500,
        "unit": "g",
        "estimated": false,
        "category": "protein"
      },
      {
        "id": "ing_bbs_broccoli",
        "name": "Broccoli",
        "quantity": 400,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_bbs_soy",
        "name": "Soy sauce",
        "quantity": 3,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_bbs_cornflour",
        "name": "Cornflour",
        "quantity": 1,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_bbs_garlic",
        "name": "Garlic",
        "quantity": 3,
        "unit": "clove",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_bbs_ginger",
        "name": "Fresh ginger",
        "quantity": 20,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_bbs_oil",
        "name": "Vegetable oil",
        "quantity": 2,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_bbs_rice",
        "name": "Long-grain rice",
        "quantity": 300,
        "unit": "g",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_bbs_spring",
        "name": "Spring onions",
        "quantity": 3,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      }
    ],
    "steps": [
      {
        "id": "step_bbs_1",
        "text": "Put the rice on to cook as the packet says.",
        "timerSeconds": 720
      },
      {
        "id": "step_bbs_2",
        "text": "Slice the beef thinly and toss it with the cornflour and a tablespoon of the soy sauce.",
        "safetyNote": "Keep the raw beef and its board away from the cooked rice and vegetables."
      },
      {
        "id": "step_bbs_3",
        "text": "Get a wok very hot, add half the oil and sear the beef in one layer for a minute, then lift it out.",
        "timerSeconds": 60,
        "lookFor": "Brown edges; the beef will finish cooking in step 5."
      },
      {
        "id": "step_bbs_4",
        "text": "Cut the broccoli into small florets. Add the rest of the oil with the broccoli and a splash of water. Cover and let it steam.",
        "timerSeconds": 180,
        "lookFor": "Bright green and just tender at the stem."
      },
      {
        "id": "step_bbs_5",
        "text": "Add the garlic and ginger for 30 seconds, then the beef and the rest of the soy sauce. Toss until everything is piping hot, and serve on the rice with sliced spring onions.",
        "safetyNote": "Check the beef reaches 63°C (145°F) in the thickest piece before serving."
      }
    ]
  },
  {
    "id": "ver-mushroom-risotto-1",
    "dishId": "dish-mushroom-risotto",
    "number": 1,
    "servings": 4,
    "minutes": 40,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_mri_rice",
        "name": "Arborio rice",
        "quantity": 300,
        "unit": "g",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_mri_mushrooms",
        "name": "Chestnut mushrooms",
        "quantity": 400,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_mri_onion",
        "name": "Onion",
        "quantity": 1,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_mri_garlic",
        "name": "Garlic",
        "quantity": 2,
        "unit": "clove",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_mri_butter",
        "name": "Butter",
        "quantity": 40,
        "unit": "g",
        "estimated": false,
        "category": "dairy"
      },
      {
        "id": "ing_mri_oil",
        "name": "Olive oil",
        "quantity": 1,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_mri_stock",
        "name": "Vegetable stock",
        "quantity": 1200,
        "unit": "ml",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_mri_parmesan",
        "name": "Parmesan",
        "quantity": 60,
        "unit": "g",
        "estimated": false,
        "category": "dairy"
      },
      {
        "id": "ing_mri_salt",
        "name": "Salt",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_mri_pepper",
        "name": "Black pepper",
        "quantity": null,
        "unit": "pinch",
        "estimated": true,
        "category": "spice"
      }
    ],
    "steps": [
      {
        "id": "step_mri_1",
        "text": "Keep the stock hot in a pan on a low heat."
      },
      {
        "id": "step_mri_2",
        "text": "Slice the mushrooms and fry them in the oil in a wide pan until browned, then set them aside.",
        "why": "A wide pan lets the water out so the mushrooms brown rather than stew."
      },
      {
        "id": "step_mri_3",
        "text": "Soften the finely chopped onion and garlic in half the butter, then stir in the rice for a minute."
      },
      {
        "id": "step_mri_4",
        "text": "Add the hot stock a ladle at a time, stirring until each ladleful is absorbed.",
        "timerSeconds": 1080,
        "lookFor": "The rice is creamy with a slight bite in the middle."
      },
      {
        "id": "step_mri_5",
        "text": "Stir in the mushrooms, the rest of the butter, the parmesan, salt and pepper. Cover and rest for 2 minutes before serving.",
        "timerSeconds": 120
      }
    ]
  },
  {
    "id": "ver-shakshuka-1",
    "dishId": "dish-shakshuka",
    "number": 1,
    "servings": 4,
    "minutes": 30,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_shk_eggs",
        "name": "Eggs",
        "quantity": 4,
        "unit": "piece",
        "estimated": false,
        "category": "protein"
      },
      {
        "id": "ing_shk_tomatoes",
        "name": "Tinned chopped tomatoes",
        "quantity": 800,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_shk_peppers",
        "name": "Red pepper",
        "quantity": 2,
        "unit": "piece",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_shk_onion",
        "name": "Onion",
        "quantity": 1,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_shk_garlic",
        "name": "Garlic",
        "quantity": 3,
        "unit": "clove",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_shk_cumin",
        "name": "Ground cumin",
        "quantity": 2,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_shk_paprika",
        "name": "Smoked paprika",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_shk_oil",
        "name": "Olive oil",
        "quantity": 2,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_shk_salt",
        "name": "Salt",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_shk_parsley",
        "name": "Parsley",
        "quantity": null,
        "unit": "piece",
        "estimated": true,
        "category": "produce"
      },
      {
        "id": "ing_shk_bread",
        "name": "Bread",
        "quantity": 4,
        "unit": "piece",
        "estimated": false,
        "category": "pantry"
      }
    ],
    "steps": [
      {
        "id": "step_shk_1",
        "text": "Soften the sliced onion and peppers in the oil in a deep frying pan.",
        "timerSeconds": 480,
        "lookFor": "Soft and golden."
      },
      {
        "id": "step_shk_2",
        "text": "Add the garlic, cumin and paprika and stir for a minute.",
        "timerSeconds": 60
      },
      {
        "id": "step_shk_3",
        "text": "Add the tomatoes and salt and simmer until thick.",
        "timerSeconds": 600,
        "lookFor": "Thick enough that a spoon leaves a trail."
      },
      {
        "id": "step_shk_4",
        "text": "Make four wells in the sauce, crack an egg into each, cover and cook until the whites are set and the yolks are firm. For a runny-yolk version, use pasteurised eggs and cook until the whites are fully set.",
        "timerSeconds": 360,
        "lookFor": "Whites completely set and yolks firm, not runny.",
        "safetyNote": "Cook the eggs until both the whites and yolks are firm. A runny-yolk version needs pasteurised eggs and fully set whites."
      },
      {
        "id": "step_shk_5",
        "text": "Scatter the parsley and serve from the pan with bread."
      }
    ]
  },
  {
    "id": "ver-peanut-tofu-noodles-1",
    "dishId": "dish-peanut-tofu-noodles",
    "number": 1,
    "servings": 4,
    "minutes": 25,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_ptn_tofu",
        "name": "Firm tofu",
        "quantity": 400,
        "unit": "g",
        "estimated": false,
        "category": "protein"
      },
      {
        "id": "ing_ptn_veg_oil",
        "name": "Vegetable oil",
        "quantity": 2,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_ptn_noodles",
        "name": "Rice noodles",
        "quantity": 250,
        "unit": "g",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_ptn_peanut",
        "name": "Peanut butter",
        "quantity": 3,
        "unit": "tbsp",
        "estimated": false,
        "category": "dairy"
      },
      {
        "id": "ing_ptn_soy",
        "name": "Soy sauce",
        "quantity": 2,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_ptn_lime",
        "name": "Lime",
        "quantity": 1,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_ptn_honey",
        "name": "Runny honey",
        "quantity": 1,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_ptn_garlic",
        "name": "Garlic",
        "quantity": 2,
        "unit": "clove",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_ptn_chilli",
        "name": "Dried chilli flakes",
        "quantity": null,
        "unit": "pinch",
        "estimated": true,
        "category": "spice"
      },
      {
        "id": "ing_ptn_spring",
        "name": "Spring onions",
        "quantity": 3,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_ptn_sesame",
        "name": "Sesame oil",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_ptn_peanuts",
        "name": "Roasted peanuts",
        "quantity": 30,
        "unit": "g",
        "estimated": false,
        "category": "pantry"
      }
    ],
    "steps": [
      {
        "id": "step_ptn_1",
        "text": "Pat the tofu dry, cut it into cubes and fry it in the vegetable oil until golden on most sides.",
        "timerSeconds": 600,
        "lookFor": "Deep golden and crisp at the edges."
      },
      {
        "id": "step_ptn_2",
        "text": "Soak the noodles as the packet says."
      },
      {
        "id": "step_ptn_3",
        "text": "Whisk the peanut butter, soy sauce, lime juice, honey, crushed garlic, chilli and sesame oil with 4 tbsp of hot water until smooth."
      },
      {
        "id": "step_ptn_4",
        "text": "Toss the drained noodles, tofu and sauce together. Top with sliced spring onions and crushed peanuts."
      }
    ]
  },
  {
    "id": "ver-baked-feta-orzo-1",
    "dishId": "dish-baked-feta-orzo",
    "number": 1,
    "servings": 4,
    "minutes": 50,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_bfo_feta",
        "name": "Feta",
        "quantity": 200,
        "unit": "g",
        "estimated": false,
        "category": "dairy"
      },
      {
        "id": "ing_bfo_tomatoes",
        "name": "Cherry tomatoes",
        "quantity": 500,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_bfo_orzo",
        "name": "Orzo",
        "quantity": 300,
        "unit": "g",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_bfo_oil",
        "name": "Olive oil",
        "quantity": 3,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_bfo_garlic",
        "name": "Garlic",
        "quantity": 4,
        "unit": "clove",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_bfo_oregano",
        "name": "Dried oregano",
        "quantity": 2,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_bfo_stock",
        "name": "Vegetable stock",
        "quantity": 700,
        "unit": "ml",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_bfo_salt",
        "name": "Salt",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_bfo_basil",
        "name": "Basil",
        "quantity": null,
        "unit": "piece",
        "estimated": true,
        "category": "produce"
      }
    ],
    "steps": [
      {
        "id": "step_bfo_1",
        "text": "Heat the oven to 200°C."
      },
      {
        "id": "step_bfo_2",
        "text": "Put the feta in the middle of a baking dish, surrounded by the tomatoes, unpeeled garlic and oregano. Drizzle with the oil and roast for 15 minutes, until the tomatoes burst and the feta is golden at the edges.",
        "timerSeconds": 900,
        "lookFor": "Tomatoes burst and the feta is golden at the edges."
      },
      {
        "id": "step_bfo_3",
        "text": "Squeeze the garlic out of its skins and mash it into the feta and tomatoes. Stir in the orzo, stock and salt."
      },
      {
        "id": "step_bfo_4",
        "text": "Bake until the orzo is tender and the liquid has been taken up, adding a splash more stock if it looks dry.",
        "timerSeconds": 1200,
        "lookFor": "Orzo tender, sauce creamy and bubbling at the sides."
      },
      {
        "id": "step_bfo_5",
        "text": "Tear over the basil and rest for 5 minutes before serving.",
        "timerSeconds": 300
      }
    ]
  },
  {
    "id": "ver-mustard-pork-chops-apples-1",
    "dishId": "dish-mustard-pork-chops-apples",
    "number": 1,
    "servings": 4,
    "minutes": 35,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_mpa_chops",
        "name": "Pork chops (about 175 g each)",
        "quantity": 4,
        "unit": "piece",
        "estimated": false,
        "category": "protein"
      },
      {
        "id": "ing_mpa_apples",
        "name": "Apples",
        "quantity": 2,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_mpa_butter",
        "name": "Butter",
        "quantity": 30,
        "unit": "g",
        "estimated": false,
        "category": "dairy"
      },
      {
        "id": "ing_mpa_mustard",
        "name": "Wholegrain mustard",
        "quantity": 2,
        "unit": "tbsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_mpa_thyme",
        "name": "Fresh thyme",
        "quantity": null,
        "unit": "piece",
        "estimated": true,
        "category": "spice"
      },
      {
        "id": "ing_mpa_salt",
        "name": "Salt",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_mpa_pepper",
        "name": "Black pepper",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_mpa_potatoes",
        "name": "New potatoes",
        "quantity": 800,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      }
    ],
    "steps": [
      {
        "id": "step_mpa_1",
        "text": "Boil the potatoes in salted water until tender.",
        "timerSeconds": 1200,
        "lookFor": "A knife slides in with no resistance."
      },
      {
        "id": "step_mpa_2",
        "text": "Season the chops. Sear them in half the butter in a hot pan.",
        "timerSeconds": 240,
        "lookFor": "Deep golden on both sides and clear juices.",
        "safetyNote": "Check the pork reaches 63°C (145°F) in the thickest part and rest it for 3 minutes."
      },
      {
        "id": "step_mpa_3",
        "text": "Lift the chops out to rest. Core and slice the apples into wedges, then fry them in the same pan with the thyme until golden."
      },
      {
        "id": "step_mpa_4",
        "text": "Stir in the mustard, the rest of the butter and a splash of water. Bubble for a minute, then serve with the chops and potatoes.",
        "timerSeconds": 60
      }
    ]
  },
  {
    "id": "ver-herby-fish-cakes-1",
    "dishId": "dish-herby-fish-cakes",
    "number": 1,
    "servings": 4,
    "minutes": 40,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_hfc_potatoes",
        "name": "Floury potatoes",
        "quantity": 800,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_hfc_fish",
        "name": "White fish fillets",
        "quantity": 400,
        "unit": "g",
        "estimated": false,
        "category": "protein"
      },
      {
        "id": "ing_hfc_spring",
        "name": "Spring onions",
        "quantity": 4,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_hfc_parsley",
        "name": "Parsley",
        "quantity": null,
        "unit": "piece",
        "estimated": true,
        "category": "produce"
      },
      {
        "id": "ing_hfc_lemon",
        "name": "Lemon",
        "quantity": 2,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_hfc_flour",
        "name": "Plain flour",
        "quantity": 3,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_hfc_egg",
        "name": "Egg",
        "quantity": 1,
        "unit": "piece",
        "estimated": false,
        "category": "protein"
      },
      {
        "id": "ing_hfc_oil",
        "name": "Vegetable oil",
        "quantity": 3,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_hfc_salt",
        "name": "Salt",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      }
    ],
    "steps": [
      {
        "id": "step_hfc_1",
        "text": "Heat the oven to 200°C. Boil the potatoes until they break apart under a fork.",
        "timerSeconds": 1200,
        "lookFor": "Falling apart at the edges."
      },
      {
        "id": "step_hfc_2",
        "text": "Meanwhile, sit the fish on a lined tray and bake for 8 minutes until opaque and flaking.",
        "timerSeconds": 480,
        "lookFor": "Fish flakes easily and is opaque all the way through.",
        "safetyNote": "The fish must reach 63°C (145°F) in the thickest part and flake easily."
      },
      {
        "id": "step_hfc_3",
        "text": "Mash the potatoes with the fish, sliced spring onions, chopped parsley, zest of one lemon, flour, egg and salt. Shape into 8 cakes."
      },
      {
        "id": "step_hfc_4",
        "text": "Fry the cakes in the oil in batches until deep golden and crisp on both sides.",
        "timerSeconds": 240,
        "lookFor": "Deep golden and crisp on both sides, hot all the way through."
      },
      {
        "id": "step_hfc_5",
        "text": "Drain on kitchen paper and serve with the second lemon cut into wedges."
      }
    ]
  },
  {
    "id": "ver-aubergine-parmigiana-1",
    "dishId": "dish-aubergine-parmigiana",
    "number": 1,
    "servings": 4,
    "minutes": 75,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_apg_aubergines",
        "name": "Aubergines",
        "quantity": 3,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_apg_oil",
        "name": "Olive oil",
        "quantity": 4,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_apg_garlic",
        "name": "Garlic",
        "quantity": 2,
        "unit": "clove",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_apg_tomatoes",
        "name": "Tinned chopped tomatoes",
        "quantity": 800,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_apg_oregano",
        "name": "Dried oregano",
        "quantity": 2,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_apg_salt",
        "name": "Salt",
        "quantity": 1.5,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_apg_mozzarella",
        "name": "Mozzarella",
        "quantity": 250,
        "unit": "g",
        "estimated": false,
        "category": "dairy"
      },
      {
        "id": "ing_apg_parmesan",
        "name": "Parmesan",
        "quantity": 50,
        "unit": "g",
        "estimated": false,
        "category": "dairy"
      },
      {
        "id": "ing_apg_basil",
        "name": "Basil",
        "quantity": null,
        "unit": "piece",
        "estimated": true,
        "category": "produce"
      }
    ],
    "steps": [
      {
        "id": "step_apg_1",
        "text": "Heat the oven to 200°C. Slice the aubergines lengthways, brush with oil and roast until soft and golden.",
        "timerSeconds": 1200,
        "lookFor": "Soft all the way through and golden."
      },
      {
        "id": "step_apg_2",
        "text": "While the aubergines roast, simmer the garlic, tomatoes, oregano and salt in a pan until thick and jammy.",
        "timerSeconds": 900,
        "lookFor": "Thick, dark and glossy."
      },
      {
        "id": "step_apg_3",
        "text": "Layer the aubergine, sauce, torn mozzarella and parmesan in a baking dish, twice, finishing with cheese."
      },
      {
        "id": "step_apg_4",
        "text": "Bake until bubbling and golden on top.",
        "timerSeconds": 1500,
        "lookFor": "Bubbling at the sides and golden brown on top."
      },
      {
        "id": "step_apg_5",
        "text": "Tear over the basil and rest for 10 minutes before cutting.",
        "timerSeconds": 600
      }
    ]
  },
  {
    "id": "ver-weeknight-chicken-curry-1",
    "dishId": "dish-weeknight-chicken-curry",
    "number": 1,
    "servings": 4,
    "minutes": 35,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_wcc_chicken",
        "name": "Chicken breast",
        "quantity": 600,
        "unit": "g",
        "estimated": false,
        "category": "protein"
      },
      {
        "id": "ing_wcc_onion",
        "name": "Onion",
        "quantity": 1,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_wcc_garlic",
        "name": "Garlic",
        "quantity": 3,
        "unit": "clove",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_wcc_ginger",
        "name": "Fresh ginger",
        "quantity": 20,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_wcc_curry",
        "name": "Curry powder",
        "quantity": 2,
        "unit": "tbsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_wcc_tomatoes",
        "name": "Tinned chopped tomatoes",
        "quantity": 400,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_wcc_coconut",
        "name": "Coconut milk",
        "quantity": 400,
        "unit": "ml",
        "estimated": false,
        "category": "dairy"
      },
      {
        "id": "ing_wcc_spinach",
        "name": "Spinach",
        "quantity": 200,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_wcc_oil",
        "name": "Vegetable oil",
        "quantity": 2,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_wcc_salt",
        "name": "Salt",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_wcc_rice",
        "name": "Long-grain rice",
        "quantity": 300,
        "unit": "g",
        "estimated": false,
        "category": "pantry"
      }
    ],
    "steps": [
      {
        "id": "step_wcc_1",
        "text": "Put the rice on to cook as the packet says.",
        "timerSeconds": 720
      },
      {
        "id": "step_wcc_2",
        "text": "Soften the chopped onion in the oil.",
        "timerSeconds": 300,
        "lookFor": "Soft and golden."
      },
      {
        "id": "step_wcc_3",
        "text": "Add the garlic, ginger and curry powder and stir for a minute.",
        "timerSeconds": 60
      },
      {
        "id": "step_wcc_4",
        "text": "Cut the chicken into chunks, add it to the pan and stir until every piece has turned opaque on the outside. Then add the tomatoes and coconut milk and simmer.",
        "timerSeconds": 900,
        "lookFor": "Chicken cooked through and the sauce thick enough to coat a spoon.",
        "safetyNote": "The chicken must reach 74°C (165°F) in the thickest piece."
      },
      {
        "id": "step_wcc_5",
        "text": "Stir the spinach in until it wilts, season with the salt, and serve with the rice."
      }
    ]
  },
  {
    "id": "ver-black-bean-tacos-1",
    "dishId": "dish-black-bean-tacos",
    "number": 1,
    "servings": 4,
    "minutes": 25,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_bbt_beans",
        "name": "Black beans, drained",
        "quantity": 480,
        "unit": "g",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_bbt_onion",
        "name": "Red onion",
        "quantity": 1,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_bbt_garlic",
        "name": "Garlic",
        "quantity": 2,
        "unit": "clove",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_bbt_cumin",
        "name": "Ground cumin",
        "quantity": 2,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_bbt_paprika",
        "name": "Smoked paprika",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_bbt_tortillas",
        "name": "Small tortillas",
        "quantity": 8,
        "unit": "piece",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_bbt_avocado",
        "name": "Avocado",
        "quantity": 2,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_bbt_lime",
        "name": "Lime",
        "quantity": 2,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_bbt_coriander",
        "name": "Coriander",
        "quantity": null,
        "unit": "piece",
        "estimated": true,
        "category": "produce"
      },
      {
        "id": "ing_bbt_oil",
        "name": "Olive oil",
        "quantity": 1,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_bbt_cheddar",
        "name": "Cheddar",
        "quantity": 100,
        "unit": "g",
        "estimated": false,
        "category": "dairy"
      }
    ],
    "steps": [
      {
        "id": "step_bbt_1",
        "text": "Soften the sliced onion in the oil.",
        "timerSeconds": 300,
        "lookFor": "Soft and just golden."
      },
      {
        "id": "step_bbt_2",
        "text": "Add the crushed garlic, cumin and paprika, then the drained beans and a good splash of water. Simmer, mashing a few beans against the pan.",
        "timerSeconds": 300,
        "lookFor": "Thick and creamy, not soupy."
      },
      {
        "id": "step_bbt_3",
        "text": "Warm the tortillas in a dry pan for a few seconds a side."
      },
      {
        "id": "step_bbt_4",
        "text": "Mash the avocado with the juice of one lime and a pinch of salt. Fill the tortillas with beans, avocado, grated cheddar and coriander, with the second lime cut into wedges."
      }
    ]
  },
  {
    "id": "ver-potato-leek-soup-1",
    "dishId": "dish-potato-leek-soup",
    "number": 1,
    "servings": 4,
    "minutes": 35,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_pls_potatoes",
        "name": "Potatoes",
        "quantity": 700,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_pls_leeks",
        "name": "Leeks",
        "quantity": 3,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_pls_butter",
        "name": "Butter",
        "quantity": 30,
        "unit": "g",
        "estimated": false,
        "category": "dairy"
      },
      {
        "id": "ing_pls_stock",
        "name": "Vegetable stock",
        "quantity": 900,
        "unit": "ml",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_pls_milk",
        "name": "Milk",
        "quantity": 200,
        "unit": "ml",
        "estimated": false,
        "category": "dairy"
      },
      {
        "id": "ing_pls_salt",
        "name": "Salt",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_pls_pepper",
        "name": "Black pepper",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_pls_chives",
        "name": "Chives",
        "quantity": null,
        "unit": "piece",
        "estimated": true,
        "category": "produce"
      }
    ],
    "steps": [
      {
        "id": "step_pls_1",
        "text": "Slice the leeks, wash them well and soften them in the butter without browning.",
        "timerSeconds": 480,
        "lookFor": "Soft and glossy, not coloured."
      },
      {
        "id": "step_pls_2",
        "text": "Add the peeled, cubed potatoes and the stock. Simmer until the potatoes crumble.",
        "timerSeconds": 900,
        "lookFor": "The potatoes break apart at the edge of a spoon."
      },
      {
        "id": "step_pls_3",
        "text": "Mash or blend to the texture you like, then stir in the milk, salt and pepper and warm through."
      },
      {
        "id": "step_pls_4",
        "text": "Serve with chopped chives and plenty of black pepper."
      }
    ]
  },
  {
    "id": "ver-stuffed-peppers-1",
    "dishId": "dish-stuffed-peppers",
    "number": 1,
    "servings": 4,
    "minutes": 65,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_stp_peppers",
        "name": "Red peppers",
        "quantity": 4,
        "unit": "piece",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_stp_rice",
        "name": "Long-grain rice",
        "quantity": 200,
        "unit": "g",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_stp_tomatoes",
        "name": "Tinned chopped tomatoes",
        "quantity": 400,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_stp_onion",
        "name": "Onion",
        "quantity": 1,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_stp_garlic",
        "name": "Garlic",
        "quantity": 2,
        "unit": "clove",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_stp_oregano",
        "name": "Dried oregano",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_stp_cheddar",
        "name": "Cheddar",
        "quantity": 120,
        "unit": "g",
        "estimated": false,
        "category": "dairy"
      },
      {
        "id": "ing_stp_oil",
        "name": "Olive oil",
        "quantity": 2,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_stp_salt",
        "name": "Salt",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      }
    ],
    "steps": [
      {
        "id": "step_stp_1",
        "text": "Cook the rice as the packet says. Heat the oven to 190°C and halve the peppers through the stem, scooping out the seeds.",
        "timerSeconds": 900
      },
      {
        "id": "step_stp_2",
        "text": "Soften the onion and garlic in the oil, add the tomatoes, oregano and salt, and simmer until thick.",
        "timerSeconds": 600,
        "lookFor": "Thick and jammy."
      },
      {
        "id": "step_stp_3",
        "text": "Drain the rice, stir it through the sauce and pack it into the pepper halves. Top with the grated cheddar."
      },
      {
        "id": "step_stp_4",
        "text": "Bake until the peppers are soft and the cheese is bubbling and browned.",
        "timerSeconds": 2100,
        "lookFor": "Peppers slumped and soft, cheese golden on top."
      },
      {
        "id": "step_stp_5",
        "text": "Rest for 5 minutes before serving.",
        "timerSeconds": 300
      }
    ]
  },
  {
    "id": "ver-chilli-prawn-stir-fry-1",
    "dishId": "dish-chilli-prawn-stir-fry",
    "number": 1,
    "servings": 4,
    "minutes": 20,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_cps_prawns",
        "name": "Raw prawns",
        "quantity": 400,
        "unit": "g",
        "estimated": false,
        "category": "protein"
      },
      {
        "id": "ing_cps_noodles",
        "name": "Egg noodles",
        "quantity": 300,
        "unit": "g",
        "estimated": false,
        "category": "protein"
      },
      {
        "id": "ing_cps_broccoli",
        "name": "Tenderstem broccoli",
        "quantity": 200,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_cps_garlic",
        "name": "Garlic",
        "quantity": 3,
        "unit": "clove",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_cps_ginger",
        "name": "Fresh ginger",
        "quantity": 20,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_cps_sweet",
        "name": "Sweet chilli sauce",
        "quantity": 3,
        "unit": "tbsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_cps_soy",
        "name": "Soy sauce",
        "quantity": 2,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_cps_oil",
        "name": "Vegetable oil",
        "quantity": 2,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_cps_lime",
        "name": "Lime",
        "quantity": 1,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_cps_spring",
        "name": "Spring onions",
        "quantity": 3,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      }
    ],
    "steps": [
      {
        "id": "step_cps_1",
        "text": "Cook the noodles as the packet says, then drain them."
      },
      {
        "id": "step_cps_2",
        "text": "Get a wok very hot with the oil. Add the prawns and stir until they turn pink all over.",
        "timerSeconds": 180,
        "lookFor": "Pink all over and curled into a C shape.",
        "safetyNote": "Check the prawns reach 63°C (145°F) in the thickest part."
      },
      {
        "id": "step_cps_3",
        "text": "Add the halved broccoli, sliced garlic and grated ginger, and stir for 2 minutes.",
        "timerSeconds": 120
      },
      {
        "id": "step_cps_4",
        "text": "Add the noodles, sweet chilli sauce and soy sauce. Toss until everything is hot, then finish with lime juice and sliced spring onions."
      }
    ]
  },
  {
    "id": "ver-cauliflower-cheese-bake-1",
    "dishId": "dish-cauliflower-cheese-bake",
    "number": 1,
    "servings": 4,
    "minutes": 45,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_ccb_cauliflower",
        "name": "Cauliflower",
        "quantity": 1,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_ccb_milk",
        "name": "Milk",
        "quantity": 500,
        "unit": "ml",
        "estimated": false,
        "category": "dairy"
      },
      {
        "id": "ing_ccb_butter",
        "name": "Butter",
        "quantity": 40,
        "unit": "g",
        "estimated": false,
        "category": "dairy"
      },
      {
        "id": "ing_ccb_flour",
        "name": "Plain flour",
        "quantity": 40,
        "unit": "g",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_ccb_cheddar",
        "name": "Cheddar",
        "quantity": 150,
        "unit": "g",
        "estimated": false,
        "category": "dairy"
      },
      {
        "id": "ing_ccb_mustard",
        "name": "Mustard",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_ccb_salt",
        "name": "Salt",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_ccb_pepper",
        "name": "Black pepper",
        "quantity": null,
        "unit": "pinch",
        "estimated": true,
        "category": "spice"
      },
      {
        "id": "ing_ccb_breadcrumbs",
        "name": "Breadcrumbs",
        "quantity": 40,
        "unit": "g",
        "estimated": false,
        "category": "pantry"
      }
    ],
    "steps": [
      {
        "id": "step_ccb_1",
        "text": "Heat the oven to 200°C. Boil the cauliflower florets until just tender at the stem.",
        "timerSeconds": 300,
        "lookFor": "Tender at the stem, still holding together."
      },
      {
        "id": "step_ccb_2",
        "text": "Melt the butter, stir in the flour for a minute, then whisk in the milk until thick and smooth.",
        "timerSeconds": 300,
        "lookFor": "Coats the back of a spoon."
      },
      {
        "id": "step_ccb_3",
        "text": "Take the sauce off the heat and stir in the cheddar, mustard, salt and pepper."
      },
      {
        "id": "step_ccb_4",
        "text": "Tip the cauliflower into a baking dish, pour the sauce over and scatter the breadcrumbs."
      },
      {
        "id": "step_ccb_5",
        "text": "Bake until golden and bubbling at the edges.",
        "timerSeconds": 1200,
        "lookFor": "Golden brown breadcrumbs and bubbling sauce."
      }
    ]
  },
  {
    "id": "ver-beef-chilli-1",
    "dishId": "dish-beef-chilli",
    "number": 1,
    "servings": 6,
    "minutes": 75,
    "reason": "Starter recipe from the kitchen.",
    "createdAt": "2026-10-15T18:00:00Z",
    "ingredients": [
      {
        "id": "ing_bch_mince",
        "name": "Beef mince",
        "quantity": 750,
        "unit": "g",
        "estimated": false,
        "category": "protein"
      },
      {
        "id": "ing_bch_onion",
        "name": "Onion",
        "quantity": 2,
        "unit": "piece",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_bch_garlic",
        "name": "Garlic",
        "quantity": 4,
        "unit": "clove",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_bch_cumin",
        "name": "Ground cumin",
        "quantity": 2,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_bch_paprika",
        "name": "Smoked paprika",
        "quantity": 2,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_bch_chilli",
        "name": "Dried chilli flakes",
        "quantity": 1,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_bch_puree",
        "name": "Tomato purée",
        "quantity": 2,
        "unit": "tbsp",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_bch_tomatoes",
        "name": "Tinned chopped tomatoes",
        "quantity": 800,
        "unit": "g",
        "estimated": false,
        "category": "produce"
      },
      {
        "id": "ing_bch_kidney",
        "name": "Kidney beans, drained",
        "quantity": 480,
        "unit": "g",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_bch_stock",
        "name": "Beef stock",
        "quantity": 400,
        "unit": "ml",
        "estimated": false,
        "category": "protein"
      },
      {
        "id": "ing_bch_oil",
        "name": "Vegetable oil",
        "quantity": 1,
        "unit": "tbsp",
        "estimated": false,
        "category": "pantry"
      },
      {
        "id": "ing_bch_salt",
        "name": "Salt",
        "quantity": 1.5,
        "unit": "tsp",
        "estimated": false,
        "category": "spice"
      },
      {
        "id": "ing_bch_rice",
        "name": "Long-grain rice",
        "quantity": 300,
        "unit": "g",
        "estimated": false,
        "category": "pantry"
      }
    ],
    "steps": [
      {
        "id": "step_bch_1",
        "text": "Brown the mince in the oil in a heavy pan, breaking it up until no pink is left.",
        "lookFor": "Well browned with no pink left.",
        "safetyNote": "The mince must reach 71°C (160°F) in the middle, with no pink."
      },
      {
        "id": "step_bch_2",
        "text": "Add the chopped onion, garlic, cumin, paprika, chilli flakes and tomato purée. Stir for 2 minutes.",
        "timerSeconds": 120
      },
      {
        "id": "step_bch_3",
        "text": "Add the tomatoes, drained kidney beans, stock and salt. Simmer gently with the lid ajar, stirring now and then.",
        "timerSeconds": 2400,
        "lookFor": "Thick and glossy, with a spoon leaving a trail behind it."
      },
      {
        "id": "step_bch_4",
        "text": "Rest for 5 minutes. Cook the rice as the packet says and serve the chilli on top.",
        "timerSeconds": 300
      }
    ]
  }
];

export const SEED_COOKS: Cook[] = [
  {
    id: 'cook-1',
    dishId: 'dish-peanut-tofu-noodles',
    versionId: 'ver-peanut-tofu-noodles-1',
    title: 'Peanut tofu noodles',
    cookedAt: '2026-11-28T19:30:00Z',
    feedback: 'Loved it, really punchy with lime.',
    eaterIds: ['you'],
    rating: 'solid',
  },
  {
    id: 'cook-2',
    dishId: 'dish-red-lentil-dal',
    versionId: 'ver-red-lentil-dal-1',
    title: 'Red lentil dal',
    cookedAt: '2026-12-08T19:00:00Z',
    feedback: 'Needed 5 minutes longer to thicken nicely.',
    eaterIds: ['you', 'sam'],
    rating: 'tweak',
  },
  {
    id: 'cook-3',
    dishId: 'dish-miso-butter-salmon',
    versionId: 'ver-miso-butter-salmon-2',
    title: 'Miso butter salmon',
    cookedAt: '2026-12-15T18:50:00Z',
    feedback: 'Extra honey gave a brilliant glaze.',
    eaterIds: ['you', 'sam'],
    rating: 'again',
    appliedVersionNumber: 2,
  },
  {
    id: 'cook-4',
    dishId: 'dish-lemon-garlic-chicken-thighs',
    versionId: 'ver-lemon-garlic-chicken-thighs-2',
    title: 'Lemon garlic chicken thighs',
    cookedAt: '2026-12-18T19:15:00Z',
    feedback: 'Bit salty, and it needed longer.',
    eaterIds: ['you', 'sam', 'nan'],
    rating: 'tweak',
    appliedVersionNumber: 2,
  },
  {
    id: 'cook-5',
    dishId: 'dish-baked-feta-orzo',
    versionId: 'ver-baked-feta-orzo-1',
    title: 'Baked feta orzo',
    cookedAt: '2026-12-22T19:00:00Z',
    feedback: 'So good straight from the baking dish.',
    eaterIds: ['you', 'sam'],
    rating: 'again',
  },
  {
    id: 'cook-6',
    dishId: 'dish-chilli-prawn-stir-fry',
    versionId: 'ver-chilli-prawn-stir-fry-1',
    title: 'Chilli prawn stir-fry',
    cookedAt: '2026-12-23T19:15:00Z',
    feedback: 'Fastest dinner of the week.',
    eaterIds: ['you', 'sam'],
    rating: 'again',
  },
];

export const SEED_SHOPPING_ITEMS: ShoppingItem[] = [
  {
    id: 'shop-prawns',
    name: 'Raw prawns',
    quantity: 400,
    unit: 'g',
    aisle: 'Fish & meat',
    checked: false,
    fromDishId: 'dish-chilli-prawn-stir-fry',
    fromDishName: 'Chilli prawn stir-fry',
    probablyHave: false,
  },
  {
    id: 'shop-chicken',
    name: 'Chicken thighs, bone in, skin on',
    quantity: 1200,
    unit: 'g',
    aisle: 'Fish & meat',
    checked: false,
    fromDishId: 'dish-lemon-garlic-chicken-thighs',
    fromDishName: 'Lemon garlic chicken thighs',
    probablyHave: false,
  },
  {
    id: 'shop-tomatoes',
    name: 'Cherry tomatoes',
    quantity: 500,
    unit: 'g',
    aisle: 'Veg & herbs',
    checked: true,
    fromDishId: 'dish-baked-feta-orzo',
    fromDishName: 'Baked feta orzo',
    probablyHave: false,
  },
  {
    id: 'shop-broccoli',
    name: 'Tenderstem broccoli',
    quantity: 200,
    unit: 'g',
    aisle: 'Veg & herbs',
    checked: false,
    fromDishId: 'dish-chilli-prawn-stir-fry',
    fromDishName: 'Chilli prawn stir-fry',
    probablyHave: false,
  },
  {
    id: 'shop-garlic',
    name: 'Garlic',
    quantity: 8,
    unit: 'clove',
    aisle: 'Veg & herbs',
    checked: false,
    fromDishId: 'dish-lemon-garlic-chicken-thighs',
    fromDishName: 'Lemon garlic chicken thighs',
    probablyHave: false,
  },
  {
    id: 'shop-lemon',
    name: 'Lemon',
    quantity: 2,
    unit: 'piece',
    aisle: 'Veg & herbs',
    checked: false,
    fromDishId: 'dish-lemon-garlic-chicken-thighs',
    fromDishName: 'Lemon garlic chicken thighs',
    probablyHave: false,
  },
  {
    id: 'shop-feta',
    name: 'Feta',
    quantity: 200,
    unit: 'g',
    aisle: 'Dairy',
    checked: false,
    fromDishId: 'dish-baked-feta-orzo',
    fromDishName: 'Baked feta orzo',
    probablyHave: false,
  },
  {
    id: 'shop-salt',
    name: 'Salt',
    quantity: 1,
    unit: 'pinch',
    aisle: 'Cupboard',
    checked: false,
    fromDishId: 'dish-lemon-garlic-chicken-thighs',
    fromDishName: 'Lemon garlic chicken thighs',
    probablyHave: true,
  },
];

export const SEED_PATTERN_INSIGHTS: PatternInsight[] = [
  {
    id: 'pat-oven',
    text: 'Oven roasts usually take about 5–10 minutes longer than written in your oven.',
    kind: 'oven',
    dishCount: 2,
  },
  {
    id: 'pat-seasoning',
    text: 'You tend to dial salt down by a quarter after the first cook.',
    kind: 'seasoning',
    dishCount: 2,
  },
];
