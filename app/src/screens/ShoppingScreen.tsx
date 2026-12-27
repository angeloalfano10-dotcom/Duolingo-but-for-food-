import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ImageSource } from 'expo-image';
import { RotateCcw, Share as ShareIcon } from 'lucide-react-native';
import { formatAmount, useButterthumb, type ShoppingItem } from '@/core';
import {
  Body,
  Caption,
  DinnerBackdrop,
  Display,
  IconCircleButton,
  ListRow,
  RADII,
  SIZES,
  SPACING,
  useDinnerTheme,
} from '@/ui';
import { QuickAddRow } from './list-table/QuickAddRow';
import { StateView } from './list-table/StateView';
import { UndoBar } from './list-table/UndoBar';
import type { ScreenState } from './list-table/types';

export interface ShoppingScreenProps {
  photoSource?: ImageSource | string | number | null;
  initialState?: ScreenState;
  onRetry?: () => void;
}

const UNDO_TIMEOUT_MS = 4500;

const AISLE_ORDER = [
  'Produce',
  'Veg & herbs',
  'Protein',
  'Fish & meat',
  'Dairy',
  'Pantry',
  'Cupboard',
  'Spice',
  'Other',
  'Added',
];

function groupByAisle(items: readonly ShoppingItem[]): {
  groups: Array<{ aisle: string; items: ShoppingItem[] }>;
  probablyHave: ShoppingItem[];
} {
  const map = new Map<string, ShoppingItem[]>();
  const probablyHave: ShoppingItem[] = [];

  for (const item of items) {
    if (item.probablyHave && !item.checked) {
      probablyHave.push(item);
    }
    const aisle = item.aisle || 'Other';
    const list = map.get(aisle) ?? [];
    list.push(item);
    map.set(aisle, list);
  }

  const orderedAisles = Array.from(map.keys()).sort((a, b) => {
    const ia = AISLE_ORDER.indexOf(a);
    const ib = AISLE_ORDER.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  return {
    groups: orderedAisles.map((aisle) => ({ aisle, items: map.get(aisle) ?? [] })),
    probablyHave,
  };
}

/**
 * Shopping — Shared live aisle list powered by useButterthumb().
 * - Real aisle grouping, one-tap check/uncheck with working Undo bar
 * - Quick-add row for custom items
 * - Repeat shop for a dish quick chips
 * - Clear checked items + native iOS Share.share
 */
export function ShoppingScreen({
  photoSource = null,
  initialState = 'ready',
  onRetry,
}: ShoppingScreenProps) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useDinnerTheme();
  const {
    shoppingItems,
    dishes,
    toggleShoppingItem,
    undoLastToggle,
    addShoppingItem,
    connected, status, refresh, pendingCount, pendingItemIds,
    pendingConflicts, resolveTickConflict,
    repeatShopForDish,
  } = useButterthumb();

  const [screenState, setScreenState] = useState<ScreenState>(initialState);
  const [undoMessage, setUndoMessage] = useState<string | null>(null);
  const [repeatNote, setRepeatNote] = useState<string | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeatTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = useCallback(() => {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    if (repeatTimerRef.current) {
      clearTimeout(repeatTimerRef.current);
      repeatTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const effectiveState: ScreenState =
    status.list === 'loading' ? 'loading' : status.list === 'error' ? 'error' : !connected && shoppingItems.length ? 'offline' : screenState === 'ready' && shoppingItems.length === 0 ? 'empty' : screenState;

  const { groups, probablyHave } = useMemo(
    () => groupByAisle(shoppingItems),
    [shoppingItems],
  );

  const checkedCount = useMemo(
    () => shoppingItems.filter((i) => i.checked).length,
    [shoppingItems],
  );

  const repeatDishes = useMemo(
    () => [...dishes].sort((a, b) => b.timesMade - a.timesMade).slice(0, 4),
    [dishes],
  );

  const handleToggle = useCallback(
    async (item: ShoppingItem) => {
      try { await toggleShoppingItem(item.id); } catch { Alert.alert("Item not changed", "Please try again after the list syncs."); return; }
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      setUndoMessage(
        item.checked ? `Put ${item.name} back` : `Ticked off ${item.name}`,
      );
      undoTimerRef.current = setTimeout(() => {
        setUndoMessage(null);
        undoTimerRef.current = null;
      }, UNDO_TIMEOUT_MS);
    },
    [toggleShoppingItem],
  );

  const handleUndo = useCallback(async () => {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    try { await undoLastToggle(); } catch { Alert.alert("Could not undo", "Check your list and try again."); return; }
    setUndoMessage(null);
  }, [undoLastToggle]);

  const handleQuickAdd = useCallback(
    async (name: string, amount: string) => {
      try { await addShoppingItem(name, amount); } catch { Alert.alert("Item not added", "Check your connection and try again."); return false; }
      setScreenState((prev) => (prev === 'empty' ? 'ready' : prev));
      return true;
    },
    [addShoppingItem],
  );

  const handleRepeatDish = useCallback(
    async (dishId: string, dishName: string) => {
      try { await repeatShopForDish(dishId); } catch { Alert.alert("Could not add recipe", "Connect to the internet and try again."); return; }
      setScreenState((prev) => (prev === 'empty' ? 'ready' : prev));
      if (repeatTimerRef.current) clearTimeout(repeatTimerRef.current);
      setRepeatNote(`Added ingredients for ${dishName}.`);
      repeatTimerRef.current = setTimeout(() => {
        setRepeatNote(null);
        repeatTimerRef.current = null;
      }, 3000);
    },
    [repeatShopForDish],
  );

  const handleShare = useCallback(async () => {
    const lines = groups.flatMap((g) => [
      g.aisle,
      ...g.items.map((item) => {
        const amt =
          item.amount ? ` (${item.amount})` : item.quantity !== null ? ` (${formatAmount(item.quantity, item.unit)})` : '';
        return `${item.checked ? '[x]' : '[ ]'} ${item.name}${amt}`;
      }),
      '',
    ]);
    try {
      await Share.share({ message: lines.join('\n').trim() });
    } catch {
      // User dismissed or share unavailable
    }
  }, [groups]);

  const handleRetry = useCallback(() => {
    if (onRetry) {
      onRetry();
      return;
    }
    void refresh();
    setScreenState('ready');
  }, [onRetry, refresh]);

  const handleResolveConflict = useCallback(async (id: string, resolution: 'use-server' | 'retry') => {
    try {
      await resolveTickConflict(id, resolution);
    } catch {
      Alert.alert('Could not resolve this tick', 'Connect to the internet and try again.');
    }
  }, [resolveTickConflict]);

  return (
    <DinnerBackdrop photoSource={photoSource}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.flex}
          contentContainerStyle={{
            paddingTop: insets.top + SPACING.xl,
            paddingBottom: insets.bottom + 148,
            paddingHorizontal: SPACING.textMargin,
            gap: SPACING.xl,
          }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            {pendingCount > 0 ? <Caption tone="secondary">{pendingCount} change(s) waiting to sync</Caption> : null}
            <View style={styles.titleRow}>
              <Display style={styles.title}>Shopping</Display>
              {effectiveState === 'ready' || effectiveState === 'offline' ? (
                <View style={styles.headerActions}>

                  <IconCircleButton
                    size={44}
                    variant="glass"
                    accessibilityLabel="Share shopping list"
                    onPress={() => {
                      void handleShare();
                    }}
                    icon={
                      <ShareIcon
                        size={19}
                        strokeWidth={1.9}
                        color={colors.textPrimary}
                      />
                    }
                  />
                </View>
              ) : null}
            </View>

            {effectiveState === 'offline' ? (
              <Body tone="secondary">
                You&apos;re offline. Ticks stay on this phone until you&apos;re back.
              </Body>
            ) : repeatNote ? (
              <Caption tone="butter">{repeatNote}</Caption>
            ) : null}
          </View>

          {pendingConflicts.length > 0 ? (
            <View style={styles.conflictBlock}>
              <Caption weight="semibold" tone="butter">
                {pendingConflicts.length === 1 ? 'One tick needs a decision' : 'Some ticks need a decision'}
              </Caption>
              {pendingConflicts.map((conflict) => {
                const item = shoppingItems.find((entry) => entry.id === conflict.itemId);
                return (
                  <View key={conflict.id} style={styles.conflictItem}>
                    <Body weight="semibold">{item?.name ?? 'Shopping item'}</Body>
                    <Caption tone="secondary">
                      {conflict.reason === 'rejected'
                        ? 'The server could not accept this change.'
                        : 'The list changed on another phone since this tick.'}
                    </Caption>
                    <View style={styles.conflictActions}>
                      <Pressable
                        onPress={() => { void handleResolveConflict(conflict.id, 'use-server'); }}
                        accessibilityRole="button"
                        accessibilityLabel={`Keep the server version for ${item?.name ?? 'this item'}`}
                        style={styles.conflictAction}
                      >
                        <Caption tone="butter" weight="semibold">Keep server version</Caption>
                      </Pressable>
                      {conflict.reason === 'conflict' ? (
                        <Pressable
                          onPress={() => { void handleResolveConflict(conflict.id, 'retry'); }}
                          accessibilityRole="button"
                          accessibilityLabel={`Try my tick again for ${item?.name ?? 'this item'}`}
                          style={styles.conflictAction}
                        >
                          <Caption tone="butter" weight="semibold">Try my tick again</Caption>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}

          <QuickAddRow onAdd={handleQuickAdd} placeholder="Add something to grab" />

          {repeatDishes.length > 0 ? (
            <View style={styles.repeatSection}>
              <Caption weight="semibold" tone="secondary">
                Repeat shop for a dish
              </Caption>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.repeatRow}
              >
                {repeatDishes.map((dish) => (
                  <Pressable
                    key={dish.id}
                    onPress={() => handleRepeatDish(dish.id, dish.name)}
                    accessibilityRole="button"
                    accessibilityLabel={`Add ${dish.name} ingredients to shopping list`}
                    style={({ pressed }) => [
                      styles.repeatChip,
                      {
                        backgroundColor: isDark
                          ? 'rgba(255, 255, 255, 0.14)'
                          : 'rgba(23, 22, 20, 0.08)',
                        opacity: pressed ? 0.72 : 1,
                      },
                    ]}
                  >
                    <RotateCcw size={14} strokeWidth={2} color={colors.textPrimary} />
                    <Caption weight="semibold">{dish.name}</Caption>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          ) : null}

          {effectiveState === 'loading' ? (
            <StateView
              mode="loading"
              title="Pulling together the list."
              body="Just checking what's needed for dinner."
            />
          ) : effectiveState === 'error' ? (
            <StateView
              mode="error"
              title="Couldn't load the list."
              body="Something went sideways. Give it another go."
              actionLabel="Try again"
              onAction={handleRetry}
            />
          ) : effectiveState === 'empty' ? (
            <StateView
              mode="empty"
              title="Nothing to buy yet."
              body="Add a dish above, or pick something from Tonight."
            />
          ) : (
            <>
              <View style={styles.groups}>
                {groups.map((group) => (
                  <View key={group.aisle} style={styles.group}>
                    <Caption
                      weight="semibold"
                      tone="secondary"
                      accessibilityRole="header"
                      style={styles.aisleHeader}
                    >
                      {group.aisle}
                    </Caption>
                    {group.items.map((item) => {
                      const amountText =
                        item.amount || (item.quantity !== null
                          ? formatAmount(item.quantity, item.unit)
                          : item.unit === 'to_taste'
                            ? 'to taste'
                            : undefined);
                      return (
                        <ListRow
                          key={item.id}
                          variant="shopping"
                          label={item.name}
                          subtitle={
                            pendingConflicts.some((conflict) => conflict.itemId === item.id)
                              ? 'Needs a decision above'
                              : pendingItemIds.has(item.id)
                                ? "Waiting to sync"
                                : item.tickedByName ? "Ticked by " + item.tickedByName : undefined
                          }
                          amount={amountText}
                          checked={item.checked}
                          disabled={pendingItemIds.has(item.id)}
                          onToggle={() => { void handleToggle(item); }}
                        />
                      );
                    })}
                  </View>
                ))}
              </View>

              {probablyHave.length > 0 ? (
                <Body tone="secondary" style={styles.footerNote}>
                  You probably have{' '}
                  {probablyHave
                    .slice(0, 3)
                    .map((i) => i.name.toLowerCase())
                    .join(', ')}
                  .
                </Body>
              ) : null}


            </>
          )}
        </ScrollView>

        <UndoBar
          message={undoMessage}
          onUndo={handleUndo}
          bottomOffset={insets.bottom + 92}
        />
      </KeyboardAvoidingView>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  header: {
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
  title: {
    flex: 1,
  },
  repeatSection: {
    gap: SPACING.xs,
  },
  repeatRow: {
    gap: SPACING.sm,
    paddingVertical: 2,
  },
  repeatChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: SIZES.minTouchTarget,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.pill,
  },
  groups: {
    gap: SPACING.lg,
  },
  group: {
    gap: 2,
  },
  aisleHeader: {
    marginBottom: SPACING.xs,
  },
  footerNote: {
    marginTop: SPACING.xs,
  },
  conflictBlock: {
    gap: SPACING.sm,
  },
  conflictItem: {
    gap: 2,
    paddingVertical: SPACING.xs,
  },
  conflictActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.lg,
  },
  conflictAction: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
  },
  clearButton: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
});
