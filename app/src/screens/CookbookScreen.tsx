import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Calendar, Plus, Search, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useButterthumb, type Cook, type Dish, type Id } from '@/core';
import {
  Body,
  Caption,
  DinnerBackdrop,
  Display,
  Field,
  Heading,
  ListRow,
  Plate,
  SPACING,
} from '@/ui';
import { StateView, type ScreenLoadState } from './next-book';

export interface CookbookScreenProps {
  stateOverride?: ScreenLoadState;
}

type CookbookViewMode = 'dishes' | 'calendar';

interface DayGroup {
  dateKey: string;
  label: string;
  cooks: Cook[];
}

function formatDayLabel(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  const now = new Date();
  const todayKey = now.toISOString().slice(0, 10);
  const yesterday = new Date(now.getTime() - 86_400_000);
  const yesterdayKey = yesterday.toISOString().slice(0, 10);
  const key = date.toISOString().slice(0, 10);

  if (key === todayKey) return 'Today';
  if (key === yesterdayKey) return 'Yesterday';
  return date.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

function matchesPlainQuery(
  dish: Dish,
  ingredientNames: string[],
  rawQuery: string,
  hasAllergenConflict: boolean,
  serverTextMatch = false,
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  if (q.includes('allergen-free') || q.includes('allergen free') || q === 'safe') {
    if (hasAllergenConflict) return false;
    const stripped = q.replace(/allergen[- ]free|safe/g, '').trim();
    if (!stripped) return true;
    return matchesPlainQuery(dish, ingredientNames, stripped, hasAllergenConflict, serverTextMatch);
  }

  const underMatch = q.match(/(?:under|<=?|less than)\s*(\d+)\s*(?:m|min|mins|minutes)?/);
  if (underMatch && underMatch[1]) {
    const maxMin = Number(underMatch[1]);
    if (dish.minutes > maxMin) return false;
    const stripped = q.replace(underMatch[0], '').trim();
    if (!stripped) return true;
    return matchesPlainQuery(dish, ingredientNames, stripped, hasAllergenConflict, serverTextMatch);
  }

  if (q === 'quick' || q === 'fast') return dish.minutes <= 25;
  if (q === 'easy' || q === 'medium' || q === 'project') return dish.effort === q;

  if (serverTextMatch) return true;
  if (dish.name.toLowerCase().includes(q)) return true;
  if (dish.description?.toLowerCase().includes(q)) return true;
  if (dish.tags.some((tag) => tag.toLowerCase().includes(q))) return true;
  if (ingredientNames.some((name) => name.toLowerCase().includes(q))) return true;
  return false;
}

function plainSearchTerm(rawQuery: string): string {
  let q = rawQuery.trim().toLowerCase();
  q = q.replace(/allergen[- ]free|safe/g, ' ').trim();
  const underMatch = q.match(/(?:under|<=?|less than)\s*(\d+)\s*(?:m|min|mins|minutes)?/);
  if (underMatch) q = q.replace(underMatch[0], ' ').trim();
  q = q.replace(/\b(quick|fast|easy|medium|project)\b/g, ' ').trim();
  return q.replace(/\s+/g, ' ');
}

function CarbonPlate({ dish, ingredients, size }: { dish: Dish; ingredients: string[]; size: number }) {
  return (
    <Plate
      dishName={dish.name}
      ingredients={ingredients}
      photoSource={dish.photoUrl ?? null}
      size={size}
      shadow={false}
    />
  );
}

/**
 * Cookmarks — restored 1.2 SavedScreen: search, Dishlist piles, recipe rows and
 * the real cooking calendar, with all the release-edition Dishlist/search/starter features.
 */
export function CookbookScreen({ stateOverride }: CookbookScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ view?: string }>();
  const {
    dishes,
    cooks,
    dishlists,
    people,
    createDishlist,
    getVersion,
    getAllergensForDish,
    status,
    refresh,
    loadDish,
    searchCookbook,
    provisionStarters,
    loadOlderCooks,
    cooksHasMore,
    cooksLoadingOlder,
  } = useButterthumb();

  const [loadState, setLoadState] = useState<ScreenLoadState>(stateOverride ?? 'ready');
  const [selectedListId, setSelectedListId] = useState<Id | 'all'>('all');
  const [viewMode, setViewMode] = useState<CookbookViewMode>(
    params.view === 'calendar' ? 'calendar' : 'dishes',
  );
  const [query, setQuery] = useState('');
  const [creatingList, setCreatingList] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [starterBusy, setStarterBusy] = useState(false);
  const [serverMatches, setServerMatches] = useState<{ term: string; dishes: Dish[] }>({ term: '', dishes: [] });

  useEffect(() => {
    if (params.view === 'calendar') setViewMode('calendar');
  }, [params.view]);

  const activeState = stateOverride ?? (status.catalog === 'loading' ? 'loading' : status.catalog === 'error' ? 'error' : loadState);

  const activeTableNames = useMemo(
    () => people.filter((person) => person.isActiveTonight).map((person) => person.name),
    [people],
  );

  const plainQuery = useMemo(() => plainSearchTerm(query), [query]);
  useEffect(() => {
    let cancelled = false;
    if (!plainQuery) {
      setServerMatches({ term: '', dishes: [] });
      return () => { cancelled = true; };
    }
    const timer = setTimeout(() => {
      void searchCookbook(plainQuery).then((matches) => {
        if (!cancelled) setServerMatches({ term: plainQuery, dishes: matches });
      }).catch(() => {
        if (!cancelled) setServerMatches({ term: plainQuery, dishes: [] });
      });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [plainQuery, searchCookbook]);

  const availableDishes = useMemo(() => {
    if (serverMatches.term !== plainQuery || serverMatches.dishes.length === 0) return dishes;
    const byId = new Map(dishes.map((dish) => [dish.id, dish]));
    for (const dish of serverMatches.dishes) {
      if (!byId.has(dish.id)) byId.set(dish.id, dish);
    }
    return [...byId.values()];
  }, [dishes, plainQuery, serverMatches]);

  const dishesWithMeta = useMemo(() => {
    return availableDishes.map((dish) => {
      const version = getVersion(dish.currentVersionId);
      const allergens = getAllergensForDish(dish.id);
      const ingredientNames = version?.ingredients.map((item) => item.name) ?? [];
      return { dish, version, allergens, ingredientNames };
    });
  }, [availableDishes, getAllergensForDish, getVersion]);

  const filteredDishes = useMemo(() => {
    const serverIds = serverMatches.term === plainQuery && plainQuery !== ''
      ? new Set(serverMatches.dishes.map((dish) => dish.id))
      : null;
    return dishesWithMeta.filter(({ dish, version, ingredientNames, allergens }) => {
      if (selectedListId !== 'all' && !dish.dishlistIds.includes(selectedListId)) return false;
      return matchesPlainQuery(
        dish,
        ingredientNames,
        query,
        !version || status.people !== 'ready' || allergens.length > 0,
        serverIds?.has(dish.id) === true,
      );
    });
  }, [dishesWithMeta, plainQuery, query, selectedListId, serverMatches, status.people]);

  const dishIds = availableDishes.map((dish) => dish.id).sort().join(',');
  useEffect(() => {
    if (!/allergen[- ]free|^safe$/i.test(query.trim())) return undefined;
    let cancelled = false;
    const ids = dishIds.split(',').filter(Boolean).slice(0, 100);
    const timer = setTimeout(() => {
      void (async () => {
        for (let index = 0; index < ids.length && !cancelled; index += 4) {
          await Promise.allSettled(ids.slice(index, index + 4).map(loadDish));
        }
      })();
    }, 350);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [dishIds, query, loadDish]);

  const calendarGroups = useMemo<DayGroup[]>(() => {
    const recent = [...cooks]
      .sort((a, b) => new Date(b.cookedAt).getTime() - new Date(a.cookedAt).getTime());
    const byDate = new Map<string, Cook[]>();
    for (const cook of recent) {
      const key = cook.cookedAt.slice(0, 10);
      const list = byDate.get(key) ?? [];
      list.push(cook);
      byDate.set(key, list);
    }
    return Array.from(byDate.entries()).map(([dateKey, items]) => ({
      dateKey,
      label: formatDayLabel(items[0]?.cookedAt ?? dateKey),
      cooks: items,
    }));
  }, [cooks]);

  const handleCreateDishlist = useCallback(async () => {
    const trimmed = newListName.trim();
    if (!trimmed) return;
    if (Platform.OS !== 'web') void Haptics.selectionAsync();
    try {
      const created = await createDishlist(trimmed, 'Shared with your household');
      setSelectedListId(created.id);
      setNewListName('');
      setCreatingList(false);
    } catch (error) {
      Alert.alert('Could not create Dishlist', error instanceof Error && error.message ? error.message : 'Connect to the internet and try again.');
    }
  }, [createDishlist, newListName]);

  const handleProvisionStarters = useCallback(async () => {
    if (starterBusy) return;
    setStarterBusy(true);
    try {
      const count = await provisionStarters();
      if (count === 0) Alert.alert('Starter recipes are already in your cookbook');
    } catch (error) {
      Alert.alert('Could not add starter recipes', error instanceof Error && error.message ? error.message : 'Connect to the internet and try again.');
    } finally {
      setStarterBusy(false);
    }
  }, [provisionStarters, starterBusy]);

  const handleLoadOlderCooks = useCallback(async () => {
    try {
      await loadOlderCooks();
    } catch (error) {
      Alert.alert('Could not load earlier dinners', error instanceof Error && error.message ? error.message : 'Connect to the internet and try again.');
    }
  }, [loadOlderCooks]);

  const openDish = useCallback((dish: Dish) => {
    router.push(`/dish/${dish.id}`);
  }, [router]);

  const openAttempts = useCallback((dishId: string) => {
    router.push(`/attempts/${dishId}`);
  }, [router]);

  if (activeState === 'loading') {
    return (
      <DinnerBackdrop>
        <View style={[styles.state, { paddingTop: insets.top + 68 }]}>
          <StateView state="loading" title="Loading cookbook…" message="Pulling up your dinners." />
        </View>
      </DinnerBackdrop>
    );
  }

  if (activeState === 'error') {
    return (
      <DinnerBackdrop>
        <View style={[styles.state, { paddingTop: insets.top + 68 }]}>
          <StateView
            state="error"
            title="Couldn't open your cookbook"
            message="Your saved dishes are safe. Try loading them again."
            actionLabel="Try again"
            onAction={() => { void refresh(); setLoadState('ready'); }}
          />
        </View>
      </DinnerBackdrop>
    );
  }

  if (activeState === 'empty' || dishes.length === 0) {
    return (
      <DinnerBackdrop>
        <View style={[styles.state, { paddingTop: insets.top + 68 }]}>
          <StateView
            state="empty"
            title="Your cookbook is quiet"
            message="Add 20 original starter recipes, or save your own link, photo or voice note."
            actionLabel={starterBusy ? 'Adding starters…' : 'Add starter recipes'}
            onAction={starterBusy ? undefined : () => { void handleProvisionStarters(); }}
            secondaryLabel="Add your own dish"
            onSecondary={() => router.push('/add-dish')}
          />
        </View>
      </DinnerBackdrop>
    );
  }

  const dishesInList = (listId?: string) =>
    dishes
      .filter((dish) => !dish.deletedAt && (listId === undefined || dish.dishlistIds.includes(listId)))
      .slice(0, 3);

  const renderPile = (key: string, name: string, count: number, listId: Id | 'all') => {
    const pile = dishesInList(listId === 'all' ? undefined : listId);
    const selected = selectedListId === listId;
    return (
      <Pressable
        key={key}
        onPress={() => setSelectedListId(listId)}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={`${name}, ${count} ${count === 1 ? 'dish' : 'dishes'}`}
        style={({ pressed }) => [styles.pileCard, { opacity: pressed ? 0.78 : 1 }]}
      >
        <View style={styles.pileStage}>
          {pile[2] ? (
            <View style={styles.pileThird}>
              <CarbonPlate dish={pile[2]} ingredients={[]} size={52} />
            </View>
          ) : null}
          {pile[1] ? (
            <View style={styles.pileSecond}>
              <CarbonPlate dish={pile[1]} ingredients={[]} size={66} />
            </View>
          ) : null}
          {pile[0] ? (
            <View style={styles.pileFirst}>
              <CarbonPlate dish={pile[0]} ingredients={[]} size={98} />
            </View>
          ) : (
            <View style={styles.pileEmpty} />
          )}
        </View>
        <Body weight="semibold" style={[styles.pileTitle, selected && styles.pileTitleSelected]} numberOfLines={1}>
          {name}
        </Body>
        <Caption tone="secondary">
          {count === 1 ? '1 dish' : `${count} dishes`}
        </Caption>
      </Pressable>
    );
  };

  return (
    <DinnerBackdrop>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={{
          paddingTop: insets.top + 68,
          paddingBottom: insets.bottom + 56,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.searchWrap}>
          <Field
            icon={<Search size={19} strokeWidth={1.9} color="rgba(26,27,30,0.6)" />}
            prompt="Search dishes or ingredients"
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
            autoCorrect={false}
            accessibilityLabel="Search saved dishes"
            right={
              query.length > 0 ? (
                <Pressable
                  onPress={() => setQuery('')}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  hitSlop={8}
                >
                  <X size={18} strokeWidth={2} color="rgba(26,27,30,0.6)" />
                </Pressable>
              ) : null
            }
          />
          {activeTableNames.length > 0 ? (
            <Pressable
              onPress={() => router.push('/table')}
              accessibilityRole="button"
              accessibilityLabel={`Cooking for ${activeTableNames.join(', ')}. Tap to change table.`}
              style={styles.tableLink}
            >
              <Caption tone="secondary">
                Cooking for {activeTableNames.join(', ')} — tap to adjust
              </Caption>
            </Pressable>
          ) : null}
          {activeState === 'offline' ? (
            <Caption tone="secondary">
              Offline — showing what&apos;s saved on this phone.
            </Caption>
          ) : null}
        </View>

        <View style={styles.section}>
          <Heading style={styles.sectionHeading}>Dishlists</Heading>
          <View style={styles.pileGrid}>
            {renderPile('all', 'All dishes', dishes.length, 'all')}
            {dishlists.map((list) => {
              const count = dishes.filter((dish) => dish.dishlistIds.includes(list.id)).length;
              return renderPile(list.id, list.name, count, list.id);
            })}
          </View>

          {creatingList ? (
            <View style={styles.createRow}>
              <Field
                prompt="Name your Dishlist, e.g. Sunday slow"
                value={newListName}
                onChangeText={setNewListName}
                onPaper
                autoFocus
                returnKeyType="done"
                onSubmitEditing={() => { void handleCreateDishlist(); }}
                accessibilityLabel="New Dishlist name"
                containerStyle={styles.createField}
              />
              <Pressable
                onPress={() => { void handleCreateDishlist(); }}
                disabled={newListName.trim().length === 0}
                accessibilityRole="button"
                accessibilityLabel="Save new Dishlist"
                style={({ pressed }) => [styles.saveLink, { opacity: newListName.trim() ? (pressed ? 0.65 : 1) : 0.4 }]}
              >
                <Body weight="semibold">Save</Body>
              </Pressable>
            </View>
          ) : (
            <Pressable
              onPress={() => setCreatingList(true)}
              accessibilityRole="button"
              accessibilityLabel="Create new Dishlist"
              style={({ pressed }) => [styles.newListRow, { opacity: pressed ? 0.65 : 1 }]}
            >
              <View style={styles.newListIcon}>
                <Plus size={22} strokeWidth={2} color="#1A1B1E" />
              </View>
              <View style={styles.newListCopy}>
                <Body weight="semibold">New Dishlist</Body>
                <Caption tone="secondary">
                  Group dinners, like date night or under 30 minutes.
                </Caption>
              </View>
            </Pressable>
          )}
        </View>

        <View style={styles.recipesHeader}>
          <Heading>
            {query.trim()
              ? filteredDishes.length === 0
                ? 'Nothing with that in it'
                : `${filteredDishes.length} found`
              : dishes.length === 1
                ? '1 recipe'
                : `${dishes.length} recipes`}
          </Heading>
          <View style={styles.viewTabs} accessibilityRole="tablist">
            <Pressable
              onPress={() => setViewMode('dishes')}
              accessibilityRole="tab"
              accessibilityState={{ selected: viewMode === 'dishes' }}
              style={styles.viewTab}
            >
              <Body weight="semibold" style={[styles.viewTabText, { opacity: viewMode === 'dishes' ? 1 : 0.55 }]}>
                Dishes ({filteredDishes.length})
              </Body>
            </Pressable>
            <Pressable
              onPress={() => setViewMode('calendar')}
              accessibilityRole="tab"
              accessibilityState={{ selected: viewMode === 'calendar' }}
              style={styles.viewTab}
            >
              <Calendar size={16} strokeWidth={1.9} color="#1A1B1E" />
              <Body weight="semibold" style={[styles.viewTabText, { opacity: viewMode === 'calendar' ? 1 : 0.55 }]}>
                Calendar ({cooks.length})
              </Body>
            </Pressable>
          </View>
        </View>

        {viewMode === 'dishes' ? (
          <View style={styles.dishesSection}>
            {filteredDishes.length === 0 ? (
              <View style={styles.emptyBlock}>
                <Body tone="secondary">
                  Try “easy”, “under 20 min”, or clear your Dishlist filter. Allergen checks require loaded recipes.
                </Body>
              </View>
            ) : (
              filteredDishes.map(({ dish, version, allergens, ingredientNames }) => {
                const versionLabel = `v${version?.number ?? 1}`;
                const madeLabel =
                  dish.timesMade > 0
                    ? `Made ${dish.timesMade} ${dish.timesMade === 1 ? 'time' : 'times'}`
                    : 'Not made yet';
                const firstAlert = allergens[0];
                return (
                  <Pressable
                    key={dish.id}
                    onPress={() => openDish(dish)}
                    accessibilityRole="button"
                    accessibilityLabel={`${dish.name}, ${madeLabel}, ${versionLabel}, ${dish.minutes} minutes${firstAlert ? `, allergen heads up for ${firstAlert.personNames.join(', ')}` : ''}`}
                    style={({ pressed }) => [
                      styles.dishRow,
                      { opacity: pressed ? 0.72 : 1, transform: pressed ? [{ scale: 0.985 }] : [] },
                    ]}
                  >
                    <Plate
                      dishName={dish.name}
                      ingredients={ingredientNames}
                      photoSource={dish.photoUrl ?? null}
                      size={62}
                    />
                    <View style={styles.dishInfo}>
                      <Body weight="semibold" style={styles.dishName} numberOfLines={1}>
                        {dish.name}
                      </Body>
                      <Caption tone="secondary" tabular>
                        {dish.minutes} min, {madeLabel.toLowerCase()} · {versionLabel}
                      </Caption>
                      {firstAlert ? (
                        <Caption tone="alarm" weight="semibold" numberOfLines={1}>
                          {firstAlert.personNames.join(', ')} can&apos;t have {(firstAlert.allergen ?? '').toLowerCase()}
                        </Caption>
                      ) : null}
                    </View>
                  </Pressable>
                );
              })
            )}
          </View>
        ) : (
          <View style={styles.calendarSection}>
            {calendarGroups.length === 0 ? (
              <View style={styles.emptyBlock}>
                <Body tone="secondary">
                  Cook anything from Tonight and it&apos;ll show up here.
                </Body>
              </View>
            ) : (
              calendarGroups.map((group) => (
                <View key={group.dateKey} style={styles.dayGroup}>
                  <View style={styles.dayHeader}>
                    <Heading style={styles.dayHeading}>{group.label}</Heading>
                    <Caption tone="secondary" tabular>
                      {group.cooks.length} {group.cooks.length === 1 ? 'cook' : 'cooks'}
                    </Caption>
                  </View>
                  {group.cooks.map((cook) => (
                    <ListRow
                      key={cook.id}
                      variant="navigation"
                      label={cook.title}
                      subtitle={
                        cook.feedback
                          ? `“${cook.feedback}”`
                          : cook.appliedVersionNumber
                            ? `Saved as v${cook.appliedVersionNumber}`
                            : 'Logged dinner'
                      }
                      onPress={() => {
                        if (cook.dishId) openAttempts(cook.dishId);
                        else router.push(`/after-dinner/${cook.id}`);
                      }}
                    />
                  ))}
                </View>
              ))
            )}
            {cooksHasMore ? (
              <Pressable
                onPress={() => { void handleLoadOlderCooks(); }}
                disabled={cooksLoadingOlder}
                accessibilityRole="button"
                accessibilityLabel="Load earlier dinners"
                style={({ pressed }) => [styles.loadOlderButton, { opacity: cooksLoadingOlder ? 0.5 : pressed ? 0.72 : 1 }]}
              >
                <Body tone="hot" weight="semibold">
                  {cooksLoadingOlder ? 'Loading earlier dinners…' : 'Load earlier dinners'}
                </Body>
              </Pressable>
            ) : null}
          </View>
        )}
      </ScrollView>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  state: {
    flex: 1,
    paddingHorizontal: 24,
  },
  searchWrap: {
    paddingHorizontal: 24,
    gap: 6,
  },
  tableLink: {
    minHeight: 34,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  section: {
    paddingHorizontal: 24,
    paddingTop: 24,
    gap: 12,
  },
  sectionHeading: {
    fontSize: 27,
  },
  pileGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 18,
    rowGap: 22,
  },
  pileCard: {
    width: '46%',
    gap: 2,
  },
  pileStage: {
    width: 148,
    height: 114,
    marginBottom: 4,
  },
  pileFirst: {
    position: 'absolute',
    left: 0,
    top: 5,
  },
  pileSecond: {
    position: 'absolute',
    left: 74,
    top: 0,
  },
  pileThird: {
    position: 'absolute',
    left: 84,
    top: 54,
  },
  pileEmpty: {
    width: 98,
    height: 98,
    borderRadius: 49,
    backgroundColor: 'rgba(255,255,255,0.45)',
    marginTop: 7,
  },
  pileTitle: {
    fontSize: 18,
    lineHeight: 23,
    letterSpacing: -0.5,
  },
  pileTitleSelected: {
    textDecorationLine: 'underline',
  },
  createRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  createField: {
    flex: 1,
  },
  saveLink: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  newListRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingTop: 4,
  },
  newListIcon: {
    width: 30,
    alignItems: 'center',
  },
  newListCopy: {
    flex: 1,
    gap: 2,
  },
  recipesHeader: {
    paddingHorizontal: 24,
    paddingTop: 26,
    gap: 8,
  },
  viewTabs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
  },
  viewTab: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  viewTabText: {
    fontSize: 16,
    lineHeight: 21,
  },
  dishesSection: {
    paddingHorizontal: 24,
    paddingTop: 8,
    gap: 4,
  },
  dishRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 15,
    paddingVertical: 8,
    minHeight: 76,
  },
  dishInfo: {
    flex: 1,
    gap: 2,
  },
  dishName: {
    fontSize: 18,
    lineHeight: 23,
    letterSpacing: -0.5,
  },
  calendarSection: {
    paddingHorizontal: 24,
    paddingTop: 10,
    gap: 24,
  },
  dayGroup: {
    gap: 2,
  },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 4,
  },
  dayHeading: {
    fontSize: 22,
    lineHeight: 27,
  },
  emptyBlock: {
    paddingVertical: 18,
  },
  loadOlderButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
