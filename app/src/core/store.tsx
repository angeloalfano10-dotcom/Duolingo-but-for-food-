
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import type { ImportDishInput, LookAnswer, LookInput, ListItem } from '../../../packages/shared/src/types';
import { DataError, type DataService, type SaveRecipeVersionInput } from '../data';
import { useSession } from './session';
import { detectAllergensForDish } from './allergens';
import { recentCalendarMonths, toDish, toListItem, toPerson, toProposal, toSharedPerson } from './connected-mapping';
import type { AddDishInput, AllergenAlert, Appliance, Cook, CookRating, Dish, Dishlist, Id, KitchenProfile, PatternInsight, Person, Proposal, ShoppingItem, TonightMode, TonightPick, Version } from './types';
import { formatAmount, scaleQuantity } from './units';

export interface UpdateDishVersionPatch {
  minutes?: number; servings?: number; ingredients?: Version['ingredients']; steps?: Version['steps']; reason?: string;
}
export interface CookSession {
  dishId: string;
  versionId: string;
  step: number;
  scale: number;
  checked: Record<string, boolean>;
  methods: Record<string, Appliance | null>;
  timers: import('../screens/cook-look/types').CookTimer[];
  activeTimerId: string;
}
export interface ButterthumbState {
  sessions: CookSession[];
  dishes: Dish[]; versions: Version[]; cooks: Cook[]; people: Person[]; dishlists: Dishlist[];
  kitchenProfile: KitchenProfile; shoppingItems: ShoppingItem[]; patternInsights: PatternInsight[];
}
export interface AddDishResult { dish: Dish; version: Version; allergens: AllergenAlert[] }
export type LoadStatus = 'loading' | 'ready' | 'error';
export interface PendingTickConflict { id: string; itemId: string; ticked: boolean; reason: 'conflict' | 'rejected' }
export interface RecipeEditInput {
  name: string;
  servings: number;
  minutes: number;
  ingredients: Version['ingredients'];
  steps: Version['steps'];
  baseVersionId?: Id;
  reason?: string;
}
export interface ButterthumbContextValue extends ButterthumbState {
  sessions: CookSession[];
  saveSession: (session: CookSession) => void;
  endSession: (dishId: string) => void;
  connected: boolean; pendingCount: number; pendingItemIds: Set<string>;
  pendingConflicts: PendingTickConflict[];
  resolveTickConflict: (id: string, resolution: 'use-server' | 'retry') => Promise<void>;
  status: Record<'catalog'|'people'|'list'|'cooks', LoadStatus>;
  refresh: () => Promise<void>;
  loadDish: (id: Id) => Promise<void>;
  pickTonight: (mode: TonightMode, exclude?: Id[]) => Promise<TonightPick | null>;
  importDish: (input: ImportDishInput, listIds?: string[]) => Promise<AddDishResult>;
  requestProposal: (cookId: string, feedback: string, mutationId: string) => Promise<Proposal>;
  requestLook: (input: LookInput) => Promise<LookAnswer>;
  acceptProposal: (dishId: Id, proposal: Proposal) => Promise<Version>;
  logCook: (dishId: Id, feedback?: string, rating?: CookRating, photoUrl?: string, versionId?: Id) => Promise<Cook>;
  restoreVersion: (dishId: Id, versionId: Id) => Promise<Version>;
  togglePersonTonight: (personId: Id) => void;
  addPerson: (person: Omit<Person, 'id'>) => Promise<Person>;
  updatePerson: (personId: Id, patch: Partial<Omit<Person, 'id'>>) => Promise<void>;
  removePerson: (personId: Id) => Promise<void>;
  updateKitchenProfile: (patch: Partial<KitchenProfile>) => void;
  toggleAppliance: (appliance: Appliance) => void;
  createDishlist: (name: string, description: string, icon?: string) => Promise<Dishlist>;
  deleteDishlist: (dishlistId: Id) => Promise<void>;
  toggleDishInDishlist: (dishId: Id, dishlistId: Id) => Promise<void>;
  addIngredientsToList: (dishId: Id, scaleFactor?: number, ingredientIds?: Id[]) => Promise<void>;
  toggleShoppingItem: (itemId: Id) => Promise<void>;
  undoLastToggle: () => Promise<void>;
  clearCheckedShopping: () => Promise<void>;
  addShoppingItem: (name: string, amount?: string, mutationId?: string) => Promise<Id>;
  repeatShopForDish: (dishId: Id) => Promise<void>;
  saveRecipeEdit: (dishId: Id, input: RecipeEditInput) => Promise<Version>;
  deleteRecipe: (dishId: Id) => Promise<void>;
  provisionStarters: () => Promise<number>;
  searchCookbook: (query: string) => Promise<Dish[]>;
  loadOlderCooks: () => Promise<number>;
  cooksHasMore: boolean;
  cooksLoadingOlder: boolean;
  getDishById: (id: Id | undefined) => Dish | undefined;
  getVersion: (versionId: Id | undefined) => Version | undefined;
  getVersionsForDish: (dishId: Id) => Version[];
  getCooksForDish: (dishId: Id) => Cook[];
  getAllergensForDish: (dishId: Id) => AllergenAlert[];
}
const Context = createContext<ButterthumbContextValue | null>(null);
const DEFAULT_KITCHEN: KitchenProfile = { appliances: [], ovenOffsetMinutes: 0, ovenTempNote: '', defaultUnitSystem: 'metric', skillStyle: 'helpful' };
type LocalPreferences = { kitchenProfile: KitchenProfile; dishlists: Dishlist[]; listsByDish: Record<string, string[]>; inactive: string[]; sessions: CookSession[] };
const defaultPreferences = (): LocalPreferences => ({ kitchenProfile: DEFAULT_KITCHEN, dishlists: [], listsByDish: {}, inactive: [], sessions: [] });
const initialStatus = { catalog: 'loading', people: 'loading', list: 'loading', cooks: 'loading' } as const;
function unavailable(message: string): never { throw new DataError('unavailable', message); }
const RECIPE_UNITS = new Set<string>(['g', 'ml', 'tsp', 'tbsp', 'piece', 'clove', 'pinch', 'to_taste']);

export function ButterthumbProvider({ children }: { children: React.ReactNode }) {
  const session = useSession();
  return <HouseholdProvider key={`${session.data.user.actorId}:${session.data.household.id}`} data={session.data} connected={session.connected}>{children}</HouseholdProvider>;
}

function HouseholdProvider({ data, connected, children }: { data: DataService; connected: boolean; children: React.ReactNode }) {
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [versions, setVersions] = useState<Version[]>([]);
  const [cooks, setCooks] = useState<Cook[]>([]);
  const [remotePeople, setRemotePeople] = useState<Omit<Person, 'isActiveTonight'>[]>([]);
  const [list, setList] = useState<ListItem[]>([]);
  const [status, setStatus] = useState<ButterthumbContextValue['status']>(initialStatus);
  const [prefs, setPrefs] = useState<LocalPreferences>(defaultPreferences);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [pendingItemIds, setPendingItemIds] = useState(new Set<string>());
  const [pendingConflicts, setPendingConflicts] = useState<PendingTickConflict[]>([]);
  const [cooksHasMore, setCooksHasMore] = useState(true);
  const [cooksLoadingOlder, setCooksLoadingOlder] = useState(false);
  const loadingOlderRef = useRef(false);
  const dishlistsSynced = useRef(false);
  const alive = useRef(true);
  const readEpoch = useRef({ catalog: 0, people: 0, list: 0, cooks: 0 });
  const previousTick = useRef<{ id: string; old: boolean } | null>(null);
  const detailRequests = useRef(new Map<string, Promise<void>>());
  const detailEpoch = useRef(0);
  const prefKey = `butterthumb:ui:${data.user.actorId}:${data.household.id}`;

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  useEffect(() => {
    let cancelled = false;
    void AsyncStorage.getItem(prefKey).then(raw => {
      if (cancelled || !raw) return;
      try {
        const parsed = JSON.parse(raw) as Partial<LocalPreferences>;
        const cached: LocalPreferences = {
          ...defaultPreferences(),
          ...parsed,
          sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        };
        setPrefs(old => dishlistsSynced.current
          ? { ...cached, dishlists: old.dishlists, listsByDish: old.listsByDish }
          : cached);
      } catch { /* malformed local preferences are not backend data */ }
    }).catch(() => undefined).finally(() => { if (!cancelled) setPrefsLoaded(true); });
    return () => { cancelled = true; };
  }, [prefKey]);
  useEffect(() => {
    if (prefsLoaded) void AsyncStorage.setItem(prefKey, JSON.stringify(prefs)).catch(() => undefined);
  }, [prefKey, prefs, prefsLoaded]);

  const runRead = useCallback(async <T,>(key: keyof typeof initialStatus, read: () => Promise<T>, write: (value: T) => void) => {
    const epoch = ++readEpoch.current[key];
    try {
      const value = await read();
      if (alive.current && readEpoch.current[key] === epoch) {
        write(value);
        setStatus(old => ({ ...old, [key]: 'ready' }));
      }
    } catch {
      if (alive.current && readEpoch.current[key] === epoch) setStatus(old => ({ ...old, [key]: 'error' }));
    }
  }, []);
  const refreshPending = useCallback(async () => {
    try {
      const pending = await data.pending();
      if (!alive.current) return;
      setPendingCount(pending.length);
      const itemIds = new Set<string>();
      const conflicts: PendingTickConflict[] = [];
      for (const value of pending) {
        const item = value as { kind?: string; id?: string; item?: string; ticked?: boolean; blocked?: string; mutationId?: string };
        if (item.kind === 'add') {
          for (const id of [item.id, item.mutationId]) if (typeof id === 'string') itemIds.add(id);
        }
        if (item.kind === 'tick' && item.blocked && typeof item.id === 'string' && typeof item.item === 'string') {
          itemIds.add(item.item);
          conflicts.push({
            id: item.id,
            itemId: item.item,
            ticked: item.ticked === true,
            reason: item.blocked === 'rejected' ? 'rejected' : 'conflict',
          });
        }
      }
      setPendingItemIds(itemIds);
      setPendingConflicts(conflicts);
    } catch { /* pending state remains visible until next successful read */ }
  }, [data]);
  const refreshList = useCallback(async () => {
    await runRead('list', () => data.api.list(), setList);
    await refreshPending();
  }, [data, refreshPending, runRead]);
  const refreshCatalog = useCallback(async () => {
    await runRead('catalog', () => data.dishes(), rows => setDishes(rows.map(row => toDish(row.dish, row.minutes))));
  }, [data, runRead]);
  const refreshPeople = useCallback(async () => runRead('people', () => data.api.people(), setRemotePeople), [data, runRead]);
  const refreshCooks = useCallback(async () => runRead('cooks', async () => (await Promise.all(recentCalendarMonths().map(month => data.api.cooks(month)))).flat(), setCooks), [data, runRead]);
  const refreshDishlists = useCallback(async () => {
    if (!connected) return;
    try {
      const remote = await data.listDishlists();
      if (!alive.current) return;
      dishlistsSynced.current = true;
      const lists: Dishlist[] = remote.map(entry => ({
        id: entry.id, name: entry.name, description: 'Shared with your household',
        createdAt: entry.createdAt ?? new Date().toISOString(),
      }));
      const listsByDish: Record<string, string[]> = {};
      for (const entry of remote) {
        for (const dishId of entry.dishIds) {
          const ids = listsByDish[dishId] ?? [];
          ids.push(entry.id);
          listsByDish[dishId] = ids;
        }
      }
      setPrefs(old => ({ ...old, dishlists: lists, listsByDish }));
    } catch {
      // Keep the last synced Dishlists cached while offline or unavailable.
    }
  }, [connected, data]);
  const refresh = useCallback(async () => { await Promise.all([refreshList(), refreshCatalog(), refreshPeople(), refreshCooks(), refreshDishlists()]); }, [refreshCatalog, refreshDishlists, refreshList, refreshPeople, refreshCooks]);
  useEffect(() => {
    void refresh();
    const unsubscribe = data.subscribeList(() => { void refreshList(); });
    const foreground = AppState.addEventListener('change', next => {
      if (next === 'active') void refresh();
    });
    return () => { unsubscribe(); foreground.remove(); };
  }, [data, refresh, refreshList]);
  useEffect(() => {
    if (connected) void data.flush().then(refresh).catch(() => undefined);
  }, [connected, data, refresh]);

  const loadDish = useCallback(async (id: string) => {
    const existing = detailRequests.current.get(id);
    if (existing) return existing;
    const epoch = detailEpoch.current;
    const pending = (async () => {
      const detail = await data.api.getDish(id);
      let history: Version[] = [];
      try { history = await data.versions(id); } catch { /* current version remains usable */ }
      if (!alive.current || epoch !== detailEpoch.current) return;
      setDishes(old => old.some(d => d.id === id) ? old.map(d => d.id === id ? toDish(detail.dish, detail.version.minutes) : d) : [...old, toDish(detail.dish, detail.version.minutes)]);
      const byId = new Map([detail.version, ...(detail.previous ? [detail.previous] : []), ...history].map(v => [v.id, v]));
      setVersions(old => [...old.filter(v => v.dishId !== id), ...byId.values()]);
    })().finally(() => { if (detailRequests.current.get(id) === pending) detailRequests.current.delete(id); });
    detailRequests.current.set(id, pending);
    return pending;
  }, [data]);

  const people = useMemo(() => remotePeople.map(person => toPerson(person, !prefs.inactive.includes(person.id))), [remotePeople, prefs.inactive]);
  const allDishesWithLists = useMemo(() => dishes.map(d => ({ ...d, dishlistIds: prefs.listsByDish[d.id] ?? [] })), [dishes, prefs.listsByDish]);
  const viewedDishes = useMemo(() => allDishesWithLists.filter(d => !d.deletedAt), [allDishesWithLists]);
  const shoppingItems = useMemo(() => list.map(item => toListItem(item, allDishesWithLists)), [list, allDishesWithLists]);
  const getDishById = useCallback((id?: Id) => allDishesWithLists.find(d => d.id === id), [allDishesWithLists]);
  const getVersion = useCallback((id?: Id) => versions.find(v => v.id === id), [versions]);
  const getVersionsForDish = useCallback((id: Id) => versions.filter(v => v.dishId === id).sort((a,b) => b.number-a.number), [versions]);
  const getCooksForDish = useCallback((id: Id) => cooks.filter(c => c.dishId === id).sort((a,b) => b.cookedAt.localeCompare(a.cookedAt)), [cooks]);
  const getAllergensForDish = useCallback((id: Id) => {
    const version = getVersion(getDishById(id)?.currentVersionId);
    return version ? detectAllergensForDish(version, people.filter(p => p.isActiveTonight)) : [];
  }, [getDishById, getVersion, people]);

  const pickTonight = useCallback(async (mode: TonightMode, exclude: Id[] = []): Promise<TonightPick | null> => {
    if (status.people !== 'ready' || !prefsLoaded) unavailable('Your table is still loading.');
    if (!people.some(p => p.isActiveTonight)) return null;
    try {
      const pick = await data.api.tonight({ mode, exclude, eaterIds: people.filter(p => p.isActiveTonight).map(p => p.id) });
      const detail = await data.api.getDish(pick.dishId);
      const allergens = detectAllergensForDish(detail.version, people.filter(p => p.isActiveTonight));
      if (allergens.length) return null; // Never display a conflicting pick even if local and server state differ.
      const dish = toDish(detail.dish, pick.minutes, prefs.listsByDish[pick.dishId]);
      if (alive.current) {
        setDishes(old => old.some(d => d.id === dish.id) ? old.map(d => d.id === dish.id ? dish : d) : [...old, dish]);
        setVersions(old => [...old.filter(v => v.id !== detail.version.id), detail.version]);
      }
      return { dish, version: detail.version, reason: pick.reason, missing: pick.missing, minutes: pick.minutes, allergens, matchScore: 0 };
    } catch (error) {
      if (error instanceof DataError && error.code === 'no_pick') return null;
      throw error;
    }
  }, [data, people, prefs.listsByDish, prefsLoaded, status.people]);
  const importDish = useCallback(async (input: ImportDishInput, listIds: string[] = []): Promise<AddDishResult> => {
    const id = await data.api.importDish(input);
    const detail = await data.api.getDish(id);
    let assigned = listIds;
    if (listIds.length > 0) {
      if (connected) {
        const outcomes = await Promise.allSettled(listIds.map(listId => data.setDishlistDish(listId, id, true)));
        assigned = listIds.filter((_, index) => outcomes[index]?.status === 'fulfilled');
      } else {
        assigned = [];
      }
    }
    const dish = toDish(detail.dish, detail.version.minutes, assigned);
    detailEpoch.current++;
    if (alive.current) {
      setPrefs(old => ({ ...old, listsByDish: { ...old.listsByDish, [id]: assigned } }));
      setDishes(old => [dish, ...old.filter(d => d.id !== id)]);
      setVersions(old => [...old.filter(v => v.id !== detail.version.id), detail.version]);
    }
    await Promise.all([refreshCatalog(), refreshDishlists()]);
    return { dish, version: detail.version, allergens: detectAllergensForDish(detail.version, people) };
  }, [connected, data, people, refreshCatalog, refreshDishlists]);
  const acceptProposal = useCallback(async (dishId: Id, proposal: Proposal) => {
    const version = await data.api.acceptProposal(proposal.id);
    detailEpoch.current++;
    detailRequests.current.delete(dishId);
    await Promise.all([loadDish(dishId), refreshCooks()]);
    return version;
  }, [data, loadDish, refreshCooks]);
  const restoreVersion = useCallback(async (dishId: Id, versionId: Id) => {
    const version = await data.restoreVersion(dishId, versionId);
    detailEpoch.current++;
    detailRequests.current.delete(dishId);
    await loadDish(dishId);
    return version;
  }, [data, loadDish]);
  const logCook = useCallback(async (dishId: Id, feedback?: string, _rating?: CookRating, photoUrl?: string, versionId?: Id): Promise<Cook> => {
    const dish = getDishById(dishId);
    if (!dish) unavailable('Open the recipe before logging a cook.');
    const cook = { dishId, versionId: versionId ?? dish.currentVersionId, title: dish.name, cookedAt: new Date().toISOString(), feedback, photoUrl,
      eaterIds: people.filter(person => person.isActiveTonight).map(person => person.id) };
    const id = await data.api.saveCook(cook);
    await Promise.all([refreshCooks(), refreshCatalog(), refreshPending()]);
    return { ...cook, id };
  }, [data, getDishById, people, refreshCatalog, refreshCooks, refreshPending]);

  const addPerson = useCallback(async (person: Omit<Person, 'id'>) => {
    const saved = await data.api.savePerson(toSharedPerson(person));
    await refreshPeople();
    return toPerson(saved, true);
  }, [data, refreshPeople]);
  const updatePerson = useCallback(async (id: Id, patch: Partial<Omit<Person, 'id'>>) => {
    const current = people.find(p => p.id === id);
    if (!current) unavailable('This person is no longer available.');
    await data.api.savePerson({ ...toSharedPerson({ ...current, ...patch }), id });
    await refreshPeople();
  }, [data, people, refreshPeople]);
  const removePerson = useCallback(async (id: Id) => {
    await data.removePerson(id); await refreshPeople();
  }, [data, refreshPeople]);
  const togglePersonTonight = useCallback((id: Id) => setPrefs(old => ({ ...old, inactive: old.inactive.includes(id) ? old.inactive.filter(x => x !== id) : [...old.inactive, id] })), []);
  const saveSession = useCallback((cookSession: CookSession) => {
    setPrefs(old => ({
      ...old,
      sessions: [cookSession, ...old.sessions.filter(entry => entry.dishId !== cookSession.dishId)],
    }));
  }, []);
  const endSession = useCallback((dishId: string) => {
    setPrefs(old => ({ ...old, sessions: old.sessions.filter(entry => entry.dishId !== dishId) }));
  }, []);
  const updateKitchenProfile = useCallback((patch: Partial<KitchenProfile>) => setPrefs(old => ({ ...old, kitchenProfile: { ...old.kitchenProfile, ...patch } })), []);
  const toggleAppliance = useCallback((appliance: Appliance) => setPrefs(old => ({ ...old, kitchenProfile: { ...old.kitchenProfile, appliances: old.kitchenProfile.appliances.includes(appliance) ? old.kitchenProfile.appliances.filter(a => a !== appliance) : [...old.kitchenProfile.appliances, appliance] } })), []);
  const createDishlist = useCallback(async (name: string, description: string, icon?: string): Promise<Dishlist> => {
    const clean = name.trim();
    if (!clean) unavailable('Give the Dishlist a name.');
    if (!connected) unavailable('Connect to the internet to create a shared Dishlist.');
    const remote = await data.createDishlist(clean);
    const dishlist: Dishlist = {
      id: remote.id, name: remote.name, description: description || 'Shared with your household',
      icon, createdAt: remote.createdAt ?? new Date().toISOString(),
    };
    if (alive.current) {
      dishlistsSynced.current = true;
      setPrefs(old => ({ ...old, dishlists: [...old.dishlists.filter(entry => entry.id !== dishlist.id), dishlist] }));
    }
    return dishlist;
  }, [connected, data]);
  const deleteDishlist = useCallback(async (id: Id) => {
    if (!connected) unavailable('Connect to the internet to remove a shared Dishlist.');
    await data.deleteDishlist(id);
    if (alive.current) {
      setPrefs(old => ({ ...old,
        dishlists: old.dishlists.filter(g => g.id !== id),
        listsByDish: Object.fromEntries(Object.entries(old.listsByDish).map(([dish, ids]) => [dish, ids.filter(x => x !== id)])),
      }));
    }
  }, [connected, data]);
  const toggleDishInDishlist = useCallback(async (dishId: Id, listId: Id) => {
    if (!connected) unavailable('Connect to the internet to update a shared Dishlist.');
    const included = !(prefs.listsByDish[dishId] ?? []).includes(listId);
    await data.setDishlistDish(listId, dishId, included);
    if (alive.current) {
      setPrefs(old => {
        const ids = old.listsByDish[dishId] ?? [];
        const updated = included ? (ids.includes(listId) ? ids : [...ids, listId]) : ids.filter(x => x !== listId);
        return { ...old, listsByDish: { ...old.listsByDish, [dishId]: updated } };
      });
    }
  }, [connected, data, prefs.listsByDish]);
  const addIngredientsToList = useCallback(async (dishId: Id, scale = 1, ingredientIds?: Id[]) => {
    if (!connected) unavailable('Connect to the internet to add recipe ingredients to the shared list.');
    if (ingredientIds) {
      const version = getVersion(getDishById(dishId)?.currentVersionId);
      if (!version) unavailable('Open the recipe before adding ingredients.');
      const allIds = version.ingredients.map(item => item.id);
      const selected = ingredientIds.filter(id => allIds.includes(id));
      if (selected.length === 0) return;
      if (selected.length < allIds.length) {
        for (const id of selected) {
          const ingredient = version.ingredients.find(item => item.id === id);
          if (!ingredient) continue;
          const quantity = scaleQuantity(ingredient.quantity, scale, ingredient.unit);
          await data.addListItem({
            name: ingredient.name,
            amount: quantity === null ? undefined : formatAmount(quantity, ingredient.unit),
            mutationId: Crypto.randomUUID(),
          });
        }
        await refreshList();
        return;
      }
    }
    await data.addDishToList(dishId, scale);
    await refreshList();
  }, [connected, data, getDishById, getVersion, refreshList]);
  const addShoppingItem = useCallback(async (name: string, amount?: string, mutationId?: string) => {
    const id = await data.addListItem({ name, amount, mutationId: mutationId ?? Crypto.randomUUID() });
    await refreshList(); return id;
  }, [data, refreshList]);
  const toggleShoppingItem = useCallback(async (id: Id) => {
    const row = list.find(item => item.id === id);
    if (!row || pendingItemIds.has(id)) unavailable('Wait for this item to sync before ticking it.');
    await data.api.tickItem(id, !row.ticked);
    previousTick.current = { id, old: row.ticked };
    await refreshList();
  }, [data, list, pendingItemIds, refreshList]);
  const undoLastToggle = useCallback(async () => {
    const previous = previousTick.current;
    if (!previous) return;
    await data.api.tickItem(previous.id, previous.old);
    previousTick.current = null;
    await refreshList();
  }, [data, refreshList]);
  const clearCheckedShopping = useCallback(async () => {
    if (!connected) unavailable('Connect to the internet to clear ticked items.');
    if (pendingCount > 0) unavailable('Wait for pending list changes to sync before clearing ticked items.');
    await data.clearCheckedShopping();
    previousTick.current = null;
    await refreshList();
  }, [connected, data, pendingCount, refreshList]);
  const saveRecipeEdit = useCallback(async (dishId: Id, input: RecipeEditInput): Promise<Version> => {
    const dish = allDishesWithLists.find(d => d.id === dishId);
    if (!dish) unavailable('Open a saved recipe before editing it.');
    if (dish.deletedAt) unavailable('This recipe has been deleted.');
    if (!connected) unavailable('Connect to the internet to edit a shared recipe.');
    const cleanIngredients: SaveRecipeVersionInput['ingredients'] = input.ingredients.map(item => {
      if (!RECIPE_UNITS.has(item.unit)) unavailable('This recipe uses a unit that editing does not support yet.');
      return {
        id: item.id, name: item.name.trim(), quantity: item.quantity,
        unit: item.unit as SaveRecipeVersionInput['ingredients'][number]['unit'], estimated: item.estimated,
      };
    });
    const cleanSteps: SaveRecipeVersionInput['steps'] = input.steps.map(step => {
      const clean: SaveRecipeVersionInput['steps'][number] = { id: step.id, text: step.text.trim() };
      if (step.why !== undefined && step.why.trim() !== '') clean.why = step.why.trim();
      if (step.timerSeconds !== undefined) clean.timerSeconds = step.timerSeconds;
      if (step.lookFor !== undefined && step.lookFor.trim() !== '') clean.lookFor = step.lookFor.trim();
      if (step.safetyNote !== undefined && step.safetyNote.trim() !== '') clean.safetyNote = step.safetyNote.trim();
      return clean;
    });
    const version = await data.saveRecipeVersion({
      dishId,
      baseVersionId: input.baseVersionId ?? dish.currentVersionId,
      name: input.name.trim(),
      servings: input.servings,
      minutes: input.minutes,
      ingredients: cleanIngredients,
      steps: cleanSteps,
      ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
    });
    detailEpoch.current++;
    detailRequests.current.delete(dishId);
    await Promise.all([loadDish(dishId), refreshCatalog()]);
    return version;
  }, [allDishesWithLists, connected, data, loadDish, refreshCatalog]);
  const deleteRecipe = useCallback(async (dishId: Id) => {
    if (!connected) unavailable('Connect to the internet to delete a shared recipe.');
    const deletedAt = new Date().toISOString();
    await data.deleteRecipe(dishId);
    detailEpoch.current++;
    detailRequests.current.delete(dishId);
    if (alive.current) {
      setDishes(old => old.map(d => d.id === dishId ? { ...d, deletedAt } : d));
      setPrefs(old => ({
        ...old,
        listsByDish: Object.fromEntries(Object.entries(old.listsByDish).map(([id, ids]) => [id, id === dishId ? [] : ids])),
      }));
    }
  }, [connected, data]);
  const provisionStarters = useCallback(async (): Promise<number> => {
    if (!connected) unavailable('Connect to the internet to add starter recipes.');
    const count = await data.provisionStarterRecipes();
    if (count > 0) await refreshCatalog();
    return count;
  }, [connected, data, refreshCatalog]);
  const searchCookbook = useCallback(async (query: string): Promise<Dish[]> => {
    try {
      const rows = await data.dishes(query);
      const results = rows.map(row => toDish(row.dish, row.minutes, prefs.listsByDish[row.dish.id] ?? []));
      if (alive.current && results.length > 0) {
        setDishes(old => {
          const byId = new Map(old.map(d => [d.id, d]));
          for (const result of results) {
            const existing = byId.get(result.id);
            byId.set(result.id, existing ? { ...existing, ...result } : result);
          }
          return [...byId.values()];
        });
      }
      return results;
    } catch {
      return [];
    }
  }, [data, prefs.listsByDish]);
  const loadOlderCooks = useCallback(async (): Promise<number> => {
    if (loadingOlderRef.current) return 0;
    if (!connected) unavailable('Connect to the internet to load earlier dinners.');
    loadingOlderRef.current = true;
    if (alive.current) setCooksLoadingOlder(true);
    try {
      const ordered = [...cooks].sort((a, b) => {
        const diff = Date.parse(b.cookedAt) - Date.parse(a.cookedAt);
        return diff !== 0 ? diff : b.id.localeCompare(a.id);
      });
      const oldest = ordered[ordered.length - 1];
      const pageSize = 30;
      const rows = await data.cookHistoryPage(oldest
        ? { beforeAt: oldest.cookedAt, beforeId: oldest.id, pageSize }
        : { pageSize });
      if (!alive.current) return 0;
      if (rows.length > 0) {
        setCooks(old => {
          const merged = new Map(old.map(cook => [cook.id, cook]));
          for (const cook of rows) merged.set(cook.id, cook);
          return [...merged.values()].sort((a, b) => {
            const diff = Date.parse(b.cookedAt) - Date.parse(a.cookedAt);
            return diff !== 0 ? diff : b.id.localeCompare(a.id);
          });
        });
      }
      setCooksHasMore(rows.length === pageSize);
      return rows.length;
    } finally {
      loadingOlderRef.current = false;
      if (alive.current) setCooksLoadingOlder(false);
    }
  }, [connected, cooks, data]);
  const resolveTickConflict = useCallback(async (id: string, resolution: 'use-server' | 'retry') => {
    await data.resolveTick(id, resolution);
    await refreshList();
  }, [data, refreshList]);

  const value: ButterthumbContextValue = {
    dishes: viewedDishes, versions, cooks, people, dishlists: prefs.dishlists, kitchenProfile: prefs.kitchenProfile,
    sessions: prefs.sessions, saveSession, endSession,
    shoppingItems, patternInsights: [], connected, status, pendingCount, pendingItemIds, pendingConflicts, resolveTickConflict, refresh, loadDish, pickTonight, importDish,
    requestProposal: async (cookId, feedback, mutationId) => toProposal(await data.api.propose({ cookId, feedback, mutationId })),
    requestLook: input => data.api.look(input), acceptProposal, restoreVersion, logCook,
    addPerson, updatePerson, removePerson, togglePersonTonight, updateKitchenProfile, toggleAppliance,
    createDishlist, deleteDishlist, toggleDishInDishlist, addIngredientsToList, repeatShopForDish: addIngredientsToList,
    addShoppingItem, toggleShoppingItem, undoLastToggle, clearCheckedShopping,
    saveRecipeEdit, deleteRecipe, provisionStarters, searchCookbook,
    loadOlderCooks, cooksHasMore, cooksLoadingOlder,
    getDishById, getVersion, getVersionsForDish, getCooksForDish, getAllergensForDish,
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useButterthumb(): ButterthumbContextValue {
  const ctx = useContext(Context);
  if (!ctx) throw new Error('useButterthumb must be used inside ButterthumbProvider.');
  return ctx;
}

/** Lazy-load authoritative recipe details instead of fetching every recipe at startup. */
export function useDishDetails(id?: string): LoadStatus {
  const { loadDish } = useButterthumb();
  const [state, setState] = useState<{ id?: string; status: LoadStatus }>({ id, status: id ? 'loading' : 'ready' });
  useEffect(() => {
    if (!id) return;
    let alive = true;
    setState({ id, status: 'loading' });
    void loadDish(id).then(() => { if (alive) setState({ id, status: 'ready' }); }).catch(() => { if (alive) setState({ id, status: 'error' }); });
    return () => { alive = false; };
  }, [id, loadDish]);
  return id === state.id ? state.status : id ? 'loading' : 'ready';
}
