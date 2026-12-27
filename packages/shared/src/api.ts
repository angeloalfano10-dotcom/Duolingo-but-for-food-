// A sample Api over the sample data. Screens build against this until the real data layer
// (app/src/data, task C9) replaces it. It is deliberately simple: the rules that matter
// (versions never get overwritten, allergies always come first) are kept, the rest is a stand-in.

import {
  EMPTY_COOKS,
  EMPTY_DISHES,
  EMPTY_LIST,
  EMPTY_PEOPLE,
  HOUSEHOLD_ID,
  SAMPLE_COOKS,
  SAMPLE_DISHES,
  SAMPLE_ERRORS,
  SAMPLE_LOOK_ANSWERS,
  SAMPLE_PEOPLE,
  SAMPLE_PROPOSALS,
  SAMPLE_TONIGHT_PICK,
  SAMPLE_VERSIONS,
  SAMPLE_LIST,
} from './sample.ts';
import type {
  Api,
  Change,
  Cook,
  Dish,
  DishWithVersion,
  Id,
  ImportDishInput,
  ListItem,
  LookAnswer,
  LookInput,
  Person,
  Proposal,
  SaveCookInput,
  SavePersonInput,
  TonightInput,
  TonightPick,
  Version,
} from './types.ts';
import { parseChange, parseVersion } from './validate.ts';

export interface SampleApiState {
  dishes: Dish[];
  versions: Version[];
  proposals: Proposal[];
  cooks: Cook[];
  people: Person[];
  list: ListItem[];
}

export interface SampleApiOptions {
  /** Start from different data, e.g. the empty states. Anything left out uses the samples. */
  state?: Partial<SampleApiState>;
  /** The clock is only used for createdAt on new versions; tests pass a fixed one. */
  now?: () => string;
}

// The fixtures are plain data. Use JSON so the sample API also runs on Expo's Hermes runtime.
function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function emptyState(): SampleApiState {
  return copy({
    dishes: EMPTY_DISHES,
    versions: [],
    proposals: [],
    cooks: EMPTY_COOKS,
    people: EMPTY_PEOPLE,
    list: EMPTY_LIST,
  });
}

const VAGUE = /^(it was |that was )?(fine|nice|good|okay|ok|alright|not bad)\.?$/i;

export function createSampleApi(options: SampleApiOptions = {}): Api {
  const state: SampleApiState = copy({
    dishes: SAMPLE_DISHES,
    versions: SAMPLE_VERSIONS,
    proposals: SAMPLE_PROPOSALS,
    cooks: SAMPLE_COOKS,
    people: SAMPLE_PEOPLE,
    list: SAMPLE_LIST,
    ...options.state,
  });
  const now = options.now ?? (() => new Date().toISOString());
  let counter = 0;
  const nextId = (prefix: string) => `${prefix}_${++counter}`;

  const versionById = (id: Id): Version => {
    const version = state.versions.find((v) => v.id === id);
    if (!version) throw new Error(`No version ${id}`);
    return version;
  };

  const dishById = (id: Id): Dish => {
    const dish = state.dishes.find((d) => d.id === id);
    if (!dish) throw new Error(`No dish ${id}`);
    return dish;
  };

  const currentVersion = (dish: Dish): Version => versionById(dish.currentVersionId);

  const missingFor = (dishId: Id): string[] =>
    state.list
      .filter((item) => item.forDishes.includes(dishId) && !item.ticked && !item.probablyHave)
      .map((item) => item.name);

  const clashes = (dish: Dish, peopleEating: Person[]): boolean => {
    const names = currentVersion(dish).ingredients.map((i) => i.name.toLowerCase());
    return peopleEating.some((person) =>
      person.allergies.some((allergy) => {
        const word = allergy.trim().toLowerCase();
        return word.length > 0 && names.some((name) => name.includes(word));
      }),
    );
  };

  return {
    async importDish(input: ImportDishInput): Promise<Id> {
      if (!input.url && !input.photoUri && !input.text) {
        throw new Error(SAMPLE_ERRORS.importUnreadable);
      }
      const firstLine = (input.text ?? '').split('\n')[0]?.trim() ?? '';
      const name = firstLine.length > 0 && firstLine.length <= 60 ? firstLine : 'New dish';
      const dishId = nextId('d_new');
      const versionId = nextId('v_new');
      const version: Version = {
        id: versionId,
        dishId,
        number: 1,
        servings: 2,
        minutes: 30,
        ingredients: [],
        steps: [{ id: nextId('step_new'), text: 'Check the recipe and fill in the steps.' }],
        createdAt: now(),
      };
      const dish: Dish = {
        id: dishId,
        householdId: HOUSEHOLD_ID,
        name,
        currentVersionId: versionId,
        timesMade: 0,
      };
      if (input.url) dish.sourceUrl = input.url;
      if (input.photoUri) dish.photoUrl = input.photoUri;
      state.dishes.push(dish);
      state.versions.push(version);
      return dishId;
    },

    async getDish(id: Id): Promise<DishWithVersion> {
      const dish = dishById(id);
      const version = currentVersion(dish);
      const older = state.versions
        .filter((v) => v.dishId === dish.id && v.number < version.number)
        .sort((a, b) => b.number - a.number)[0];
      const result: DishWithVersion = { dish, version };
      if (older) result.previous = older;
      return copy(result);
    },

    async searchDishes(query: string): Promise<Dish[]> {
      const q = query.trim().toLowerCase();
      return copy(state.dishes.filter((d) => d.name.toLowerCase().includes(q)));
    },

    async tonight(input: TonightInput): Promise<TonightPick> {
      const eating = state.people.filter((p) => input.eaterIds.includes(p.id));
      let choices = state.dishes.filter(
        (d) => !input.exclude.includes(d.id) && !clashes(d, eating),
      );
      if (choices.length === 0) throw new Error(SAMPLE_ERRORS.tonightNothing);

      if (input.mode === 'quick') {
        const quick = choices.filter((d) => currentVersion(d).minutes <= 30);
        if (quick.length > 0) choices = quick;
      }
      if (input.mode === 'cant_be_bothered') {
        choices = [...choices].sort((a, b) => missingFor(a.id).length - missingFor(b.id).length);
      }

      const chosen =
        input.mode === 'cant_be_bothered'
          ? choices[0]!
          : choices.find((d) => d.id === SAMPLE_TONIGHT_PICK.dishId) ?? choices[0]!;
      const minutes = currentVersion(chosen).minutes;
      const missing = missingFor(chosen.id);
      const reason =
        missing.length > 0
          ? `${minutes} minutes. Just grab ${missing.join(' and ').toLowerCase()}.`
          : `${minutes} minutes. You've got everything for it.`;
      return { dishId: chosen.id, reason, missing, minutes };
    },

    async look(input: LookInput): Promise<LookAnswer> {
      if (!input.photoUri) throw new Error(SAMPLE_ERRORS.lookFailed);
      const verdicts = Object.keys(SAMPLE_LOOK_ANSWERS) as LookAnswer['verdict'][];
      const seed = [...input.photoUri, input.stepId].reduce(
        (sum, ch) => (sum + ch.charCodeAt(0)) % 9973,
        0,
      );
      // Screens show every answer in a row; real answers come from task C7.
      return copy(SAMPLE_LOOK_ANSWERS[verdicts[seed % verdicts.length]!]);
    },

    async saveCook(input: SaveCookInput): Promise<Id> {
      const id = nextId('c_new');
      state.cooks.push({ ...input, id, eaterIds: [...input.eaterIds] });
      if (input.dishId) {
        const dish = state.dishes.find((d) => d.id === input.dishId);
        if (dish) {
          dish.timesMade += 1;
          if (!dish.lastMadeAt || Date.parse(input.cookedAt) > Date.parse(dish.lastMadeAt)) {
            dish.lastMadeAt = input.cookedAt;
          }
        }
      }
      return id;
    },

    async propose(input: { cookId: Id; feedback: string; mutationId?: Id }): Promise<Proposal> {
      const cook = state.cooks.find((c) => c.id === input.cookId);
      if (!cook) throw new Error(`No cook ${input.cookId}`);
      const text = input.feedback.trim();
      const dishId = cook.dishId;
      const dish = dishId ? state.dishes.find((d) => d.id === dishId) : undefined;
      if (!dish) throw new Error('That cook is not linked to a dish.');
      const base = currentVersion(dish);
      const proposal: Proposal = {
        id: nextId('pr_new'),
        dishId: dish.id,
        baseVersionId: base.id,
        changes: [],
        reason: '',
        confidence: 'low',
      };
      if (text === '' || VAGUE.test(text)) {
        proposal.reason = "Not much to go on. What would you change?";
      } else {
        const salt = base.ingredients.find(
          (i) => i.name.toLowerCase().includes('salt') && typeof i.quantity === 'number',
        );
        if (salt && /salt/i.test(text)) {
          const from = salt.quantity as number;
          proposal.changes.push({
            target: 'ingredient',
            targetId: salt.id,
            field: 'quantity',
            from,
            to: Math.round(from * 0.75 * 100) / 100,
          });
        }
        if (/longer|more time|undercooked|raw/i.test(text)) {
          const timer = base.steps.find((s) => typeof s.timerSeconds === 'number');
          if (timer) {
            proposal.changes.push({
              target: 'step',
              targetId: timer.id,
              field: 'timerSeconds',
              from: timer.timerSeconds!,
              to: timer.timerSeconds! + 600,
            });
          }
        }
        proposal.confidence = proposal.changes.length > 0 ? 'high' : 'low';
        proposal.reason =
          proposal.changes.length > 0
            ? 'Small changes, based on what you said.'
            : "Not sure what to change from that. Want to say a bit more?";
      }
      state.proposals.push(proposal);
      return copy(proposal);
    },

    async acceptProposal(id: Id, edits?: Change[]): Promise<Version> {
      const index = state.proposals.findIndex((p) => p.id === id);
      if (index < 0) throw new Error(`No proposal ${id}`);
      const proposal = state.proposals[index]!;
      const base = versionById(proposal.baseVersionId);
      const dish = dishById(proposal.dishId);
      if (dish.currentVersionId !== base.id || base.dishId !== dish.id) {
        throw new Error('That proposal is based on a recipe that is no longer the current version.');
      }
      const changes = (edits ?? proposal.changes).map(parseChange);

      const next = copy(base);
      next.id = nextId(`v_${dish.id}`);
      next.number = base.number + 1;
      next.createdAt = now();
      next.reason = proposal.reason;

      for (const change of changes) {
        if (change.target === 'ingredient') {
          const ingredient = next.ingredients.find((i) => i.id === change.targetId);
          if (!ingredient) throw new Error(`No ingredient ${change.targetId} in ${base.id}`);
          const value = typeof change.to === 'number' ? change.to : Number(change.to);
          if (!Number.isFinite(value) || value <= 0) {
            throw new Error(`Bad quantity for ${change.targetId}`);
          }
          ingredient.quantity = value;
        } else {
          const step = next.steps.find((s) => s.id === change.targetId);
          if (!step) throw new Error(`No step ${change.targetId} in ${base.id}`);
          if (change.field === 'timerSeconds') {
            const value = typeof change.to === 'number' ? change.to : Number(change.to);
            if (!Number.isFinite(value) || value < 1) {
              throw new Error(`Bad timer for ${change.targetId}`);
            }
            step.timerSeconds = value;
          } else {
            step.text = String(change.to);
          }
        }
      }

      // The old version stays exactly as it was; this one is added beside it.
      state.versions.push(parseVersion(next));
      dish.currentVersionId = next.id;
      state.proposals.splice(index, 1);
      return next;
    },

    async rejectProposal(id: Id): Promise<void> {
      const index = state.proposals.findIndex((p) => p.id === id);
      if (index >= 0) state.proposals.splice(index, 1);
    },

    async cooks(month: string): Promise<Cook[]> {
      return copy(state.cooks
        .filter((c) => c.cookedAt.startsWith(month))
        .sort((a, b) => b.cookedAt.localeCompare(a.cookedAt)));
    },

    async people(): Promise<Person[]> {
      return copy(state.people);
    },

    async savePerson(person: SavePersonInput): Promise<Person> {
      const id = person.id ?? nextId('p_new');
      const saved: Person = {
        id,
        name: person.name,
        allergies: [...person.allergies],
        dislikes: [...person.dislikes],
        loves: [...person.loves],
      };
      const index = state.people.findIndex((p) => p.id === id);
      if (index >= 0) state.people[index] = saved;
      else state.people.push(saved);
      return copy(saved);
    },

    async list(): Promise<ListItem[]> {
      return copy(state.list);
    },

    async addDishToList(dishId: Id): Promise<void> {
      const dish = dishById(dishId);
      const version = currentVersion(dish);
      for (const ingredient of version.ingredients) {
        const existing = state.list.find(
          (item) => item.name.toLowerCase() === ingredient.name.toLowerCase(),
        );
        if (existing) {
          if (!existing.forDishes.includes(dishId)) existing.forDishes.push(dishId);
          continue;
        }
        state.list.push({
          id: nextId('li_new'),
          name: ingredient.name,
          amount:
            ingredient.quantity === null
              ? ingredient.unit === 'to_taste'
                ? 'to taste'
                : 'a bit'
              : `${ingredient.quantity} ${ingredient.unit}`,
          aisle: 'Other',
          forDishes: [dishId],
          probablyHave: false,
          ticked: false,
        });
      }
    },

    async tickItem(id: Id, ticked: boolean): Promise<void> {
      const item = state.list.find((i) => i.id === id);
      if (!item) throw new Error(`No list item ${id}`);
      item.ticked = ticked;
    },
  };
}
