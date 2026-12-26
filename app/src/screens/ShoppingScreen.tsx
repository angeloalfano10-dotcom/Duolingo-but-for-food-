import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ImageSource } from 'expo-image';
import { Share as ShareIcon } from 'lucide-react-native';
import {
  Body,
  Caption,
  DinnerBackdrop,
  Display,
  IconCircleButton,
  ListRow,
  SPACING,
  useDinnerTheme,
} from '@/ui';
import {
  formatProbablyHaveNote,
  formatShoppingShareText,
  groupItemsByAisle,
  PREVIEW_HOUSEHOLD_NOTE,
  PREVIEW_SHOPPING_ITEMS,
} from './list-table/previewData';
import { QuickAddRow } from './list-table/QuickAddRow';
import { StateView } from './list-table/StateView';
import { UndoBar } from './list-table/UndoBar';
import type { ListItem, ScreenState } from './list-table/types';

export interface ShoppingScreenProps {
  /** Optional blurred dish photo source behind the list */
  photoSource?: ImageSource | string | number | null;
  /** Optional initial items override (defaults to preview data) */
  initialItems?: readonly ListItem[];
  /** Optional household sync line (e.g. "Sam's already got the tomatoes.") */
  householdNote?: string | null;
  /** Optional initial screen state for preview/testing */
  initialState?: ScreenState;
  /** Optional callback for retrying when in error state */
  onRetry?: () => void;
}

interface LastTickUndo {
  id: string;
  name: string;
  previousTicked: boolean;
}

const UNDO_TIMEOUT_MS = 4500;

/**
 * S9 — Shopping list (BRAND.md v4.2, design/screens/list.png).
 *
 * - Blurred food-photo DinnerBackdrop
 * - Card-free, divider-free checkable ListRows grouped smoothly by aisle
 * - Right-aligned tabular amounts, butter #FFD257 ticks
 * - Subtle transient Undo bar for wrong ticks
 * - Quick add item row for one-handed use
 * - Native iOS Share.share trigger
 */
export function ShoppingScreen({
  photoSource = null,
  initialItems = PREVIEW_SHOPPING_ITEMS,
  householdNote = PREVIEW_HOUSEHOLD_NOTE,
  initialState = 'ready',
  onRetry,
}: ShoppingScreenProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useDinnerTheme();

  const [items, setItems] = useState<ListItem[]>(() => [...initialItems]);
  const [screenState, setScreenState] = useState<ScreenState>(initialState);
  const [undoInfo, setUndoInfo] = useState<LastTickUndo | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearUndoTimer = useCallback(() => {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearUndoTimer, [clearUndoTimer]);

  const effectiveState: ScreenState =
    screenState === 'ready' && items.length === 0 ? 'empty' : screenState;

  const { groups, probablyHaveItems } = useMemo(
    () => groupItemsByAisle(items),
    [items]
  );

  const probablyHaveNote = useMemo(
    () => formatProbablyHaveNote(probablyHaveItems),
    [probablyHaveItems]
  );

  const handleToggle = useCallback(
    (id: string) => {
      const target = items.find((item) => item.id === id);
      if (!target) return;

      const previousTicked = target.ticked;
      setItems((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, ticked: !item.ticked } : item
        )
      );

      clearUndoTimer();
      setUndoInfo({ id: target.id, name: target.name, previousTicked });
      undoTimerRef.current = setTimeout(() => {
        setUndoInfo(null);
        undoTimerRef.current = null;
      }, UNDO_TIMEOUT_MS);
    },
    [clearUndoTimer, items]
  );

  const handleUndo = useCallback(() => {
    if (!undoInfo) return;
    clearUndoTimer();
    const { id, previousTicked } = undoInfo;
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, ticked: previousTicked } : item
      )
    );
    setUndoInfo(null);
  }, [clearUndoTimer, undoInfo]);

  const handleQuickAdd = useCallback((name: string, amount: string) => {
    const newItem: ListItem = {
      id: `custom-${Date.now()}`,
      name,
      amount,
      aisle: 'Added',
      forDishes: [],
      probablyHave: false,
      ticked: false,
    };
    setItems((prev) => [newItem, ...prev]);
    setScreenState((prev) => (prev === 'empty' ? 'ready' : prev));
  }, []);

  const handleShare = useCallback(async () => {
    try {
      await Share.share({
        message: formatShoppingShareText(items),
      });
    } catch {
      // User dismissed or share sheet unavailable — stay calm and quiet
    }
  }, [items]);

  const handleRetry = useCallback(() => {
    if (onRetry) {
      onRetry();
      return;
    }
    setScreenState('ready');
  }, [onRetry]);

  const undoMessage = undoInfo
    ? undoInfo.previousTicked
      ? `Put ${undoInfo.name} back`
      : `Ticked off ${undoInfo.name}`
    : null;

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
              ) : null}
            </View>

            {effectiveState === 'offline' ? (
              <Body tone="secondary">
                You&apos;re offline. Ticks will sync when you&apos;re back.
              </Body>
            ) : householdNote && effectiveState === 'ready' ? (
              <Body tone="secondary">{householdNote}</Body>
            ) : null}
          </View>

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
            <View style={styles.emptySection}>
              <StateView
                mode="empty"
                title="Nothing to buy yet."
                body="Add a dish to Tonight or type something below."
              />
              <QuickAddRow onAdd={handleQuickAdd} placeholder="Add an item" />
            </View>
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
                    {group.items.map((item) => (
                      <ListRow
                        key={item.id}
                        variant="shopping"
                        label={item.name}
                        amount={item.amount || undefined}
                        checked={item.ticked}
                        onToggle={() => handleToggle(item.id)}
                      />
                    ))}
                  </View>
                ))}
              </View>

              <QuickAddRow onAdd={handleQuickAdd} />

              {probablyHaveNote ? (
                <Body tone="secondary" style={styles.footerNote}>
                  {probablyHaveNote}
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
  title: {
    flex: 1,
  },
  emptySection: {
    gap: SPACING.md,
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
    marginTop: SPACING.sm,
  },
});
