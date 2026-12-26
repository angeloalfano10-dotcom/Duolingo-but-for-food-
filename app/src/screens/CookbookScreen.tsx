import React, { useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type ListRenderItemInfo,
} from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Body,
  Caption,
  DinnerBackdrop,
  Display,
  FONT_FAMILY,
  Heading,
  ListRow,
  RADII,
  SIZES,
  SPACING,
  TheStill,
  useDinnerTheme,
} from '@/ui';
import {
  buildCookbookDishes,
  formatMonthTitle,
  SAMPLE_COOKS,
  SAMPLE_DISHES,
  StateView,
  type Cook,
  type DishWithMeta,
  type ScreenLoadState,
} from './next-book';

export interface CookbookScreenProps {
  stateOverride?: ScreenLoadState;
  dishCountForSearch?: number;
}

interface CalendarCell {
  key: string;
  day: number | null;
  cook?: Cook;
  dish?: DishWithMeta;
}

const WEEKDAYS_COUNT = 7;

/**
 * S8 Cookbook, calendar, search, attempts entry (design/screens/book.png)
 * - Month title ("December")
 * - Calendar grid of past dinners with 15px rounded photo thumbnails (TheStill)
 * - "You keep making" horizontal row with timesMade count
 * - Instant search powered by a windowed FlatList so 500 dishes stay smooth
 * - Zero forbidden features: no Discover feed, no meal-plan calendar, no scores, no streaks.
 */
export function CookbookScreen({
  stateOverride,
  dishCountForSearch = 500,
}: CookbookScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, setFoodPreset, foodPresetId } = useDinnerTheme();

  const [loadState, setLoadState] = useState<ScreenLoadState>(stateOverride ?? 'ready');
  const [monthOffset, setMonthOffset] = useState(0); // 0 = December 2026
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  const activeState = stateOverride ?? loadState;
  const isSearching = searchFocused || query.trim().length > 0;

  const year = 2026;
  const baseMonthIndex = 11; // December
  const monthDate = useMemo(
    () => new Date(Date.UTC(year, baseMonthIndex + monthOffset, 1)),
    [monthOffset],
  );
  const activeYear = monthDate.getUTCFullYear();
  const activeMonthIndex = monthDate.getUTCMonth();
  const monthTitle = formatMonthTitle(activeYear, activeMonthIndex);

  const allDishes = useMemo(
    () => buildCookbookDishes(dishCountForSearch),
    [dishCountForSearch],
  );

  const dishMap = useMemo(() => {
    const map = new Map<string, DishWithMeta>();
    for (const d of allDishes) {
      map.set(d.id, d);
    }
    return map;
  }, [allDishes]);

  const keepMakingDishes = useMemo(
    () => [...SAMPLE_DISHES].sort((a, b) => b.timesMade - a.timesMade).slice(0, 6),
    [],
  );

  const filteredDishes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allDishes;
    return allDishes.filter((d) => d.name.toLowerCase().includes(q));
  }, [allDishes, query]);

  const calendarCells = useMemo<CalendarCell[]>(() => {
    const firstDayUtc = new Date(Date.UTC(activeYear, activeMonthIndex, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(activeYear, activeMonthIndex + 1, 0)).getUTCDate();

    const cooksByDay = new Map<number, Cook>();
    for (const c of SAMPLE_COOKS) {
      const dt = new Date(c.cookedAt);
      if (dt.getUTCFullYear() === activeYear && dt.getUTCMonth() === activeMonthIndex) {
        cooksByDay.set(dt.getUTCDate(), c);
      }
    }

    const cells: CalendarCell[] = [];
    for (let i = 0; i < firstDayUtc; i += 1) {
      cells.push({ key: `blank-${i}`, day: null });
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const cook = cooksByDay.get(day);
      const dish = cook?.dishId ? dishMap.get(cook.dishId) : undefined;
      cells.push({ key: `day-${day}`, day, cook, dish });
    }
    return cells;
  }, [activeMonthIndex, activeYear, dishMap]);

  const openAttempts = useCallback(
    (dish: DishWithMeta) => {
      setFoodPreset(dish.preset);
      router.push(`/attempts/${dish.id}`);
    },
    [router, setFoodPreset],
  );

  const renderSearchItem = useCallback(
    ({ item }: ListRenderItemInfo<DishWithMeta>) => (
      <ListRow
        variant="navigation"
        label={item.name}
        subtitle={
          item.timesMade > 0
            ? `${item.timesMade} ${item.timesMade === 1 ? 'time' : 'times'} · ${item.minutes} min`
            : `${item.minutes} min`
        }
        leftIcon={
          <TheStill
            variant="thumb"
            source={item.photoUrl}
            dishName={item.name}
            dominantHex={item.dominantHex}
            style={styles.searchThumb}
          />
        }
        onPress={() => openAttempts(item)}
      />
    ),
    [openAttempts],
  );

  const keyExtractor = useCallback((item: DishWithMeta) => item.id, []);

  const searchHeader = (
    <View style={styles.searchHeaderRow}>
      <Search size={18} strokeWidth={1.8} color={colors.textSecondary} />
      <TextInput
        allowFontScaling
        value={query}
        onChangeText={setQuery}
        onFocus={() => setSearchFocused(true)}
        placeholder={`Search ${allDishes.length} dishes`}
        placeholderTextColor={colors.textSecondary}
        returnKeyType="search"
        autoCorrect={false}
        accessibilityLabel="Search saved dishes"
        style={[styles.searchInput, { color: colors.textPrimary }]}
      />
      {isSearching ? (
        <Pressable
          onPress={() => {
            setQuery('');
            setSearchFocused(false);
          }}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          style={styles.searchClearBtn}
        >
          <X size={18} strokeWidth={1.9} color={colors.textSecondary} />
        </Pressable>
      ) : null}
    </View>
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
            title="Couldn’t open your cookbook"
            message="Your saved dishes are safe. Try loading them again."
            actionLabel="Try again"
            onAction={() => setLoadState('ready')}
          />
        </View>
      </DinnerBackdrop>
    );
  }

  if (activeState === 'empty') {
    return (
      <DinnerBackdrop>
        <View style={[styles.flex, { paddingTop: insets.top + SPACING.lg }]}>
          <StateView
            state="empty"
            title="Your cookbook is quiet"
            message="Save a link, a photo, or pasted text to start your own copy."
            actionLabel="Add a dish"
            onAction={() => router.push('/add-dish')}
          />
        </View>
      </DinnerBackdrop>
    );
  }

  if (isSearching) {
    return (
      <DinnerBackdrop>
        <View
          style={[
            styles.flex,
            { paddingTop: insets.top + SPACING.lg },
          ]}
        >
          <View style={styles.searchTopWrap}>
            <Display>Cookbook</Display>
            {searchHeader}
          </View>

          <FlatList
            data={filteredDishes}
            renderItem={renderSearchItem}
            keyExtractor={keyExtractor}
            initialNumToRender={14}
            maxToRenderPerBatch={14}
            windowSize={7}
            removeClippedSubviews
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              styles.searchListContent,
              { paddingBottom: insets.bottom + 116 },
            ]}
            ListEmptyComponent={
              <View style={styles.emptySearch}>
                <Heading>No matches for “{query.trim()}”</Heading>
                <Caption tone="secondary">
                  Try another word, or add it with the plus button.
                </Caption>
              </View>
            }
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
          paddingBottom: insets.bottom + 116,
          gap: SPACING.xxl,
        }}
        showsVerticalScrollIndicator={false}
      >
        {/* Month title */}
        <View style={styles.monthHeader}>
          <View style={styles.monthTitleRow}>
            <Display accessibilityRole="header">{monthTitle}</Display>
            <View style={styles.monthNav}>
              <Pressable
                onPress={() => setMonthOffset((m) => m - 1)}
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                style={({ pressed }) => [styles.monthBtn, { opacity: pressed ? 0.55 : 1 }]}
              >
                <ChevronLeft size={22} strokeWidth={1.9} color={colors.textSecondary} />
              </Pressable>
              <Pressable
                onPress={() => setMonthOffset((m) => m + 1)}
                accessibilityRole="button"
                accessibilityLabel="Next month"
                style={({ pressed }) => [styles.monthBtn, { opacity: pressed ? 0.55 : 1 }]}
              >
                <ChevronRight size={22} strokeWidth={1.9} color={colors.textSecondary} />
              </Pressable>
            </View>
          </View>

          {activeState === 'offline' ? (
            <Caption tone="secondary">
              Offline — showing what’s saved on this phone.
            </Caption>
          ) : null}

          {searchHeader}
        </View>

        {/* Calendar grid: past dinners only (15px rounded thumbnails) */}
        <View
          style={styles.calendarGrid}
          accessibilityLabel={`${monthTitle} dinners you cooked`}
        >
          {calendarCells.map((cell) => {
            if (cell.day === null) {
              return <View key={cell.key} style={styles.calendarCell} />;
            }

            if (cell.cook && cell.dish) {
              return (
                <Pressable
                  key={cell.key}
                  onPress={() => openAttempts(cell.dish!)}
                  accessibilityRole="button"
                  accessibilityLabel={`${monthTitle} ${cell.day}, cooked ${cell.dish.name}. View attempts.`}
                  style={({ pressed }) => [
                    styles.calendarCell,
                    { opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <TheStill
                    variant="thumb"
                    source={cell.cook.photoUrl ?? cell.dish.photoUrl}
                    dishName={cell.dish.name}
                    dominantHex={cell.dish.dominantHex}
                    style={styles.calendarThumb}
                  />
                </Pressable>
              );
            }

            return (
              <View key={cell.key} style={styles.calendarCell}>
                <Body tone="secondary" tabular style={styles.dayNumber}>
                  {cell.day}
                </Body>
              </View>
            );
          })}
        </View>

        {/* You keep making */}
        <View style={styles.keepSection}>
          <View style={styles.keepHeader}>
            <Heading accessibilityRole="header">You keep making</Heading>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.keepRow}
          >
            {keepMakingDishes.map((dish) => {
              const isSelected = dish.preset === foodPresetId;
              return (
                <Pressable
                  key={dish.id}
                  onPress={() => openAttempts(dish)}
                  accessibilityRole="button"
                  accessibilityLabel={`${dish.name}, made ${dish.timesMade} times. Compare versions.`}
                  style={({ pressed }) => [
                    styles.keepTile,
                    { opacity: pressed ? 0.76 : 1 },
                  ]}
                >
                  <TheStill
                    variant="card"
                    source={dish.photoUrl}
                    dishName={dish.name}
                    dominantHex={dish.dominantHex}
                    style={styles.keepPhoto}
                  />
                  <View style={styles.keepMeta}>
                    <Body weight="semibold" numberOfLines={1}>
                      {dish.name}
                    </Body>
                    <Caption tone={isSelected ? 'butter' : 'secondary'}>
                      {dish.timesMade} {dish.timesMade === 1 ? 'time' : 'times'}
                    </Caption>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {/* Direct link to After dinner preview & side-by-side attempts */}
        <View style={styles.quickLinks}>
          <ListRow
            variant="navigation"
            label="Compare Roast chicken attempts"
            subtitle="See what changed between v1 and v2"
            onPress={() => router.push('/attempts/dish-roast-chicken')}
          />
          <ListRow
            variant="navigation"
            label="After-dinner check-in"
            subtitle="Try the 10-second feedback flow"
            onPress={() => router.push('/after-dinner/cook-dec-20')}
          />
        </View>
      </ScrollView>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  monthHeader: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.sm,
  },
  monthTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  monthNav: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  monthBtn: {
    width: SIZES.minTouchTarget,
    height: SIZES.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchTopWrap: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.md,
    paddingBottom: SPACING.sm,
  },
  searchHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: SIZES.minTouchTarget,
    gap: SPACING.sm,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 24,
    paddingVertical: SPACING.xs,
    minHeight: SIZES.minTouchTarget,
  },
  searchClearBtn: {
    width: SIZES.minTouchTarget,
    height: SIZES.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchListContent: {
    paddingHorizontal: SPACING.textMargin,
  },
  searchThumb: {
    width: 44,
    height: 44,
    borderRadius: RADII.calendarPhoto,
  },
  emptySearch: {
    paddingTop: SPACING.xxl,
    gap: SPACING.xs,
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: SPACING.controlMargin,
  },
  calendarCell: {
    width: `${100 / WEEKDAYS_COUNT}%`,
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 3,
  },
  calendarThumb: {
    width: '100%',
    height: '100%',
    borderRadius: RADII.calendarPhoto,
  },
  dayNumber: {
    fontSize: 17,
    lineHeight: 22,
  },
  keepSection: {
    gap: SPACING.md,
  },
  keepHeader: {
    paddingHorizontal: SPACING.textMargin,
  },
  keepRow: {
    paddingHorizontal: SPACING.controlMargin,
    gap: SPACING.md,
  },
  keepTile: {
    width: 176,
    gap: SPACING.sm,
  },
  keepPhoto: {
    width: 176,
    height: 176,
    aspectRatio: 1,
    borderRadius: 28,
  },
  keepMeta: {
    paddingHorizontal: 4,
    gap: 2,
  },
  quickLinks: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.xs,
  },
});
