import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Search, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useButterthumb, type Dish } from '@/core';
import {
  Body,
  Caption,
  DinnerBackdrop,
  Display,
  Field,
  Heading,
  Plate,
} from '@/ui';

const KINDS: Array<{ label: string; words: string[] }> = [
  { label: 'All', words: [] },
  { label: 'Pasta', words: ['pasta', 'spaghetti', 'linguine', 'tagliatelle', 'lasagne', 'risotto', 'noodle'] },
  { label: 'Soup', words: ['soup', 'broth', 'chowder'] },
  { label: 'Chicken', words: ['chicken'] },
  { label: 'Fish', words: ['fish', 'salmon', 'cod', 'prawn', 'tuna', 'seabass', 'sea bass', 'crab', 'mussel'] },
  { label: 'Curry', words: ['curry', 'dal', 'masala', 'korma'] },
  { label: 'Salad', words: ['salad', 'slaw'] },
  { label: 'Bread', words: ['bread', 'loaf', 'focaccia', 'bun', 'roll', 'scone'] },
  { label: 'Sweet', words: ['cake', 'tart', 'pie', 'pudding', 'biscuit', 'cookie', 'brownie', 'mousse', 'ice cream', 'crumble', 'meringue'] },
];

const GOOD_TO_KNOW = [
  { title: 'Why onions go slowly', why: 'Gentle heat turns their sharpness into sweetness. Rush them and they scorch before that happens.' },
  { title: 'Why spices go in oil', why: 'Much of their flavour only dissolves in fat, so a minute in oil does more than boiling them.' },
  { title: 'Why you brown the meat', why: 'A dark crust is where the deep, savoury taste comes from. Crowd the pan and it steams instead.' },
];

function ingredientNames(dish: Dish, getVersion: ReturnType<typeof useButterthumb>['getVersion']): string[] {
  const version = getVersion(dish.currentVersionId);
  return version?.ingredients.map((item) => item.name) ?? [];
}

/**
 * Dishcovery, restored from 1.2: a searchable shelf of every dinner in the household,
 * a daily find, and rolling plate tiles.
 */
export function DiscoverScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { dishes, status, refresh, loadDish, getVersion } = useButterthumb();
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('All');

  const openDish = useCallback(
    (dish: Dish) => {
      router.push(`/dish/${dish.id}` as Href);
    },
    [router],
  );

  const pool = useMemo(() => {
    const words = search.trim().toLowerCase();
    const wanted = KINDS.find((entry) => entry.label === kind)?.words ?? [];
    return dishes.filter((dish) => {
      if (dish.deletedAt) return false;
      const names = ingredientNames(dish, getVersion);
      const nameMatch = !words || dish.name.toLowerCase().includes(words) || names.some((name) => name.toLowerCase().includes(words));
      if (!nameMatch) return false;
      if (wanted.length === 0) return true;
      const lowerName = dish.name.toLowerCase();
      return wanted.some((word) => lowerName.includes(word) || names.some((name) => name.toLowerCase().includes(word)));
    });
  }, [dishes, getVersion, kind, search]);

  const today = useMemo(() => {
    if (dishes.length === 0) return undefined;
    const dayNumber = Math.floor(Date.now() / 86_400_000);
    const top = [...dishes]
      .filter((dish) => !dish.deletedAt)
      .sort((a, b) => (b.timesMade - a.timesMade) || a.name.localeCompare(b.name));
    return top.length > 0 ? top[(dayNumber * 37) % top.length] : undefined;
  }, [dishes]);

  const ready = useMemo(
    () => [...dishes]
      .filter((dish) => !dish.deletedAt)
      .sort((a, b) => b.timesMade - a.timesMade)
      .slice(0, 8),
    [dishes],
  );

  const loading = status.catalog === 'loading' && dishes.length === 0;
  const failed = status.catalog === 'error' && dishes.length === 0;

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
            prompt={`Search ${dishes.length} dinners`}
            value={search}
            onChangeText={setSearch}
            returnKeyType="search"
            autoCorrect={false}
            accessibilityLabel="Search dinners"
            right={
              search.length > 0 ? (
                <Pressable
                  onPress={() => setSearch('')}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  hitSlop={8}
                >
                  <X size={18} strokeWidth={2} color="rgba(26,27,30,0.6)" />
                </Pressable>
              ) : null
            }
          />
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.kindRow}
        >
          {KINDS.map((entry) => {
            const active = kind === entry.label;
            return (
              <Pressable
                key={entry.label}
                onPress={() => setKind(entry.label)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={entry.label}
                style={({ pressed }) => [
                  styles.chip,
                  active ? styles.chipActive : styles.chipIdle,
                  { opacity: pressed ? 0.78 : 1 },
                ]}
              >
                <Body weight="semibold" tone={active ? 'paper' : 'primary'} style={styles.chipText}>
                  {entry.label}
                </Body>
              </Pressable>
            );
          })}
        </ScrollView>

        {loading ? (
          <View style={styles.stateWrap}>
            <Display>Opening the shelf…</Display>
            <Body tone="secondary">Pulling up your dinners.</Body>
          </View>
        ) : failed ? (
          <View style={styles.stateWrap}>
            <Display>Couldn't open the shelf</Display>
            <Body tone="secondary">Your saved dinners are safe. Try again in a moment.</Body>
            <Pressable onPress={() => { void refresh(); }} accessibilityRole="button" style={styles.retryButton}>
              <Body weight="semibold">Try again</Body>
            </Pressable>
          </View>
        ) : (
          <>
            {search.trim() === '' && kind === 'All' && today ? (
              <Pressable
                onPress={() => openDish(today)}
                accessibilityRole="button"
                accessibilityLabel={`Today's find, ${today.name}`}
                style={({ pressed }) => [styles.lead, { opacity: pressed ? 0.85 : 1 }]}
              >
                <Plate
                  dishName={today.name}
                  ingredients={ingredientNames(today, getVersion)}
                  photoSource={today.photoUrl ?? null}
                  size={300}
                  style={styles.leadPlate}
                />
                <Display style={styles.leadTitle}>{today.name}</Display>
                <Body tone="secondary" style={styles.leadDetail}>
                  Today's find. {today.minutes} min, {today.timesMade > 0 ? `made ${today.timesMade} ${today.timesMade === 1 ? 'time' : 'times'}` : 'not made yet'}.
                </Body>
              </Pressable>
            ) : null}

            {search.trim() === '' && kind === 'All' && ready.length > 0 ? (
              <View style={styles.rail}>
                <Heading style={styles.railTitle}>Ready with what you have</Heading>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.railRow}>
                  {ready.map((dish) => (
                    <Pressable
                      key={dish.id}
                      onPress={() => openDish(dish)}
                      accessibilityRole="button"
                      accessibilityLabel={`${dish.name}, ${dish.minutes} minutes`}
                      style={({ pressed }) => [styles.tile, { opacity: pressed ? 0.82 : 1 }]}
                    >
                      <Plate
                        dishName={dish.name}
                        ingredients={ingredientNames(dish, getVersion)}
                        photoSource={dish.photoUrl ?? null}
                        size={172}
                      />
                      <Body weight="semibold" style={styles.tileTitle} numberOfLines={2}>
                        {dish.name}
                      </Body>
                      <Caption tone="secondary">
                        {dish.timesMade > 0 ? `Made ${dish.timesMade} ${dish.timesMade === 1 ? 'time' : 'times'}` : `${dish.minutes} min`}
                      </Caption>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            ) : null}

            <View style={styles.shelfHeader}>
              <Heading>
                {search.trim() !== '' || kind !== 'All'
                  ? `${pool.length} ${pool.length === 1 ? 'dinner' : 'dinners'}`
                  : 'All dinners'}
              </Heading>
            </View>

            {pool.length === 0 ? (
              <View style={styles.emptyWrap}>
                <Body tone="secondary">
                  {search.trim() !== ''
                    ? 'Nothing by that name. Try one ingredient.'
                    : 'No dinners in this section yet.'}
                </Body>
              </View>
            ) : (
              <View style={styles.grid}>
                {pool.map((dish) => (
                  <Pressable
                    key={dish.id}
                    onPress={() => { void loadDish(dish.id).catch(() => undefined); openDish(dish); }}
                    accessibilityRole="button"
                    accessibilityLabel={`${dish.name}, ${dish.minutes} minutes`}
                    style={({ pressed }) => [styles.gridCard, { opacity: pressed ? 0.82 : 1 }]}
                  >
                    <Plate
                      dishName={dish.name}
                      ingredients={ingredientNames(dish, getVersion)}
                      photoSource={dish.photoUrl ?? null}
                      size={156}
                    />
                    <Body weight="semibold" style={styles.gridTitle} numberOfLines={2}>
                      {dish.name}
                    </Body>
                    <Caption tone="secondary" numberOfLines={1}>
                      {dish.minutes > 0 ? `${dish.minutes} min` : 'Dinner'}
                    </Caption>
                  </Pressable>
                ))}
              </View>
            )}

            {search.trim() === '' && kind === 'All' ? (
              <View style={styles.tips}>
                <Heading>Good to know</Heading>
                {GOOD_TO_KNOW.map((idea) => (
                  <View key={idea.title} style={styles.tip}>
                    <Body weight="semibold">{idea.title}</Body>
                    <Body tone="secondary">{idea.why}</Body>
                  </View>
                ))}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  searchWrap: {
    paddingHorizontal: 24,
  },
  kindRow: {
    paddingHorizontal: 24,
    paddingTop: 14,
    paddingBottom: 4,
    gap: 8,
    alignItems: 'center',
  },
  chip: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: '#1A1B1E',
  },
  chipIdle: {
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  chipText: {
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: -0.4,
  },
  stateWrap: {
    paddingHorizontal: 24,
    paddingTop: 40,
    gap: 10,
  },
  retryButton: {
    minHeight: 44,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  lead: {
    paddingHorizontal: 24,
    paddingTop: 18,
    alignItems: 'flex-start',
  },
  leadPlate: {
    alignSelf: 'center',
    marginBottom: 18,
  },
  leadTitle: {
    fontSize: 40,
    lineHeight: 43,
    letterSpacing: -1.8,
  },
  leadDetail: {
    marginTop: 6,
  },
  rail: {
    marginTop: 28,
  },
  railTitle: {
    paddingHorizontal: 24,
    marginBottom: 12,
  },
  railRow: {
    paddingHorizontal: 24,
    paddingVertical: 6,
    gap: 18,
    alignItems: 'flex-start',
  },
  tile: {
    width: 172,
    gap: 6,
  },
  tileTitle: {
    marginTop: 6,
    fontSize: 17,
    lineHeight: 21,
    letterSpacing: -0.5,
  },
  shelfHeader: {
    paddingHorizontal: 24,
    paddingTop: 30,
    paddingBottom: 4,
  },
  emptyWrap: {
    paddingHorizontal: 24,
    paddingVertical: 18,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 24,
    paddingTop: 14,
    columnGap: 16,
    rowGap: 24,
  },
  gridCard: {
    width: '47%',
    gap: 4,
  },
  gridTitle: {
    marginTop: 8,
    fontSize: 17,
    lineHeight: 21,
    letterSpacing: -0.5,
  },
  tips: {
    paddingHorizontal: 24,
    paddingTop: 34,
    gap: 10,
  },
  tip: {
    gap: 2,
    paddingVertical: 5,
  },
});
