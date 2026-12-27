import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import type { ImportDishInput, LookAnswer, LookInput, ListItem } from '../../../packages/shared/src/types';
import { DataError, type DataService } from '../data';
import { useSession } from './session';
import { detectAllergensForDish } from './allergens';
import { recentCalendarMonths, toDish, toListItem, toPerson, toProposal, toSharedPerson } from './connected-mapping';
import type { AddDishInput, AllergenAlert, Appliance, Cook, CookRating, Dish, Dishlist, Id, KitchenProfile, PatternInsight, Person, Proposal, ShoppingItem, TonightMode, TonightPick, Version } from './types';

export interface UpdateDishVersionPatch {
  minutes?: number; servings?: number; ingredients?: Version['ingredients']; steps?: Version['steps']; reason?: string;
}
export interface ButterthumbState {
  dishes: Dish[]; versions: Version[]; cooks: Cook[]; people: Person[]; dishlists: Dishlist[];
  kitchenProfile: KitchenProfile; shoppingItems: ShoppingItem[]; patternInsights: PatternInsight[];
}
export interface AddDishResult { dish: Dish; version: Version; allergens: AllergenAlert[] }
export type LoadStatus = 'loading' | 'ready' | 'error';
export interface PendingTickConflict { id: string; itemId: string; ticked: boolean; reason: 'conflict' | 'rejected' }
export interface ButterthumbContextValue extends ButterthumbState {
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
  createDishlist: (name: string, description: string, icon?: string) => Dishlist;
  deleteDishlist: (dishlistId: Id) => void;
  toggleDishInDishlist: (dishId: Id, dishlistId: Id) => void;
  addIngredientsToList: (dishId: Id, scaleFactor?: number) => Promise<void>;
  toggleShoppingItem: (itemId: Id) => Promise<void>;
  undoLastToggle: () => Promise<void>;
  addShoppingItem: (name: string, amount?: string, mutationId?: string) => Promise<Id>;
  repeatShopForDish: (dishId: Id) => Promise<void>;
  getDishById: (id: Id | undefined) => Dish | undefined;
  getVersion: (versionId: Id | undefined) => Version | undefined;
  getVersionsForDish: (dishId: Id) => Version[];
  getCooksForDish: (dishId: Id) => Cook[];
  getAllergensForDish: (dishId: Id) => AllergenAlert[];
}
const Context = createContext<ButterthumbContextValue | null>(null);
const DEFAULT_KITCHEN: KitchenProfile = { appliances: [], ovenOffsetMinutes: 0, ovenTempNote: '', defaultUnitSystem: 'metric', skillStyle: 'helpful' };
type LocalPreferences = { kitchenProfile: KitchenProfile; dishlists: Dishlist[]; listsByDish: Record<string, string[]>; inactive: string[] };
const defaultPreferences = (): LocalPreferences => ({ kitchenProfile: DEFAULT_KITCHEN, dishlists: [], listsByDish: {}, inactive: [] });
const initialStatus = { catalog: 'loading', people: 'loading', list: 'loading', cooks: 'loading' } as const;
function unavailable(message: string): never { throw new DataError('unavailable', message); }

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
        setPrefs({ ...defaultPreferences(), ...parsed });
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
  const refresh = useCallback(async () => { await Promise.all([refreshList(), refreshCatalog(), refreshPeople(), refreshCooks()]); }, [refreshCatalog, refreshList, refreshPeople, refreshCooks]);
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
  const viewedDishes = useMemo(() => dishes.map(d => ({ ...d, dishlistIds: prefs.listsByDish[d.id] ?? [] })), [dishes, prefs.listsByDish]);
  const shoppingItems = useMemo(() => list.map(item => toListItem(item, viewedDishes)), [list, viewedDishes]);
  const getDishById = useCallback((id?: Id) => viewedDishes.find(d => d.id === id), [viewedDishes]);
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
    const dish = toDish(detail.dish, detail.version.minutes, listIds);
    detailEpoch.current++;
    if (alive.current) {
      setPrefs(old => ({ ...old, listsByDish: { ...old.listsByDish, [id]: listIds } }));
      setDishes(old => [dish, ...old.filter(d => d.id !== id)]);
      setVersions(old => [...old.filter(v => v.id !== detail.version.id), detail.version]);
    }
    await refreshCatalog();
    return { dish, version: detail.version, allergens: detectAllergensForDish(detail.version, people) };
  }, [data, people, refreshCatalog]);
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
  const updateKitchenProfile = useCallback((patch: Partial<KitchenProfile>) => setPrefs(old => ({ ...old, kitchenProfile: { ...old.kitchenProfile, ...patch } })), []);
  const toggleAppliance = useCallback((appliance: Appliance) => setPrefs(old => ({ ...old, kitchenProfile: { ...old.kitchenProfile, appliances: old.kitchenProfile.appliances.includes(appliance) ? old.kitchenProfile.appliances.filter(a => a !== appliance) : [...old.kitchenProfile.appliances, appliance] } })), []);
  const createDishlist = useCallback((name: string, description: string, icon?: string) => {
    const dishlist = { id: Crypto.randomUUID(), name: name.trim(), description, icon, createdAt: new Date().toISOString() };
    setPrefs(old => ({ ...old, dishlists: [...old.dishlists, dishlist] }));
    return dishlist;
  }, []);
  const deleteDishlist = useCallback((id: Id) => setPrefs(old => ({ ...old, dishlists: old.dishlists.filter(g => g.id !== id), listsByDish: Object.fromEntries(Object.entries(old.listsByDish).map(([dish, ids]) => [dish, ids.filter(x => x !== id)])) })), []);
  const toggleDishInDishlist = useCallback((dishId: Id, listId: Id) => setPrefs(old => {
    const ids = old.listsByDish[dishId] ?? [];
    return { ...old, listsByDish: { ...old.listsByDish, [dishId]: ids.includes(listId) ? ids.filter(x => x !== listId) : [...ids, listId] } };
  }), []);
  const addIngredientsToList = useCallback(async (dishId: Id, scale = 1) => {
    if (scale !== 1) unavailable('Scaled shopping-list additions are not available yet. Add the recipe at its original serving size.');
    await data.api.addDishToList(dishId);
    await refreshList();
  }, [data, refreshList]);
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
  const resolveTickConflict = useCallback(async (id: string, resolution: 'use-server' | 'retry') => {
    await data.resolveTick(id, resolution);
    await refreshList();
  }, [data, refreshList]);

  const value: ButterthumbContextValue = {
    dishes: viewedDishes, versions, cooks, people, dishlists: prefs.dishlists, kitchenProfile: prefs.kitchenProfile,
    shoppingItems, patternInsights: [], connected, status, pendingCount, pendingItemIds, pendingConflicts, resolveTickConflict, refresh, loadDish, pickTonight, importDish,
    requestProposal: async (cookId, feedback, mutationId) => toProposal(await data.api.propose({ cookId, feedback, mutationId })),
    requestLook: input => data.api.look(input), acceptProposal, restoreVersion, logCook,
    addPerson, updatePerson, removePerson, togglePersonTonight, updateKitchenProfile, toggleAppliance,
    createDishlist, deleteDishlist, toggleDishInDishlist, addIngredientsToList, repeatShopForDish: addIngredientsToList,
    addShoppingItem, toggleShoppingItem, undoLastToggle, getDishById, getVersion, getVersionsForDish, getCooksForDish, getAllergensForDish,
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
