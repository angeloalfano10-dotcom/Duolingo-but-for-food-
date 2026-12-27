import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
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
import { formatAmount, useButterthumb, type ShoppingItem, type SmartShoppingUndo } from '@/core';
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
import {
  GroceryAutocomplete,
  type GroceryAutocompleteSelection,
} from './list-table/GroceryAutocomplete';
import { StateView } from './list-table/StateView';
import { UndoBar } from './list-table/UndoBar';
import type { ScreenState } from './list-table/types';
import type { ListItem } from '../../../packages/shared/src/types.ts';
import { resolveCatalogueItem } from '@/data/grocery/catalogue.ts';
import { normalizeAisle } from '@/data/grocery/aisles.ts';
import { normalizeTerm } from '@/data/grocery/normalize.ts';
import { createPersonalisationStore } from '@/data/grocery/personalisation.ts';
import {
  combineAmountText,
  formatShoppingQuantity,
} from '@/data/grocery/quantity.ts';
import { getGroceryListPort, type SmartGroceryListPort } from '@/data/grocery/runtime-bridge.ts';
import type { ExistingShoppingItem } from '@/data/grocery/suggestions.ts';

export interface ShoppingScreenProps {
  photoSource?: ImageSource | string | number | null;
  initialState?: ScreenState;
  onRetry?: () => void;
  /** Account/household scope for local personalisation; defaults to this device's local list. */
  actorId?: string;
  householdId?: string;
  /**
   * Real C8 backend list port created by createDataServiceGroceryPort(data). When omitted,
   * the screen uses getGroceryListPort() if Angelo's wiring called setGroceryDataService, and
   * otherwise the existing local ButterthumbProvider store.
   */
  groceryPort?: SmartGroceryListPort | null;
}

function listItemToShoppingItem(
  item: ListItem,
  customCategories?: Record<string, string>,
): ShoppingItem {
  return {
    id: item.id,
    name: item.name,
    quantity: null,
    unit: 'piece',
    ...(item.amount ? { amountText: item.amount } : {}),
    aisle: normalizeAisle(item.aisle, item.name, customCategories),
    checked: item.ticked,
    probablyHave: item.probablyHave,
  };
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
  actorId = 'local',
  householdId = 'local',
  groceryPort,
}: ShoppingScreenProps) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useDinnerTheme();
  const {
    shoppingItems: localShoppingItems,
    dishes,
    toggleShoppingItem,
    undoLastToggle,
    addSmartShoppingItem,
    undoSmartShoppingAdd,
    clearCheckedShopping,
    repeatShopForDish,
  } = useButterthumb();

  const port = groceryPort ?? getGroceryListPort();
  const [portItems, setPortItems] = useState<ListItem[] | null>(null);
  const [portError, setPortError] = useState(false);
  const portRequestRef = useRef(0);

  const personalisation = useMemo(
    () => createPersonalisationStore({ actorId, householdId }),
    [actorId, householdId],
  );

  const [screenState, setScreenState] = useState<ScreenState>(initialState);
  const [undoMessage, setUndoMessage] = useState<string | null>(null);
  const [repeatNote, setRepeatNote] = useState<string | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeatTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastUndoRef = useRef<(() => void) | null>(null);

  const reloadPortList = useCallback(async () => {
    if (!port) return;
    const requestId = ++portRequestRef.current;
    try {
      const list = await port.list();
      if (requestId === portRequestRef.current) {
        setPortItems(list);
        setPortError(false);
      }
    } catch {
      if (requestId === portRequestRef.current) setPortError(true);
    }
  }, [port]);

  useEffect(() => {
    if (!port) {
      setPortItems(null);
      setPortError(false);
      return;
    }
    void reloadPortList();
    const unsubscribe = port.subscribe(() => {
      void reloadPortList();
    });
    return () => {
      portRequestRef.current += 1;
      unsubscribe();
    };
  }, [port, reloadPortList]);

  const shoppingItems = useMemo<ShoppingItem[]>(() => {
    if (!port) return localShoppingItems;
    const categories = personalisation.customCategories();
    return (portItems ?? []).map((item) => listItemToShoppingItem(item, categories));
  }, [localShoppingItems, personalisation, port, portItems]);

  const existingForSearch = useMemo<ExistingShoppingItem[]>(
    () => shoppingItems.map((item) => ({
      id: item.id,
      name: item.name,
      amount: item.amountText
        ?? (item.quantity !== null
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
      lastUndoRef.current = null;
    }, UNDO_TIMEOUT_MS);
  }, []);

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
    port && portError && portItems === null
      ? 'error'
      : port && portItems === null
        ? 'loading'
        : screenState === 'ready' && shoppingItems.length === 0 ? 'empty' : screenState;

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
    (item: ShoppingItem) => {
      const previousChecked = item.checked;
      if (port) {
        setPortItems((prev) => (prev ?? []).map((entry) => (
          entry.id === item.id ? { ...entry, ticked: !previousChecked } : entry
        )));
        lastUndoRef.current = () => {
          setPortItems((prev) => (prev ?? []).map((entry) => (
            entry.id === item.id ? { ...entry, ticked: previousChecked } : entry
          )));
          void port.tickItem(item.id, previousChecked).catch(() => {
            void reloadPortList();
          });
        };
        void port.tickItem(item.id, !previousChecked).catch(() => {
          setPortItems((prev) => (prev ?? []).map((entry) => (
            entry.id === item.id ? { ...entry, ticked: previousChecked } : entry
          )));
          setRepeatNote(`Couldn't update ${item.name}.`);
        });
      } else {
        toggleShoppingItem(item.id);
        lastUndoRef.current = () => undoLastToggle();
      }
      if (!previousChecked) {
        const resolved = resolveCatalogueItem(item.name);
        personalisation.recordChecked(
          resolved ? resolved.id : `custom:${normalizeTerm(item.name)}`,
        );
      }
      showUndo(previousChecked ? `Put ${item.name} back` : `Ticked off ${item.name}`);
    },
    [personalisation, port, reloadPortList, showUndo, toggleShoppingItem, undoLastToggle],
  );

  const handleUndo = useCallback(() => {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    const undo = lastUndoRef.current;
    lastUndoRef.current = null;
    undo?.();
    setUndoMessage(null);
  }, []);

  const handleClearChecked = useCallback(() => {
    if (port) {
      setPortItems((prev) => (prev ?? []).filter((entry) => !entry.ticked));
      return;
    }
    clearCheckedShopping();
  }, [clearCheckedShopping, port]);

  const handleSmartAdd = useCallback(
    (selection: GroceryAutocompleteSelection) => {
      const historyId = selection.itemId ?? `custom:${normalizeTerm(selection.name)}`;
      const announce = (itemName: string, mergedExisting: boolean, restoredChecked: boolean, changed: boolean) => {
        if (!changed) {
          showUndo(`Already on the list · ${itemName}`);
        } else if (restoredChecked && selection.quantity === null) {
          showUndo(`Put ${itemName} back on the list`);
        } else if (mergedExisting) {
          showUndo(
            selection.quantityDisplay
              ? `Added ${selection.quantityDisplay} to ${itemName}`
              : `Updated ${itemName}`,
          );
        } else {
          showUndo(
            selection.quantityDisplay
              ? `Added ${itemName} · ${selection.quantityDisplay}`
              : `Added ${itemName}`,
          );
        }
      };

      if (port) {
        const matchNames = new Set((selection.matchNames ?? []).map((name) => normalizeTerm(name)));
        const previous = (portItems ?? []).find((entry) =>
          (selection.existing?.id !== undefined && entry.id === selection.existing.id)
          || matchNames.has(normalizeTerm(entry.name)));
        if (previous && !previous.ticked && selection.quantity === null) {
          announce(previous.name, true, false, false);
          return;
        }
        const optimistic: ListItem = previous
          ? {
            ...previous,
            amount: selection.quantity !== null
              ? (combineAmountText(previous.amount, selection.quantity, selection.unit) ?? previous.amount)
              : previous.amount,
            ticked: false,
          }
          : {
            id: `pending:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`,
            name: selection.name,
            amount: selection.quantity !== null
              ? formatShoppingQuantity(selection.quantity, selection.unit)
              : '',
            aisle: selection.aisle,
            forDishes: [],
            probablyHave: false,
            ticked: false,
          };
        setScreenState((prev) => (prev === 'empty' ? 'ready' : prev));
        setPortItems((prev) => {
          const list = prev ?? [];
          if (previous) {
            return list.some((entry) => entry.id === previous.id)
              ? list.map((entry) => (entry.id === previous.id ? optimistic : entry))
              : [...list, optimistic];
          }
          return [...list, optimistic];
        });
        personalisation.recordAdd({ itemId: historyId, name: selection.name }, selection.quantity);
        announce(previous?.name ?? selection.name, Boolean(previous), Boolean(previous?.ticked), true);

        const addPromise = port.addItem({
          name: selection.name,
          quantity: selection.quantity,
          unit: selection.unit,
          aisle: selection.aisle,
          matchNames: selection.matchNames,
          existing: previous ?? null,
          estimated: selection.quantity === null,
        });
        const restoreOptimistic = () => {
          setPortItems((current) => {
            const list = current ?? [];
            if (previous) {
              return list.map((entry) => (entry.id === previous.id ? { ...previous } : entry));
            }
            return list.filter((entry) => entry.id !== optimistic.id);
          });
        };
        addPromise.then((result) => {
          setPortItems((current) => {
            const list = (current ?? []).filter((entry) =>
              entry.id !== optimistic.id && entry.id !== result.itemId
              && !(previous && entry.id === previous.id));
            return [...list, result.item];
          });
        }).catch(() => {
          restoreOptimistic();
          setRepeatNote(`Couldn't add ${selection.name}.`);
        });
        lastUndoRef.current = () => {
          void addPromise.then((result) => {
            setPortItems((current) => {
              const list = current ?? [];
              if (previous) {
                return list.some((entry) => entry.id === previous.id)
                  ? list.map((entry) => (entry.id === previous.id ? { ...previous } : entry))
                  : [...list, { ...previous }];
              }
              return list.filter((entry) => entry.id !== result.itemId && entry.id !== optimistic.id);
            });
            return port.undoItemAdd({
              itemId: result.itemId,
              addMutationId: result.mutationId,
              restoreTicked: Boolean(previous?.ticked),
              optimistic: previous ?? null,
            });
          }).catch(() => {
            void reloadPortList();
          });
        };
        return;
      }

      const result = addSmartShoppingItem({
        name: selection.name,
        quantity: selection.quantity,
        unit: selection.unit,
        aisle: selection.aisle,
        matchNames: selection.matchNames,
        probablyHave: false,
        estimated: selection.quantity === null,
      });
      personalisation.recordAdd({ itemId: historyId, name: selection.name }, selection.quantity);
      lastUndoRef.current = () => undoSmartShoppingAdd(result.undo);
      setScreenState((prev) => (prev === 'empty' ? 'ready' : prev));
      announce(
        result.item.name,
        result.undo.mergedExisting,
        result.undo.restoredChecked,
        result.undo.changed,
      );
    },
    [addSmartShoppingItem, personalisation, port, portItems, reloadPortList, showUndo, undoSmartShoppingAdd],
  );

  const handleRepeatDish = useCallback(
    (dishId: string, dishName: string) => {
      if (port) {
        setRepeatNote(`Adding ingredients for ${dishName}…`);
        void port.addDishToList(dishId)
          .then(() => reloadPortList())
          .then(() => {
            setScreenState((prev) => (prev === 'empty' ? 'ready' : prev));
            setRepeatNote(`Added ingredients for ${dishName}.`);
          })
          .catch(() => {
            setRepeatNote(`Couldn't add ${dishName} ingredients.`);
          });
        if (repeatTimerRef.current) clearTimeout(repeatTimerRef.current);
        repeatTimerRef.current = setTimeout(() => {
          setRepeatNote(null);
          repeatTimerRef.current = null;
        }, 3000);
        return;
      }
      repeatShopForDish(dishId);
      setScreenState((prev) => (prev === 'empty' ? 'ready' : prev));
      if (repeatTimerRef.current) clearTimeout(repeatTimerRef.current);
      setRepeatNote(`Added ingredients for ${dishName}.`);
      repeatTimerRef.current = setTimeout(() => {
        setRepeatNote(null);
        repeatTimerRef.current = null;
      }, 3000);
    },
    [port, reloadPortList, repeatShopForDish],
  );

  const handleShare = useCallback(async () => {
    const lines = groups.flatMap((g) => [
      g.aisle,
      ...g.items.map((item) => {
        const amt = item.amountText
          ?? (item.quantity !== null
            ? formatAmount(item.quantity, item.unit)
            : item.unit === 'to_taste' ? 'to taste' : '');
        return `${item.checked ? '[x]' : '[ ]'} ${item.name}${amt ? ` (${amt})` : ''}`;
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
    if (port) {
      void reloadPortList();
      return;
    }
    setScreenState('ready');
  }, [onRetry, port, reloadPortList]);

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
            <View style={styles.titleRow}>
              <Display style={styles.title}>Shopping</Display>
              {effectiveState === 'ready' || effectiveState === 'offline' ? (
                <View style={styles.headerActions}>
                  {checkedCount > 0 ? (
                    <IconCircleButton
                      size={44}
                      variant="glass"
                      accessibilityLabel={`Clear ${checkedCount} ticked items`}
                      onPress={handleClearChecked}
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
                      const amountText = item.amountText
                        ?? (item.quantity !== null
                          ? formatAmount(item.quantity, item.unit)
                          : item.unit === 'to_taste'
                            ? 'to taste'
                            : undefined);
                      return (
                        <ListRow
                          key={item.id}
                          variant="shopping"
                          label={item.name}
                          subtitle={item.fromDishName ? `For ${item.fromDishName}` : undefined}
                          amount={amountText}
                          checked={item.checked}
                          onToggle={() => handleToggle(item)}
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

              {checkedCount > 0 ? (
                <Pressable
                  onPress={handleClearChecked}
                  accessibilityRole="button"
                  accessibilityLabel={`Clear ${checkedCount} ticked items`}
                  style={styles.clearButton}
                >
                  <Caption tone="butter" weight="semibold">
                    Clear {checkedCount} ticked {checkedCount === 1 ? 'item' : 'items'}
                  </Caption>
                </Pressable>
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
  clearButton: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
});
