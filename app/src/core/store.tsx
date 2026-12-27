import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  SEED_COOKS,
  SEED_DISHES,
  SEED_DISHLISTS,
  SEED_KITCHEN_PROFILE,
  SEED_PATTERN_INSIGHTS,
  SEED_PEOPLE,
  SEED_SHOPPING_ITEMS,
  SEED_VERSIONS,
} from './seedData';
import { clearPersistedState, loadPersistedState, savePersistedState } from './storage';
import { getTonightPicksFromState } from './tonightEngine';
import type {
  AddDishInput,
  AllergenAlert,
  Appliance,
  Cook,
  CookRating,
  Dish,
  Dishlist,
  Id,
  Ingredient,
  IngredientCategory,
  KitchenProfile,
  PatternInsight,
  Person,
  Proposal,
  ShoppingItem,
  Step,
  TonightOptions,
  TonightPick,
  Version,
} from './types';
import { detectAllergensForDish } from './allergens';
import { scaleQuantity } from './units';

export interface UpdateDishVersionPatch {
  minutes?: number;
  servings?: number;
  ingredients?: Ingredient[];
  steps?: Step[];
  reason?: string;
}

interface CookSession {
  dishId: string;
  versionId: string;
  step: number;
  scale: number;
  checked: Record<string, boolean>;
  methods: Record<string, import('./types').Appliance | null>;
  timers: import('../screens/cook-look/types').CookTimer[];
  activeTimerId: string;
}

export interface ButterthumbState {
  sessions: CookSession[];
  dishes: Dish[];
  versions: Version[];
  cooks: Cook[];
  people: Person[];
  dishlists: Dishlist[];
  kitchenProfile: KitchenProfile;
  shoppingItems: ShoppingItem[];
  patternInsights: PatternInsight[];
}

export interface AddDishResult {
  dish: Dish;
  version: Version;
  allergens: AllergenAlert[];
}

export interface ButterthumbContextValue extends ButterthumbState {
  saveSession: (session: CookSession) => void;
  endSession: (dishId: string) => void;
  // Recipe & version actions
  acceptProposal: (dishId: Id, proposal: Proposal) => Version | undefined;
  logCook: (dishId: Id, feedback?: string, rating?: CookRating, photoUrl?: string) => Cook | undefined;
  restoreVersion: (dishId: Id, versionId: Id) => Version | undefined;
  addDish: (input: AddDishInput) => AddDishResult;
  deleteDish: (dishId: Id) => boolean;
  updateDishVersion: (dishId: Id, patch: UpdateDishVersionPatch) => Version | undefined;
  resetToStarterData: () => void;

  // Table / people actions
  togglePersonTonight: (personId: Id) => void;
  addPerson: (person: Omit<Person, 'id'>) => Person;
  updatePerson: (personId: Id, patch: Partial<Omit<Person, 'id'>>) => void;
  removePerson: (personId: Id) => void;

  // Kitchen profile actions
  updateKitchenProfile: (patch: Partial<KitchenProfile>) => void;
  toggleAppliance: (appliance: Appliance) => void;

  // Dishlist actions
  createDishlist: (name: string, description: string, icon?: string) => Dishlist;
  deleteDishlist: (dishlistId: Id) => void;
  toggleDishInDishlist: (dishId: Id, dishlistId: Id) => void;

  // Shopping list actions
  addIngredientsToList: (dishId: Id, scaleFactor?: number, ingredientIds?: string[]) => void;
  toggleShoppingItem: (itemId: Id) => void;
  undoLastToggle: () => void;
  addShoppingItem: (name: string, aisle?: string) => ShoppingItem;
  clearCheckedShopping: () => void;
  repeatShopForDish: (dishId: Id) => void;

  // Selectors
  getDishById: (id: Id | undefined) => Dish | undefined;
  getVersion: (versionId: Id | undefined) => Version | undefined;
  getVersionsForDish: (dishId: Id) => Version[];
  getCooksForDish: (dishId: Id) => Cook[];
  getTonightPicks: (options?: TonightOptions) => TonightPick[];
  getAllergensForDish: (dishId: Id) => AllergenAlert[];
  exportCookbookJson: () => string;
}

const ButterthumbContext = createContext<ButterthumbContextValue | null>(null);

function makeId(prefix: string): Id {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function mapCategoryToAisle(category?: IngredientCategory, name?: string): string {
  if (category === 'produce') return 'Veg & herbs';
  if (category === 'protein') return 'Fish & meat';
  if (category === 'dairy') return 'Dairy';
  if (category === 'pantry' || category === 'spice') return 'Cupboard';

  const lower = (name ?? '').toLowerCase();
  if (/prawn|chicken|salmon|cod|beef|pork|egg|fish/.test(lower)) return 'Fish & meat';
  if (/tomato|garlic|onion|lemon|lime|parsley|broccoli|herb|lettuce|potato/.test(lower)) {
    return 'Veg & herbs';
  }
  if (/butter|milk|cream|cheese|parmesan|yogurt/.test(lower)) return 'Dairy';
  return 'Cupboard';
}

function isProbablyHaveIngredient(name: string): boolean {
  const lower = name.toLowerCase();
  return /\b(salt|black pepper|pepper|olive oil|oil|water)\b/.test(lower);
}

const INITIAL_SEED_STATE: ButterthumbState = {
  sessions: [],
  dishes: SEED_DISHES,
  versions: SEED_VERSIONS,
  cooks: SEED_COOKS,
  people: SEED_PEOPLE,
  dishlists: SEED_DISHLISTS,
  kitchenProfile: SEED_KITCHEN_PROFILE,
  shoppingItems: SEED_SHOPPING_ITEMS,
  patternInsights: SEED_PATTERN_INSIGHTS,
};

export function ButterthumbProvider({ children }: { children: React.ReactNode }) {
  const initial = useMemo(() => loadPersistedState<ButterthumbState>(INITIAL_SEED_STATE), []);
  const [dishes, setDishes] = useState<Dish[]>(initial.dishes);
  const [versions, setVersions] = useState<Version[]>(initial.versions);
  const [cooks, setCooks] = useState<Cook[]>(initial.cooks);
  const [people, setPeople] = useState<Person[]>(initial.people);
  const [dishlists, setDishlists] = useState<Dishlist[]>(initial.dishlists);
  const [kitchenProfile, setKitchenProfile] = useState<KitchenProfile>(initial.kitchenProfile);
  const [shoppingItems, setShoppingItems] = useState<ShoppingItem[]>(initial.shoppingItems);
  const [patternInsights, setPatternInsights] = useState<PatternInsight[]>(initial.patternInsights);

  const [sessions, setSessions] = useState(initial.sessions);
  const saveSession = useCallback((session: CookSession) => {
    setSessions(prev => [session, ...prev.filter(s => s.dishId !== session.dishId)]);
  }, []);
  const endSession = useCallback((id: string) => {
    setSessions(prev => prev.filter(s => s.dishId !== id));
  }, []);

  const lastToggledRef = useRef<{ itemId: Id; previousChecked: boolean } | null>(null);

  useEffect(() => {
    savePersistedState<ButterthumbState>({
      sessions,
      dishes,
      versions,
      cooks,
      people,
      dishlists,
      kitchenProfile,
      shoppingItems,
      patternInsights,
    });
  }, [sessions, dishes, versions, cooks, people, dishlists, kitchenProfile, shoppingItems, patternInsights]);

  const acceptProposal = useCallback(
    (dishId: Id, proposal: Proposal): Version | undefined => {
      const dish = dishes.find((d) => d.id === dishId);
      if (!dish) return undefined;

      const baseVersion =
        versions.find((v) => v.id === proposal.baseVersionId) ??
        versions.find((v) => v.id === dish.currentVersionId);
      if (!baseVersion) return undefined;

      const maxNum = versions
        .filter((v) => v.dishId === dishId)
        .reduce((max, v) => Math.max(max, v.number), 0);
      const nextNum = maxNum + 1;

      const nextIngredients = baseVersion.ingredients.map((ing) => ({ ...ing }));
      const nextSteps = baseVersion.steps.map((step) => ({ ...step }));
      let nextMinutes = baseVersion.minutes;

      for (const change of proposal.changes) {
        if (change.target === 'ingredient' && change.field === 'quantity') {
          const target = nextIngredients.find((i) => i.id === change.targetId);
          if (target && typeof change.to === 'number') {
            target.quantity = change.to;
          }
        } else if (change.target === 'step' && change.field === 'timerSeconds') {
          const target = nextSteps.find((s) => s.id === change.targetId);
          if (target && typeof change.to === 'number') {
            const oldSec = target.timerSeconds ?? 0;
            target.timerSeconds = change.to;
            const deltaMins = Math.round((change.to - oldSec) / 60);
            nextMinutes = Math.max(5, nextMinutes + deltaMins);
          }
        } else if (change.target === 'step' && change.field === 'text') {
          const target = nextSteps.find((s) => s.id === change.targetId);
          if (target && typeof change.to === 'string') {
            target.text = change.to;
          }
        }
      }

      const nowIso = new Date().toISOString();
      const newVersion: Version = {
        id: makeId(`ver-${dishId}-${nextNum}`),
        dishId,
        number: nextNum,
        servings: baseVersion.servings,
        minutes: nextMinutes,
        ingredients: nextIngredients,
        steps: nextSteps,
        reason: proposal.reason,
        createdAt: nowIso,
        diffSummary: proposal.changes.map((c) => c.label),
      };

      const activeEaterIds = people.filter((p) => p.isActiveTonight).map((p) => p.id);
      const newCook: Cook = {
        id: makeId('cook'),
        dishId,
        versionId: newVersion.id,
        title: dish.name,
        cookedAt: nowIso,
        feedback: proposal.reason,
        eaterIds: activeEaterIds.length > 0 ? activeEaterIds : ['you'],
        rating: 'tweak',
        appliedVersionNumber: nextNum,
      };

      setVersions((prev) => [...prev, newVersion]);
      setDishes((prev) =>
        prev.map((d) =>
          d.id === dishId
            ? {
                ...d,
                currentVersionId: newVersion.id,
                timesMade: d.timesMade + 1,
                lastMadeAt: nowIso,
                minutes: nextMinutes,
              }
            : d
        )
      );
      setCooks((prev) => [newCook, ...prev]);

      // Update cross-dish oven / seasoning pattern insights gently
      if (proposal.patternNote) {
        setPatternInsights((prev) => {
          const hasOven = prev.some((p) => p.kind === 'oven');
          if (hasOven) {
            return prev.map((p) =>
              p.kind === 'oven'
                ? { ...p, text: proposal.patternNote ?? p.text, dishCount: p.dishCount + 1 }
                : p
            );
          }
          return [
            ...prev,
            {
              id: makeId('pat'),
              text: proposal.patternNote ?? '',
              kind: 'oven',
              dishCount: 2,
            },
          ];
        });
      }

      return newVersion;
    },
    [dishes, versions, people]
  );

  const logCook = useCallback(
    (dishId: Id, feedback?: string, rating?: CookRating, photoUrl?: string): Cook | undefined => {
      const dish = dishes.find((d) => d.id === dishId);
      if (!dish) return undefined;

      const nowIso = new Date().toISOString();
      const activeEaterIds = people.filter((p) => p.isActiveTonight).map((p) => p.id);
      const newCook: Cook = {
        id: makeId('cook'),
        dishId,
        versionId: dish.currentVersionId,
        title: dish.name,
        cookedAt: nowIso,
        photoUrl,
        feedback: feedback?.trim() || undefined,
        eaterIds: activeEaterIds.length > 0 ? activeEaterIds : ['you'],
        rating,
      };

      setCooks((prev) => [newCook, ...prev]);
      setDishes((prev) =>
        prev.map((d) =>
          d.id === dishId
            ? { ...d, timesMade: d.timesMade + 1, lastMadeAt: nowIso }
            : d
        )
      );

      return newCook;
    },
    [dishes, people]
  );

  const restoreVersion = useCallback(
    (dishId: Id, versionId: Id): Version | undefined => {
      const dish = dishes.find((d) => d.id === dishId);
      const source = versions.find((v) => v.id === versionId && v.dishId === dishId);
      if (!dish || !source) return undefined;

      const maxNum = versions
        .filter((v) => v.dishId === dishId)
        .reduce((max, v) => Math.max(max, v.number), 0);
      const nextNum = maxNum + 1;

      const restored: Version = {
        id: makeId(`ver-${dishId}-${nextNum}`),
        dishId,
        number: nextNum,
        servings: source.servings,
        minutes: source.minutes,
        ingredients: source.ingredients.map((i) => ({ ...i })),
        steps: source.steps.map((s) => ({ ...s })),
        reason: `Brought back from version ${source.number}.`,
        diffSummary: [`Restored from v${source.number}`],
        createdAt: new Date().toISOString(),
      };

      setVersions((prev) => [...prev, restored]);
      setDishes((prev) =>
        prev.map((d) =>
          d.id === dishId
            ? { ...d, currentVersionId: restored.id, minutes: restored.minutes }
            : d
        )
      );

      return restored;
    },
    [dishes, versions]
  );

  const addDish = useCallback(
    (input: AddDishInput): AddDishResult => {
      const dishId = makeId('dish');
      const versionId = makeId('ver');
      const nowIso = new Date().toISOString();

      const ingredients = input.ingredients.map((ing, idx) => ({
        ...ing,
        id: ing.id ?? `${dishId}-ing-${idx + 1}`,
      }));

      const steps = input.steps.map((step, idx) => ({
        ...step,
        id: step.id ?? `${dishId}-step-${idx + 1}`,
      }));

      const newVersion: Version = {
        id: versionId,
        dishId,
        number: 1,
        servings: input.servings ?? 2,
        minutes: input.minutes,
        ingredients,
        steps,
        reason: input.reason ?? 'First time you saved it.',
        createdAt: nowIso,
      };

      const newDish: Dish = {
        id: dishId,
        name: input.name.trim(),
        description: input.description,
        photoUrl: input.photoUrl,
        sourceUrl: input.sourceUrl,
        sourceType: input.sourceType ?? 'web',
        currentVersionId: versionId,
        timesMade: 0,
        tags: input.tags ?? [],
        dishlistIds: input.dishlistIds ?? [],
        minutes: input.minutes,
        effort: input.effort ?? (input.minutes <= 25 ? 'easy' : input.minutes <= 45 ? 'medium' : 'project'),
        requiredAppliances: input.requiredAppliances,
      };

      const allergens = detectAllergensForDish(newVersion, people);

      setDishes((prev) => [newDish, ...prev]);
      setVersions((prev) => [...prev, newVersion]);

      return { dish: newDish, version: newVersion, allergens };
    },
    [people]
  );

  const deleteDish = useCallback(
    (dishId: Id): boolean => {
      const exists = dishes.some((d) => d.id === dishId);
      if (!exists) return false;
      endSession(dishId);
      setDishes((prev) => prev.filter((d) => d.id !== dishId));
      setVersions((prev) => prev.filter((v) => v.dishId !== dishId));
      setCooks((prev) =>
        prev.map((c) => (c.dishId === dishId ? { ...c, dishId: undefined } : c))
      );
      setShoppingItems((prev) =>
        prev.map((s) => (s.fromDishId === dishId ? { ...s, fromDishId: undefined } : s))
      );
      return true;
    },
    [dishes, endSession]
  );

  const updateDishVersion = useCallback(
    (dishId: Id, patch: UpdateDishVersionPatch): Version | undefined => {
      const dish = dishes.find((d) => d.id === dishId);
      if (!dish) return undefined;
      const base = versions.find((v) => v.id === dish.currentVersionId);
      if (!base) return undefined;

      const maxNum = versions
        .filter((v) => v.dishId === dishId)
        .reduce((max, v) => Math.max(max, v.number), 0);
      const nextNum = maxNum + 1;
      const nowIso = new Date().toISOString();

      const nextVersion: Version = {
        id: makeId(`ver-${dishId}-${nextNum}`),
        dishId,
        number: nextNum,
        servings: patch.servings ?? base.servings,
        minutes: patch.minutes ?? base.minutes,
        ingredients: patch.ingredients
          ? patch.ingredients.map((i) => ({ ...i }))
          : base.ingredients.map((i) => ({ ...i })),
        steps: patch.steps
          ? patch.steps.map((s) => ({ ...s }))
          : base.steps.map((s) => ({ ...s })),
        reason: patch.reason ?? 'Updated manually.',
        diffSummary: [`Edited manually (v${nextNum})`],
        createdAt: nowIso,
      };

      setVersions((prev) => [...prev, nextVersion]);
      setDishes((prev) =>
        prev.map((d) =>
          d.id === dishId
            ? {
                ...d,
                currentVersionId: nextVersion.id,
                minutes: nextVersion.minutes,
              }
            : d
        )
      );
      return nextVersion;
    },
    [dishes, versions]
  );

  const resetToStarterData = useCallback(() => {
    clearPersistedState();
    setSessions([]);
    setDishes(SEED_DISHES);
    setVersions(SEED_VERSIONS);
    setCooks(SEED_COOKS);
    setPeople(SEED_PEOPLE);
    setDishlists(SEED_DISHLISTS);
    setKitchenProfile(SEED_KITCHEN_PROFILE);
    setShoppingItems(SEED_SHOPPING_ITEMS);
    setPatternInsights(SEED_PATTERN_INSIGHTS);
  }, []);

  const togglePersonTonight = useCallback((personId: Id) => {
    setPeople((prev) =>
      prev.map((p) => (p.id === personId ? { ...p, isActiveTonight: !p.isActiveTonight } : p))
    );
  }, []);

  const addPerson = useCallback((person: Omit<Person, 'id'>): Person => {
    const created: Person = { ...person, id: makeId('person') };
    setPeople((prev) => [...prev, created]);
    return created;
  }, []);

  const updatePerson = useCallback((personId: Id, patch: Partial<Omit<Person, 'id'>>) => {
    setPeople((prev) => prev.map((p) => (p.id === personId ? { ...p, ...patch } : p)));
  }, []);

  const removePerson = useCallback((personId: Id) => {
    setPeople((prev) => prev.filter((p) => p.id !== personId));
  }, []);

  const updateKitchenProfile = useCallback((patch: Partial<KitchenProfile>) => {
    setKitchenProfile((prev) => ({ ...prev, ...patch }));
  }, []);

  const toggleAppliance = useCallback((appliance: Appliance) => {
    setKitchenProfile((prev) => {
      const exists = prev.appliances.includes(appliance);
      return {
        ...prev,
        appliances: exists
          ? prev.appliances.filter((a) => a !== appliance)
          : [...prev.appliances, appliance],
      };
    });
  }, []);

  const createDishlist = useCallback((name: string, description: string, icon?: string): Dishlist => {
    const created: Dishlist = {
      id: makeId('list'),
      name: name.trim(),
      description: description.trim(),
      icon,
      createdAt: new Date().toISOString(),
    };
    setDishlists((prev) => [...prev, created]);
    return created;
  }, []);

  const deleteDishlist = useCallback((dishlistId: Id) => {
    setDishlists((prev) => prev.filter((l) => l.id !== dishlistId || l.isSystem));
    setDishes((prev) =>
      prev.map((d) => ({
        ...d,
        dishlistIds: d.dishlistIds.filter((id) => id !== dishlistId),
      }))
    );
  }, []);

  const toggleDishInDishlist = useCallback((dishId: Id, dishlistId: Id) => {
    setDishes((prev) =>
      prev.map((d) => {
        if (d.id !== dishId) return d;
        const exists = d.dishlistIds.includes(dishlistId);
        return {
          ...d,
          dishlistIds: exists
            ? d.dishlistIds.filter((id) => id !== dishlistId)
            : [...d.dishlistIds, dishlistId],
        };
      })
    );
  }, []);

  const addIngredientsToList = useCallback(
    (dishId: Id, scaleFactor = 1, ingredientIds?: string[]) => {
      const dish = dishes.find((d) => d.id === dishId);
      if (!dish) return;
      const version = versions.find((v) => v.id === dish.currentVersionId);
      if (!version) return;

      setShoppingItems((prev) => {
        const next = [...prev];
        for (const ing of version.ingredients) {
          if (ingredientIds && !ingredientIds.includes(ing.id)) continue;
          const scaledQty = scaleQuantity(ing.quantity, scaleFactor, ing.unit);
          const existingIdx = next.findIndex(
            (item) =>
              item.name.toLowerCase() === ing.name.toLowerCase() &&
              item.unit === ing.unit &&
              !item.checked
          );

          if (existingIdx >= 0) {
            const existing = next[existingIdx]!;
            if (existing.quantity !== null && scaledQty !== null) {
              next[existingIdx] = {
                ...existing,
                quantity: existing.quantity + scaledQty,
              };
            }
          } else {
            next.push({
              id: makeId('shop'),
              name: ing.name,
              quantity: scaledQty,
              unit: ing.unit,
              aisle: mapCategoryToAisle(ing.category, ing.name),
              checked: false,
              fromDishId: dish.id,
              fromDishName: dish.name,
              probablyHave: isProbablyHaveIngredient(ing.name),
            });
          }
        }
        return next;
      });
    },
    [dishes, versions]
  );

  const toggleShoppingItem = useCallback((itemId: Id) => {
    setShoppingItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        lastToggledRef.current = { itemId, previousChecked: item.checked };
        return { ...item, checked: !item.checked };
      })
    );
  }, []);

  const undoLastToggle = useCallback(() => {
    const last = lastToggledRef.current;
    if (!last) return;
    lastToggledRef.current = null;
    setShoppingItems((prev) =>
      prev.map((item) =>
        item.id === last.itemId ? { ...item, checked: last.previousChecked } : item
      )
    );
  }, []);

  const addShoppingItem = useCallback((name: string, aisle?: string): ShoppingItem => {
    const created: ShoppingItem = {
      id: makeId('shop'),
      name: name.trim(),
      quantity: 1,
      unit: 'piece',
      aisle: aisle ?? mapCategoryToAisle(undefined, name),
      checked: false,
      probablyHave: false,
    };
    setShoppingItems((prev) => [created, ...prev]);
    return created;
  }, []);

  const clearCheckedShopping = useCallback(() => {
    setShoppingItems((prev) => prev.filter((item) => !item.checked));
  }, []);

  const repeatShopForDish = useCallback(
    (dishId: Id) => {
      addIngredientsToList(dishId, 1);
    },
    [addIngredientsToList]
  );

  const getDishById = useCallback(
    (id: Id | undefined) => (id ? dishes.find((d) => d.id === id) : undefined),
    [dishes]
  );

  const getVersion = useCallback(
    (versionId: Id | undefined) => (versionId ? versions.find((v) => v.id === versionId) : undefined),
    [versions]
  );

  const getVersionsForDish = useCallback(
    (dishId: Id) =>
      versions
        .filter((v) => v.dishId === dishId)
        .sort((a, b) => b.number - a.number),
    [versions]
  );

  const getCooksForDish = useCallback(
    (dishId: Id) =>
      cooks
        .filter((c) => c.dishId === dishId)
        .sort((a, b) => b.cookedAt.localeCompare(a.cookedAt)),
    [cooks]
  );

  const getTonightPicks = useCallback(
    (options?: TonightOptions) =>
      getTonightPicksFromState({
        dishes,
        versions,
        people,
        kitchenProfile,
        shoppingItems,
        options,
      }),
    [dishes, versions, people, kitchenProfile, shoppingItems]
  );

  const getAllergensForDish = useCallback(
    (dishId: Id) => {
      const dish = dishes.find((d) => d.id === dishId);
      if (!dish) return [];
      const version = versions.find((v) => v.id === dish.currentVersionId);
      if (!version) return [];
      const activePeople = people.filter((p) => p.isActiveTonight);
      return detectAllergensForDish(version, activePeople);
    },
    [dishes, versions, people]
  );

  const exportCookbookJson = useCallback(() => {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        app: 'Butterthumb',
        version: 1,
        dishes,
        versions,
        cooks,
        people,
        dishlists,
        kitchenProfile,
        shoppingItems,
        patternInsights,
      },
      null,
      2
    );
  }, [dishes, versions, cooks, people, dishlists, kitchenProfile, shoppingItems, patternInsights]);

  const value = useMemo<ButterthumbContextValue>(
    () => ({
      dishes,
      versions,
      cooks,
      people,
      dishlists,
      kitchenProfile,
      shoppingItems,
      patternInsights,
      sessions,
      saveSession,
      endSession,
      acceptProposal,
      logCook,
      restoreVersion,
      addDish,
      deleteDish,
      updateDishVersion,
      resetToStarterData,
      togglePersonTonight,
      addPerson,
      updatePerson,
      removePerson,
      updateKitchenProfile,
      toggleAppliance,
      createDishlist,
      deleteDishlist,
      toggleDishInDishlist,
      addIngredientsToList,
      toggleShoppingItem,
      undoLastToggle,
      addShoppingItem,
      clearCheckedShopping,
      repeatShopForDish,
      getDishById,
      getVersion,
      getVersionsForDish,
      getCooksForDish,
      getTonightPicks,
      getAllergensForDish,
      exportCookbookJson,
    }),
    [
      dishes,
      versions,
      cooks,
      people,
      dishlists,
      kitchenProfile,
      shoppingItems,
      patternInsights,
      sessions,
      saveSession,
      endSession,
      acceptProposal,
      logCook,
      restoreVersion,
      addDish,
      deleteDish,
      updateDishVersion,
      resetToStarterData,
      togglePersonTonight,
      addPerson,
      updatePerson,
      removePerson,
      updateKitchenProfile,
      toggleAppliance,
      createDishlist,
      deleteDishlist,
      toggleDishInDishlist,
      addIngredientsToList,
      toggleShoppingItem,
      undoLastToggle,
      addShoppingItem,
      clearCheckedShopping,
      repeatShopForDish,
      getDishById,
      getVersion,
      getVersionsForDish,
      getCooksForDish,
      getTonightPicks,
      getAllergensForDish,
      exportCookbookJson,
    ]
  );

  return <ButterthumbContext.Provider value={value}>{children}</ButterthumbContext.Provider>;
}

export function useButterthumb(): ButterthumbContextValue {
  const ctx = useContext(ButterthumbContext);
  if (!ctx) {
    throw new Error('useButterthumb must be used inside a <ButterthumbProvider>.');
  }
  return ctx;
}
