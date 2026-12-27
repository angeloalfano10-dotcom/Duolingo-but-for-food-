
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import {
  AlertTriangle,
  Calendar,
  Plus,
  Search,
  Users,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useButterthumb, type Cook, type Dish, type Id } from '@/core';
import {
  Body,
  BRAND_COLORS,
  Caption,
  DinnerBackdrop,
  DishlistPill,
  Display,
  FONT_FAMILY,
  Heading,
  IconCircleButton,
  ListRow,
  RADII,
  SIZES,
  SPACING,
  TheStill,
  useDinnerTheme,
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

  if (
    q.includes('allergen-free') ||
    q.includes('allergen free') ||
    q === 'safe'
  ) {
    if (hasAllergenConflict) return false;
    const stripped = q
      .replace(/allergen[- ]free|safe/g, '')
      .trim();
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

  if (q === 'quick' || q === 'fast') {
    return dish.minutes <= 25;
  }

  if (q === 'easy' || q === 'medium' || q === 'project') {
    return dish.effort === q;
  }

  if (serverTextMatch) return true;
  if (dish.name.toLowerCase().includes(q)) return true;
  if (dish.description?.toLowerCase().includes(q)) return true;
  if (dish.tags.some((t) => t.toLowerCase().includes(q))) return true;
  if (ingredientNames.some((n) => n.toLowerCase().includes(q))) return true;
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

/**
 * Cookbook — Dishlists, live Dishes list, Calendar of real cooks,
 * and plain-language search. Powered by useButterthumb().
 */
export function CookbookScreen({ stateOverride }: CookbookScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useDinnerTheme();
  const {
    dishes,
    cooks,
    dishlists,
    people,
    createDishlist,
    getVersion,
    getAllergensForDish, status, refresh, loadDish,
    searchCookbook, provisionStarters, loadOlderCooks, cooksHasMore, cooksLoadingOlder,
  } = useButterthumb();

  const [loadState, setLoadState] = useState<ScreenLoadState>(stateOverride ?? 'ready');
  const [selectedListId, setSelectedListId] = useState<Id>('all');
  const [viewMode, setViewMode] = useState<CookbookViewMode>('dishes');
  const [query, setQuery] = useState('');
  const [creatingList, setCreatingList] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [starterBusy, setStarterBusy] = useState(false);
  const [serverMatches, setServerMatches] = useState<{ term: string; dishes: Dish[] }>({ term: '', dishes: [] });

  const activeState = stateOverride ?? (status.catalog === 'loading' ? 'loading' : status.catalog === 'error' ? 'error' : loadState);

  const activeTableNames = useMemo(
    () => people.filter((p) => p.isActiveTonight).map((p) => p.name),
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
      const ingredientNames = version?.ingredients.map((i) => i.name) ?? [];
      return { dish, version, allergens, ingredientNames };
    });
  }, [availableDishes, getAllergensForDish, getVersion]);

  const filteredDishes = useMemo(() => {
    const serverIds = serverMatches.term === plainQuery && plainQuery !== ''
      ? new Set(serverMatches.dishes.map((dish) => dish.id))
      : null;
    return dishesWithMeta.filter(({ dish, version, ingredientNames, allergens }) => {
      if (selectedListId !== 'all' && !dish.dishlistIds.includes(selectedListId)) {
        return false;
      }
      return matchesPlainQuery(
        dish, ingredientNames, query,
        !version || status.people !== "ready" || allergens.length > 0,
        serverIds?.has(dish.id) === true,
      );
    });
  }, [dishesWithMeta, plainQuery, query, selectedListId, serverMatches, status.people]);

  const dishIds = availableDishes.map(d => d.id).sort().join(',');
  useEffect(() => {
    if (!/allergen[- ]free|^safe$/i.test(query.trim())) return;
    let cancelled = false;
    const ids = dishIds.split(',').filter(Boolean).slice(0, 100);
    const timer = setTimeout(() => {
      void (async () => {
        for (let i = 0; i < ids.length && !cancelled; i += 4) {
          await Promise.allSettled(ids.slice(i, i + 4).map(loadDish));
        }
      })();
    }, 350);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [dishIds, query, loadDish]);

  const selectedDishlist = useMemo(
    () => dishlists.find((dl) => dl.id === selectedListId),
    [dishlists, selectedListId],
  );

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
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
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

  const openDish = useCallback(
    (dish: Dish) => {
      router.push(`/dish/${dish.id}`);
    },
    [router],
  );

  const openAttempts = useCallback(
    (dishId: string) => {
      router.push(`/attempts/${dishId}`);
    },
    [router],
  );

  if (activeState === 'loading') {
    return (
      <DinnerBackdrop>
        <View style={[styles.flex, { paddingTop: insets.top + SPACING.lg }]}>
          <StateView state="loading" title="Loading cookbook…" message="Pulling up your dinners." />
        </View>
      </DinnerBackdrop>
    );
  }

  if (activeState === 'error') {
    return (
      <DinnerBackdrop>
        <View style={[styles.flex, { paddingTop: insets.top + SPACING.lg }]}>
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
        <View style={[styles.flex, { paddingTop: insets.top + SPACING.lg }]}>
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

  return (
    <DinnerBackdrop>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={{
          paddingTop: insets.top + SPACING.lg,
          paddingBottom: insets.bottom + 124,
          gap: SPACING.xl,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Header + quick Table & Add actions */}
        <View style={styles.headerBlock}>
          <View style={styles.titleRow}>
            <Display accessibilityRole="header">Cookbook</Display>
            <View style={styles.headerActions}>
              <IconCircleButton
                size={44}
                variant="glass"
                accessibilityLabel="Who's in tonight"
                onPress={() => router.push('/table')}
                icon={<Users size={19} strokeWidth={1.9} color={colors.textPrimary} />}
              />
              <IconCircleButton
                size={44}
                variant="glass"
                accessibilityLabel="Add a dish"
                onPress={() => router.push('/add-dish')}
                icon={<Plus size={21} strokeWidth={2} color={colors.textPrimary} />}
              />
            </View>
          </View>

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

        {/* Dishlists signature strip */}
        <View style={styles.dishlistsSection}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.dishlistsRow}
          >
            <DishlistPill
              label="All"
              count={dishes.length}
              selected={selectedListId === 'all'}
              onPress={() => setSelectedListId('all')}
            />
            {dishlists.map((dl) => {
              const count = dishes.filter((d) => d.dishlistIds.includes(dl.id)).length;
              return (
                <DishlistPill
                  key={dl.id}
                  label={dl.name}
                  count={count}
                  selected={selectedListId === dl.id}
                  onPress={() => setSelectedListId(dl.id)}
                />
              );
            })}
            <Pressable
              onPress={() => setCreatingList((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel={creatingList ? 'Cancel new Dishlist' : 'Create new Dishlist'}
              style={({ pressed }) => [
                styles.newListPill,
                {
                  backgroundColor: isDark
                    ? 'rgba(255, 255, 255, 0.12)'
                    : 'rgba(23, 22, 20, 0.08)',
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              <Plus size={16} strokeWidth={2.2} color={colors.textPrimary} />
              <Caption weight="semibold">New Dishlist</Caption>
            </Pressable>
          </ScrollView>

          {creatingList ? (
            <View style={styles.createListRow}>
              <TextInput
                allowFontScaling
                autoFocus
                value={newListName}
                onChangeText={setNewListName}
                onSubmitEditing={() => { void handleCreateDishlist(); }}
                placeholder="Name your Dishlist, e.g. Sunday slow"
                placeholderTextColor={colors.textSecondary}
                returnKeyType="done"
                accessibilityLabel="New Dishlist name"
                style={[styles.createListInput, { color: colors.textPrimary }]}
              />
              <Pressable
                onPress={() => { void handleCreateDishlist(); }}
                disabled={newListName.trim().length === 0}
                accessibilityRole="button"
                accessibilityLabel="Save new Dishlist"
                style={styles.createListBtn}
              >
                <Caption
                  weight="semibold"
                  tone={newListName.trim().length > 0 ? 'butter' : 'secondary'}
                >
                  Save
                </Caption>
              </Pressable>
            </View>
          ) : selectedDishlist?.description ? (
            <Caption tone="secondary" style={styles.listDesc}>
              {selectedDishlist.description}
            </Caption>
          ) : null}
        </View>

        {/* Plain-language search + Dishes/Calendar toggle */}
        <View style={styles.controlsBlock}>
          <View style={styles.searchRow}>
            <Search size={18} strokeWidth={1.8} color={colors.textSecondary} />
            <TextInput
              allowFontScaling
              value={query}
              onChangeText={setQuery}
              placeholder="Search dishes, ingredients, or “under 20 min”"
              placeholderTextColor={colors.textSecondary}
              returnKeyType="search"
              autoCorrect={false}
              accessibilityLabel="Search saved dishes"
              style={[styles.searchInput, { color: colors.textPrimary }]}
            />
            {query.length > 0 ? (
              <Pressable
                onPress={() => setQuery('')}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                style={styles.iconBtn}
              >
                <X size={18} strokeWidth={1.9} color={colors.textSecondary} />
              </Pressable>
            ) : null}
          </View>

          <View style={styles.viewToggleRow} accessibilityRole="tablist">
            <Pressable
              onPress={() => setViewMode('dishes')}
              accessibilityRole="tab"
              accessibilityState={{ selected: viewMode === 'dishes' }}
              style={styles.viewToggleBtn}
            >
              <Body
                weight={viewMode === 'dishes' ? 'semibold' : 'regular'}
                tone={viewMode === 'dishes' ? 'butter' : 'secondary'}
              >
                Dishes ({filteredDishes.length})
              </Body>
            </Pressable>
            <Pressable
              onPress={() => setViewMode('calendar')}
              accessibilityRole="tab"
              accessibilityState={{ selected: viewMode === 'calendar' }}
              style={styles.viewToggleBtn}
            >
              <Calendar
                size={16}
                strokeWidth={1.9}
                color={viewMode === 'calendar' ? BRAND_COLORS.butter : colors.textSecondary}
              />
              <Body
                weight={viewMode === 'calendar' ? 'semibold' : 'regular'}
                tone={viewMode === 'calendar' ? 'butter' : 'secondary'}
              >
                Calendar ({cooks.length})
              </Body>
            </Pressable>
          </View>
        </View>

        {/* Main view */}
        {viewMode === 'dishes' ? (
          <View style={styles.dishesSection}>
            {filteredDishes.length === 0 ? (
              <View style={styles.emptyBlock}>
                <Heading>Nothing matches that yet</Heading>
                <Caption tone="secondary">
                  Try “easy”, “under 20 min”, or clear your Dishlist filter. Allergen checks require loaded recipes.
                </Caption>
              </View>
            ) : (
              filteredDishes.map(({ dish, version, allergens }) => {
                const versionLabel = `v${version?.number ?? 1}`;
                const madeLabel =
                  dish.timesMade > 0
                    ? `Made ${dish.timesMade} ${dish.timesMade === 1 ? 'time' : 'times'}`
                    : 'Not made yet';
                const hasConflict = allergens.length > 0;
                const firstAlert = allergens[0];

                return (
                  <Pressable
                    key={dish.id}
                    onPress={() => openDish(dish)}
                    accessibilityRole="button"
                    accessibilityLabel={`${dish.name}, ${madeLabel}, ${versionLabel}, ${dish.minutes} minutes${hasConflict ? `, allergen heads up for ${firstAlert?.personNames.join(', ')}` : ''}`}
                    style={({ pressed }) => [
                      styles.dishRow,
                      { opacity: pressed ? 0.72 : 1 },
                    ]}
                  >
                    <TheStill
                      variant="thumb"
                      source={dish.photoUrl ?? null}
                      dishName={dish.name}
                      style={styles.dishThumb}
                    />
                    <View style={styles.dishInfo}>
                      <Body weight="semibold" numberOfLines={1}>
                        {dish.name}
                      </Body>
                      <Caption tone="secondary" tabular>
                        {dish.minutes} min · {madeLabel} · {versionLabel}
                      </Caption>
                      {hasConflict && firstAlert ? (
                        <View style={styles.allergenRow}>
                          <AlertTriangle
                            size={13}
                            strokeWidth={2.2}
                            color={BRAND_COLORS.butter}
                          />
                          <Caption tone="butter" numberOfLines={1}>
                            {firstAlert.personNames.join(', ')}: {firstAlert.ingredientName}
                          </Caption>
                        </View>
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
                <Heading>No dinners logged yet</Heading>
                <Caption tone="secondary">
                  Cook anything from Tonight and it&apos;ll show up here.
                </Caption>
              </View>
            ) : (
              calendarGroups.map((group) => (
                <View key={group.dateKey} style={styles.dayGroup}>
                  <View style={styles.dayHeader}>
                    <Heading>{group.label}</Heading>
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
                        if (cook.dishId) {
                          openAttempts(cook.dishId);
                        } else {
                          router.push(`/after-dinner/${cook.id}`);
                        }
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
                style={({ pressed }) => [
                  styles.loadOlderButton,
                  { opacity: cooksLoadingOlder ? 0.5 : pressed ? 0.72 : 1 },
                ]}
              >
                <Caption tone="butter" weight="semibold">
                  {cooksLoadingOlder ? 'Loading earlier dinners…' : 'Load earlier dinners'}
                </Caption>
              </Pressable>
            ) : null}
          </View>
        )}
      </ScrollView>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  headerBlock: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.xs,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  tableLink: {
    minHeight: 36,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  dishlistsSection: {
    gap: SPACING.sm,
  },
  dishlistsRow: {
    paddingHorizontal: SPACING.controlMargin,
    gap: SPACING.sm,
    alignItems: 'center',
  },
  newListPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: SIZES.minTouchTarget,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.pill,
  },
  createListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.sm,
  },
  createListInput: {
    flex: 1,
    fontFamily: FONT_FAMILY.regular,
    fontSize: 17,
    lineHeight: 22,
    minHeight: SIZES.minTouchTarget,
    paddingVertical: SPACING.xs,
  },
  createListBtn: {
    minHeight: SIZES.minTouchTarget,
    minWidth: SIZES.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listDesc: {
    paddingHorizontal: SPACING.textMargin,
  },
  controlsBlock: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.sm,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: SIZES.minTouchTarget,
    gap: SPACING.sm,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONT_FAMILY.regular,
    fontSize: 17,
    lineHeight: 22,
    paddingVertical: SPACING.xs,
    minHeight: SIZES.minTouchTarget,
  },
  iconBtn: {
    width: SIZES.minTouchTarget,
    height: SIZES.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xl,
  },
  viewToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: SIZES.minTouchTarget,
  },
  dishesSection: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.md,
  },
  dishRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: 68,
  },
  dishThumb: {
    width: 60,
    height: 60,
    borderRadius: RADII.calendarPhoto,
  },
  dishInfo: {
    flex: 1,
    gap: 2,
  },
  allergenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  calendarSection: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.xl,
  },
  dayGroup: {
    gap: SPACING.xs,
  },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  emptyBlock: {
    paddingVertical: SPACING.xxl,
    gap: SPACING.xs,
  },
  loadOlderButton: {
    minHeight: SIZES.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
