import type { CookTimer, Dish, LookAnswer, LookVerdict, Version } from './types';

export interface CookSessionPreview {
  cookId: string;
  dish: Dish;
  version: Version;
  dominantHex: string;
  /** Optional photo source URI. Undefined renders BRAND.md plain butter screen. */
  photoSource?: string;
  initialStepIndex: number;
  initialTimers: CookTimer[];
  lookCheckPrompt: string;
}

/**
 * Preview data aligned with TASKS.md section 2 shapes.
 * Real data will plug in through `app/src/data/` once C1/C2 land.
 */
export const PREVIEW_COOK_SESSIONS: Record<string, CookSessionPreview> = {
  'roast-chicken': {
    cookId: 'cook-roast-chicken-08',
    dominantHex: '#5E3A1E',
    lookCheckPrompt: "Checking for deep brown skin around the legs and breast.",
    dish: {
      id: 'roast-chicken',
      householdId: 'hh-demo',
      name: 'Roast chicken',
      currentVersionId: 'ver-rc-7',
      timesMade: 7,
      lastMadeAt: '2026-12-19T18:30:00Z',
    },
    version: {
      id: 'ver-rc-7',
      dishId: 'roast-chicken',
      number: 7,
      servings: 4,
      minutes: 70,
      reason: 'Ten minutes longer and less salt this time.',
      createdAt: '2026-12-19T18:30:00Z',
      ingredients: [
        { id: 'ing-1', name: 'Whole chicken', quantity: 1, unit: 'piece', estimated: false },
        { id: 'ing-2', name: 'Fine salt', quantity: 1.5, unit: 'tsp', estimated: false },
        { id: 'ing-3', name: 'Olive oil', quantity: 2, unit: 'tbsp', estimated: false },
        { id: 'ing-4', name: 'Lemon', quantity: 1, unit: 'piece', estimated: false },
        { id: 'ing-5', name: 'Garlic', quantity: 4, unit: 'clove', estimated: false },
      ],
      steps: [
        {
          id: 'step-roast',
          text: "Leave it in until the skin's deep brown.",
          lookFor: 'Deep brown, blistered skin with golden fat in the pan.',
          timerSeconds: 26 * 60 + 40,
          meanwhile: 'Good time to do the potatoes.',
        },
        {
          id: 'step-rest',
          text: 'Pull it out and let it rest uncovered.',
          lookFor: 'Resting on a warm board keeps the skin crisp.',
          timerSeconds: 15 * 60,
          meanwhile: 'Warm the plates and toss the greens.',
        },
        {
          id: 'step-carve',
          text: 'Carve it at the table and spoon over the pan juices.',
          lookFor: 'Clear juices in the tray with soft roasted garlic.',
          meanwhile: "That's dinner. Go eat.",
        },
      ],
    },
    initialStepIndex: 0,
    initialTimers: [
      {
        id: 'timer-chicken',
        label: 'Chicken',
        durationSeconds: 45 * 60,
        remainingMs: (26 * 60 + 40) * 1000,
        endAt: null,
        status: 'running',
        stepId: 'step-roast',
      },
      {
        id: 'timer-potatoes',
        label: 'Potatoes',
        durationSeconds: 30 * 60,
        remainingMs: (18 * 60 + 15) * 1000,
        endAt: null,
        status: 'running',
        stepId: 'step-roast',
      },
      {
        id: 'timer-rest',
        label: 'Rest',
        durationSeconds: 15 * 60,
        remainingMs: 15 * 60 * 1000,
        endAt: null,
        status: 'idle',
        stepId: 'step-rest',
      },
    ],
  },
  'prawn-spaghetti': {
    cookId: 'cook-prawn-spaghetti-03',
    dominantHex: '#3B2018',
    lookCheckPrompt: 'Checking the garlic and chilli before the prawns go in.',
    dish: {
      id: 'prawn-spaghetti',
      householdId: 'hh-demo',
      name: 'Prawn spaghetti',
      currentVersionId: 'ver-ps-3',
      timesMade: 3,
      lastMadeAt: '2026-12-16T19:10:00Z',
    },
    version: {
      id: 'ver-ps-3',
      dishId: 'prawn-spaghetti',
      number: 3,
      servings: 2,
      minutes: 22,
      reason: 'Added an extra splash of pasta water.',
      createdAt: '2026-12-16T19:10:00Z',
      ingredients: [
        { id: 'ing-ps-1', name: 'Spaghetti', quantity: 200, unit: 'g', estimated: false },
        { id: 'ing-ps-2', name: 'Raw prawns', quantity: 220, unit: 'g', estimated: false },
        { id: 'ing-ps-3', name: 'Garlic', quantity: 3, unit: 'clove', estimated: false },
      ],
      steps: [
        {
          id: 'step-simmer',
          text: 'Keep it moving until the sauce clings to the pasta.',
          lookFor: 'Glossy sauce pooling lightly around the spaghetti.',
          timerSeconds: 2 * 60 + 30,
          meanwhile: 'Grab a handful of parsley to finish.',
        },
        {
          id: 'step-serve',
          text: 'Take it off the heat and squeeze over half a lemon.',
          meanwhile: 'Bowls on the table while it is still glossy.',
        },
      ],
    },
    initialStepIndex: 0,
    initialTimers: [
      {
        id: 'timer-pasta',
        label: 'Pasta',
        durationSeconds: 8 * 60,
        remainingMs: (2 * 60 + 30) * 1000,
        endAt: null,
        status: 'running',
        stepId: 'step-simmer',
      },
      {
        id: 'timer-pan',
        label: 'Pan',
        durationSeconds: 4 * 60,
        remainingMs: 95 * 1000,
        endAt: null,
        status: 'paused',
        stepId: 'step-simmer',
      },
    ],
  },
};

/**
 * Preview Look answers matching TASKS.md `LookAnswer` shape.
 * Warm, honest phrasing — NEVER claims food is "safe to eat".
 */
export const PREVIEW_LOOK_ANSWERS: Record<LookVerdict, LookAnswer> = {
  not_yet: {
    verdict: 'not_yet',
    headline: 'Nearly there',
    detail: "Two more minutes. Keep it moving so it doesn't catch.",
    addSeconds: 120,
  },
  ready: {
    verdict: 'ready',
    headline: 'Looks right to me',
    detail: "The colour's where you want it. Pull it off the heat whenever you're ready.",
  },
  fix_it: {
    verdict: 'fix_it',
    headline: "It's browning fast",
    detail: 'Turn the heat down a notch and add a splash of water. Give it one more minute.',
    addSeconds: 60,
  },
  unclear: {
    verdict: 'unclear',
    headline: "Can't quite tell",
    detail: "It's a bit dark or blurry here. Step closer to the light and try another photo.",
  },
};

export const LOOK_VERDICT_OPTIONS: { value: LookVerdict; label: string }[] = [
  { value: 'not_yet', label: 'Nearly there' },
  { value: 'ready', label: 'Ready' },
  { value: 'fix_it', label: 'Fix it' },
  { value: 'unclear', label: 'Unclear' },
];

export function resolveCookSession(dishId?: string): CookSessionPreview {
  if (dishId && PREVIEW_COOK_SESSIONS[dishId]) {
    return PREVIEW_COOK_SESSIONS[dishId];
  }
  return PREVIEW_COOK_SESSIONS['roast-chicken'] as CookSessionPreview;
}

export function resolveLookAnswer(verdict?: string): LookAnswer {
  if (
    verdict === 'not_yet' ||
    verdict === 'ready' ||
    verdict === 'fix_it' ||
    verdict === 'unclear'
  ) {
    return PREVIEW_LOOK_ANSWERS[verdict];
  }
  return PREVIEW_LOOK_ANSWERS.not_yet;
}
