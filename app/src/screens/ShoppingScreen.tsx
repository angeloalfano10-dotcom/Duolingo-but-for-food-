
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
import { RotateCcw, Share as ShareIcon, Trash2 } from 'lucide-react-native';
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
import { GroceryAutocomplete, type GroceryAutocompleteSelection } from './list-table/GroceryAutocomplete';
import { createPersonalisationStore } from '@/data/grocery/personalisation.ts';
import { normalizeTerm } from '@/data/grocery/normalize.ts';
import { getGroceryDataService, getGroceryListPort, type SmartGroceryListPort } from '@/data/grocery/runtime-bridge.ts';
import type { ExistingShoppingItem } from '@/data/grocery/suggestions.ts';
import type { ListItem } from '../../../packages/shared/src/types.ts';
import { StateView } from './list-table/StateView';
import { UndoBar } from './list-table/UndoBar';
import type { ScreenState } from './list-table/types';

export interface ShoppingScreenProps {
  photoSource?: ImageSource | string | number | null;
  initialState?: ScreenState;
  onRetry?: () => void;
  /** Account/household scope for local personalisation; defaults to the active DataService scope. */
  actorId?: string;
  householdId?: string;
  /** DataService-backed grocery port; defaults to the globally wired port after sign-in. */
  groceryPort?: SmartGroceryListPort | null;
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
  actorId,
  householdId,
  groceryPort,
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
    repeatShopForDish, clearCheckedShopping,
  } = useButterthumb();

  const [screenState, setScreenState] = useState<ScreenState>(initialState);
  const [undoMessage, setUndoMessage] = useState<string | null>(null);
  const [repeatNote, setRepeatNote] = useState<string | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeatTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const port = groceryPort ?? getGroceryListPort();
  const activeData = getGroceryDataService();
  const personalisation = useMemo(
    () => createPersonalisationStore({
      actorId: actorId ?? activeData?.user.actorId ?? 'local',
      householdId: householdId ?? activeData?.household.id ?? 'local',
    }),
    [actorId, activeData, householdId],
  );
  const smartUndoRef = useRef<(() => void | Promise<void>) | null>(null);

  const clearTimers = useCallback(() => {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    smartUndoRef.current = null;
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

  const existingForSearch = useMemo<ExistingShoppingItem[]>(
    () => shoppingItems.map((item) => ({
      id: item.id,
      name: item.name,
      amount: item.amount ?? (item.quantity !== null
        ? formatAmount(item.quantity, item.unit)
        : item.unit === 'to_taste' ? 'to taste' : ''),
      aisle: item.aisle,
      checked: item.checked,
      ...(item.probablyHave !== undefined ? { probablyHave: item.probablyHave } : {}),
    })),
    [shoppingItems],
  );

  const showUndo = useCallback((message: string) => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoMessage(message);
    undoTimerRef.current = setTimeout(() => {
      setUndoMessage(null);
      undoTimerRef.current = null;
      smartUndoRef.current = null;
    }, UNDO_TIMEOUT_MS);
  }, []);

  const handleToggle = useCallback(
    async (item: ShoppingItem) => {
      try { await toggleShoppingItem(item.id); } catch { Alert.alert('Item not changed', 'Please try again after the list syncs.'); return; }
      smartUndoRef.current = null;
      showUndo(item.checked ? 'Put ' + item.name + ' back' : 'Ticked off ' + item.name);
    },
    [showUndo, toggleShoppingItem],
  );

  const handleUndo = useCallback(async () => {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    const smart = smartUndoRef.current;
    smartUndoRef.current = null;
    setUndoMessage(null);
    if (smart) {
      try { await smart(); } catch { Alert.alert('Could not undo', 'Check your list and try again.'); }
      return;
    }
    try { await undoLastToggle(); } catch { Alert.alert('Could not undo', 'Check your list and try again.'); }
  }, [undoLastToggle]);

  const handleSmartAdd = useCallback(
    (selection: GroceryAutocompleteSelection) => {
      const historyId = selection.itemId ?? 'custom:' + normalizeTerm(selection.name);
      const announce = (itemName: string, mergedExisting: boolean, restoredChecked: boolean, changed: boolean) => {
        if (!changed) showUndo('Already on the list · ' + itemName);
        else if (restoredChecked && selection.quantity === null) showUndo('Put ' + itemName + ' back on the list');
        else if (mergedExisting) showUndo(selection.quantityDisplay ? 'Added ' + selection.quantityDisplay + ' to ' + itemName : 'Updated ' + itemName);
        else showUndo(selection.quantityDisplay ? 'Added ' + itemName + ' · ' + selection.quantityDisplay : 'Added ' + itemName);
      };
      personalisation.recordAdd({ itemId: historyId, name: selection.name }, selection.quantity);
      setScreenState((prev) => (prev === 'empty' ? 'ready' : prev));
      if (port) {
        const existingItem = selection.existing?.id
          ? shoppingItems.find((item) => item.id === selection.existing!.id)
          : undefined;
        if (existingItem && !existingItem.checked && selection.quantity === null) {
          announce(existingItem.name, true, false, false);
          return;
        }
        const existing: ListItem | null = existingItem ? {
          id: existingItem.id,
          name: existingItem.name,
          amount: existingItem.amount ?? (existingItem.quantity !== null
            ? formatAmount(existingItem.quantity, existingItem.unit) : ''),
          aisle: existingItem.aisle,
          forDishes: existingItem.fromDishId ? [existingItem.fromDishId] : [],
          probablyHave: existingItem.probablyHave === true,
          ticked: existingItem.checked,
          ...(existingItem.tickedByName ? { tickedByName: existingItem.tickedByName } : {}),
        } : null;
        announce(existingItem?.name ?? selection.name, Boolean(existingItem), Boolean(existingItem?.checked), true);
        const addPromise = port.addItem({
          name: selection.name,
          quantity: selection.quantity,
          unit: selection.unit,
          aisle: selection.aisle,
          matchNames: selection.matchNames,
          existing,
          estimated: selection.quantity === null,
        });
        smartUndoRef.current = () => addPromise.then(async (result) => {
          await port.undoItemAdd({
            itemId: result.itemId,
            addMutationId: result.mutationId,
            restoreTicked: Boolean(existingItem?.checked),
            optimistic: result.previous,
          });
          await refresh();
        });
        addPromise.then(() => refresh()).catch(() => {
          Alert.alert('Item not added', 'Check your connection and try again.');
        });
        return;
      }
      const fallbackAmount = selection.quantity !== null ? selection.quantityDisplay : '';
      smartUndoRef.current = () => undefined;
      announce(selection.name, Boolean(selection.existing), Boolean(selection.existing?.checked), true);
      void addShoppingItem(selection.name, fallbackAmount).then(() => refresh()).catch(() => {
        smartUndoRef.current = null;
        Alert.alert('Item not added', 'Check your connection and try again.');
      });
    },
    [addShoppingItem, personalisation, port, refresh, showUndo, shoppingItems],
  );

  const handleClearChecked = useCallback(() => {
    const count = checkedCount;
    Alert.alert(
      'Clear ticked items?',
      'Remove ' + count + ' ticked ' + (count === 1 ? 'item' : 'items') + ' from the shared list?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear', style: 'destructive', onPress: () => {
            void (async () => {
              try {
                await clearCheckedShopping();
                smartUndoRef.current = null;
                setUndoMessage(null);
              } catch (error) {
                Alert.alert('Could not clear ticked items', error instanceof Error && error.message ? error.message : 'Check your connection and try again.');
              }
            })();
          },
        },
      ],
    );
  }, [checkedCount, clearCheckedShopping]);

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

                  {checkedCount > 0 ? (
                    <IconCircleButton
                      size={44}
                      variant="glass"
                      accessibilityLabel={'Clear ' + checkedCount + ' ticked items'}
                      onPress={() => { void handleClearChecked(); }}
                      icon={
                        <Trash2
                          size={18}
                          strokeWidth={1.9}
                          color={colors.textPrimary}
                        />
                      }
                    />
                  ) : null}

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

          <GroceryAutocomplete
            existing={existingForSearch}
            personalisation={personalisation}
            onAdd={handleSmartAdd}
          />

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
