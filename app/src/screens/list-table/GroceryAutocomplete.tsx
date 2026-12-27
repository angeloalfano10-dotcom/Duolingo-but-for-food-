import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Check, Plus } from 'lucide-react-native';
import {
  FONT_FAMILY,
  RADII,
  SIZES,
  SPACING,
  useDinnerTheme,
} from '@/ui';
import {
  buildCustomSuggestion,
  personalisedSuggestions,
  resolveCustomSelection,
  resolveSuggestionSelection,
  suggestGroceries,
  type CustomGrocerySuggestion,
  type ExistingShoppingItem,
  type ResolvedGrocerySelection,
} from '@/data/grocery/suggestions.ts';
import type { PersonalisationStore } from '@/data/grocery/personalisation.ts';
import { parseGroceryQuantity } from '@/data/grocery/quantity.ts';
import { clearGrocerySearchCache } from '@/data/grocery/search.ts';
import type { Aisle, GrocerySuggestion } from '@/data/grocery/types.ts';

export interface GroceryAutocompleteSelection extends ResolvedGrocerySelection {
  matchNames: string[];
  /** True when the selected row already exists in the list and was ticked. */
  wasTicked?: boolean;
}

export interface GroceryAutocompleteProps {
  existing: readonly ExistingShoppingItem[];
  personalisation: PersonalisationStore;
  onAdd: (selection: GroceryAutocompleteSelection) => void;
  placeholder?: string;
}

const CUSTOM_AISLE_CYCLE: Aisle[] = [
  'Veg & herbs', 'Fish & meat', 'Dairy', 'Bakery', 'Cupboard', 'Spice',
  'Frozen', 'Drinks', 'Household', 'Other',
];

function formatExistingNote(
  existing: GrocerySuggestion['existing'],
  quantityDisplay: string,
): string | undefined {
  if (!existing) return undefined;
  if (existing.checked) {
    return quantityDisplay
      ? `Ticked · add ${quantityDisplay} and put it back`
      : 'Ticked · tap to put back on the list';
  }
  if (existing.mergedAmount) {
    return `On list: ${existing.amount || '—'} → ${existing.mergedAmount}`;
  }
  return existing.amount ? `On list · ${existing.amount}` : 'Already on the list';
}

function highlightName(name: string, ranges: ReadonlyArray<[number, number]>, highlightColor: string) {
  if (!ranges || ranges.length === 0) return name;
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  for (const [start, end] of sorted) {
    if (start > cursor) parts.push(name.slice(cursor, start));
    if (start >= cursor && end > start) {
      parts.push(
        <Text key={`h-${start}`} style={{ fontFamily: FONT_FAMILY.semibold, color: highlightColor }}>
          {name.slice(start, end)}
        </Text>,
      );
      cursor = end;
    }
  }
  if (cursor < name.length) parts.push(name.slice(cursor));
  return parts;
}

/**
 * Smart grocery search and add bar for the To Buy / Shopping screen.
 * Suggestions are computed locally from the bundled catalogue; tapping a row immediately
 * adds it through the parent's shopping-list action, clears the field and keeps the
 * keyboard open for the next item.
 */
export function GroceryAutocomplete({
  existing,
  personalisation,
  onAdd,
  placeholder = 'Add something',
}: GroceryAutocompleteProps) {
  const { colors } = useDinnerTheme();
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(
    null as unknown as React.ComponentRef<typeof TextInput>,
  );
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [customAisle, setCustomAisle] = useState<Aisle | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  const trimmedQuery = query.trim();

  const customCategories = useMemo(
    () => ({ ...personalisation.customCategories() }),
    [personalisation],
  );

  const { suggestions, custom, parsed, error } = useMemo(() => {
    try {
      const parsedQuery = parseGroceryQuantity(trimmedQuery);
      if (trimmedQuery.length === 0) {
        return {
          suggestions: personalisedSuggestions({ existing, personalisation, limit: 6 }),
          custom: null as CustomGrocerySuggestion | null,
          parsed: parsedQuery,
          error: false,
        };
      }
      const results = suggestGroceries({
        query: trimmedQuery,
        existing,
        personalisation,
        limit: 8,
      });
      const top = results[0];
      const showCustom = results.length === 0
        || !top
        || top.match === 'fuzzy'
        || top.match === 'partial'
        || parsedQuery.query.trim().length === 0;
      const customRow = showCustom
        ? buildCustomSuggestion(trimmedQuery, existing, {
          customCategories,
          ...(customAisle ? { aisleOverride: customAisle } : {}),
        })
        : null;
      return { suggestions: results, custom: customRow, parsed: parsedQuery, error: false };
      // retryKey forces recomputation after the user taps "Try again".
      // eslint-disable-next-line react-hooks/exhaustive-deps
    } catch {
      return {
        suggestions: [] as GrocerySuggestion[],
        custom: null as CustomGrocerySuggestion | null,
        parsed: parseGroceryQuantity(trimmedQuery),
        error: true,
      };
    }
  }, [trimmedQuery, existing, personalisation, customCategories, customAisle, retryKey]);

  const showPanel = trimmedQuery.length > 0 || focused;
  const visibleSuggestions = focused || trimmedQuery.length > 0
    ? suggestions
    : suggestions.slice(0, 4);
  const rowCount = visibleSuggestions.length + (custom ? 1 : 0);

  const clearFieldAndKeepKeyboard = useCallback(() => {
    setQuery('');
    setCustomAisle(null);
    setSelectedIndex(0);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }, []);

  const handleSelectSuggestion = useCallback((suggestion: GrocerySuggestion) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    const selection = resolveSuggestionSelection(suggestion, existing);
    const matchNames = [
      suggestion.item.name,
      suggestion.item.singular,
      suggestion.item.plural,
      ...suggestion.item.aliases,
      ...(selection.existing ? [selection.existing.name] : []),
    ].filter((name, index, list) => Boolean(name) && list.indexOf(name) === index);
    onAdd({
      ...selection,
      matchNames,
      wasTicked: Boolean(suggestion.existing?.checked),
    });
    clearFieldAndKeepKeyboard();
  }, [clearFieldAndKeepKeyboard, existing, onAdd]);

  const handleSelectCustom = useCallback((customSuggestion: CustomGrocerySuggestion) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    const selection = resolveCustomSelection(customSuggestion);
    const matchNames = [customSuggestion.name, ...(customSuggestion.existing ? [customSuggestion.existing.name] : [])];
    if (customAisle) personalisation.setCustomCategory(customSuggestion.name, customAisle);
    onAdd({ ...selection, matchNames, wasTicked: Boolean(customSuggestion.existing?.checked) });
    clearFieldAndKeepKeyboard();
  }, [clearFieldAndKeepKeyboard, customAisle, onAdd, personalisation]);

  const handleSubmit = useCallback(() => {
    const index = selectedIndex;
    if (index < visibleSuggestions.length) {
      const suggestion = visibleSuggestions[index];
      if (suggestion) handleSelectSuggestion(suggestion);
      return;
    }
    if (custom) handleSelectCustom(custom);
  }, [custom, handleSelectCustom, handleSelectSuggestion, selectedIndex, visibleSuggestions]);

  const handleKeyPress = useCallback((event: { nativeEvent: { key: string } }) => {
    const key = event.nativeEvent.key;
    if (key === 'ArrowDown') {
      setSelectedIndex((prev) => (rowCount === 0 ? 0 : (prev + 1) % rowCount));
    } else if (key === 'ArrowUp') {
      setSelectedIndex((prev) => (rowCount === 0 ? 0 : (prev - 1 + rowCount) % rowCount));
    } else if (key === 'Enter') {
      handleSubmit();
    }
  }, [handleSubmit, rowCount]);

  const handleAisleOverride = useCallback(() => {
    if (!custom) return;
    const current = customAisle ?? custom.aisle;
    const index = CUSTOM_AISLE_CYCLE.indexOf(current);
    const next = CUSTOM_AISLE_CYCLE[(index + 1) % CUSTOM_AISLE_CYCLE.length] ?? 'Cupboard';
    setCustomAisle(next);
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
  }, [custom, customAisle]);

  const handleRetry = useCallback(() => {
    clearGrocerySearchCache();
    setRetryKey((value) => value + 1);
  }, []);

  const hasQueryText = parsed.query.trim().length > 0;

  return (
    <View>
      <View style={styles.field}>
        <View style={styles.row}>
          <Pressable
            onPress={handleSubmit}
            disabled={rowCount === 0}
            accessibilityRole="button"
            accessibilityLabel={visibleSuggestions[0] ? `Add ${visibleSuggestions[0].item.name}` : 'Add item'}
            accessibilityState={{ disabled: rowCount === 0 }}
            style={({ pressed }) => [
              styles.addCircle,
              {
                borderColor: rowCount > 0 ? colors.checkboxCheckedBg : colors.checkboxBorder,
                backgroundColor: rowCount > 0 ? colors.checkboxCheckedBg : 'transparent',
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <Plus
              size={15}
              strokeWidth={2.2}
              color={rowCount > 0 ? colors.checkboxCheckmark : colors.textSecondary}
            />
          </Pressable>

          <TextInput
            ref={inputRef}
            value={query}
            onChangeText={(text) => {
              setQuery(text);
              setSelectedIndex(0);
              setCustomAisle(null);
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onSubmitEditing={handleSubmit}
            onKeyPress={handleKeyPress}
            placeholder={placeholder}
            placeholderTextColor={colors.textSecondary}
            returnKeyType="done"
            autoCorrect={false}
            autoCapitalize="none"
            clearButtonMode="while-editing"
            allowFontScaling
            accessibilityLabel="Search groceries to add"
            accessibilityHint="Type a few letters or a quantity and item, then tap a suggestion to add it"
            style={[styles.input, { color: colors.textPrimary }]}
          />
        </View>
      </View>

      {!showPanel && !error && suggestions.length > 0 ? (
        <View style={styles.beforeTyping}>
          <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
            Suggested for your kitchen
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.chipRow}
          >
            {suggestions.slice(0, 4).map((suggestion) => {
              const existingNote = formatExistingNote(suggestion.existing, '');
              return (
                <Pressable
                  key={`chip-${suggestion.item.id}`}
                  onPress={() => handleSelectSuggestion(suggestion)}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${suggestion.item.name}${existingNote ? `, ${existingNote}` : ''}`}
                  style={({ pressed }) => [
                    styles.chip,
                    {
                      backgroundColor: colors.glassFill,
                      borderColor: colors.glassBorder,
                      opacity: pressed ? 0.68 : 1,
                    },
                  ]}
                >
                  <Plus size={13} strokeWidth={2.2} color={colors.textPrimary} />
                  <Text
                    numberOfLines={1}
                    style={[styles.chipText, { color: colors.textPrimary }]}
                  >
                    {suggestion.item.name}
                  </Text>
                  {suggestion.existing ? (
                    <Check size={12} strokeWidth={2.2} color={colors.changedAmount} />
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {showPanel ? (
        <View style={styles.panel} accessibilityLiveRegion="polite">
          {error ? (
            <Pressable onPress={handleRetry} accessibilityRole="button" style={styles.stateRow}>
              <Text style={[styles.secondary, { color: colors.textSecondary }]}>
                Couldn&apos;t search the catalogue. Tap to try again.
              </Text>
            </Pressable>
          ) : null}

          {!error && visibleSuggestions.length > 0 ? (
            <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
              {trimmedQuery.length === 0 ? 'Suggested for your kitchen' : 'Matches'}
            </Text>
          ) : null}

          {!error ? visibleSuggestions.map((suggestion, index) => {
            const hasAmount = suggestion.quantity !== null;
            const secondaryBits: string[] = [suggestion.item.aisle];
            const existingNote = formatExistingNote(suggestion.existing, suggestion.quantityDisplay);
            if (existingNote) secondaryBits.push(existingNote);
            else if (hasAmount) secondaryBits.push(suggestion.quantityDisplay);
            const alreadyActive = Boolean(
              suggestion.existing && !suggestion.existing.checked && suggestion.quantity === null,
            );
            const selected = selectedIndex === index;
            return (
              <Pressable
                key={suggestion.item.id}
                onPress={() => handleSelectSuggestion(suggestion)}
                accessibilityRole="button"
                accessibilityLabel={`Add ${suggestion.item.name}${hasAmount ? `, ${suggestion.quantityDisplay}` : ''}, ${secondaryBits.join(', ')}`}
                style={({ pressed }) => [
                  styles.suggestionRow,
                  selected ? { backgroundColor: colors.glassFill } : null,
                  { opacity: pressed ? 0.68 : 1 },
                ]}
              >
                <View style={styles.suggestionText}>
                  <Text
                    allowFontScaling
                    numberOfLines={1}
                    style={[styles.primary, { color: colors.textPrimary }]}
                  >
                    {highlightName(suggestion.item.name, suggestion.highlights, colors.changedAmount)}
                  </Text>
                  <Text
                    allowFontScaling
                    numberOfLines={1}
                    style={[styles.secondary, { color: colors.textSecondary }]}
                  >
                    {secondaryBits.filter(Boolean).join(' · ')}
                  </Text>
                </View>
                {alreadyActive ? (
                  <View
                    style={[
                      styles.indicator,
                      { backgroundColor: colors.checkboxCheckedBg, borderColor: colors.checkboxCheckedBg },
                    ]}
                  >
                    <Check size={13} strokeWidth={2.4} color={colors.checkboxCheckmark} />
                  </View>
                ) : (
                  <View style={[styles.indicator, { borderColor: colors.checkboxBorder }]}>
                    <Plus size={13} strokeWidth={2.2} color={colors.textSecondary} />
                  </View>
                )}
              </Pressable>
            );
          }) : null}

          {!error && custom ? (
            <Pressable
              onPress={() => handleSelectCustom(custom)}
              accessibilityRole="button"
              accessibilityLabel={`Add custom item ${custom.name}${custom.quantityDisplay ? `, ${custom.quantityDisplay}` : ''}, goes to ${customAisle ?? custom.aisle}`}
              style={({ pressed }) => [
                styles.suggestionRow,
                selectedIndex === visibleSuggestions.length ? { backgroundColor: colors.glassFill } : null,
                { opacity: pressed ? 0.68 : 1 },
              ]}
            >
              <View style={styles.suggestionText}>
                <Text
                  allowFontScaling
                  numberOfLines={1}
                  style={[styles.primary, { color: colors.textPrimary }]}
                >
                  Add “{custom.name}”{custom.quantityDisplay ? ` · ${custom.quantityDisplay}` : ''}
                </Text>
                <View style={styles.customMetaRow}>
                  <Pressable
                    onPress={handleAisleOverride}
                    accessibilityRole="button"
                    accessibilityLabel={`Change section for ${custom.name}. Currently ${customAisle ?? custom.aisle}`}
                    hitSlop={10}
                    style={styles.aisleChip}
                  >
                    <Text style={[styles.secondary, { color: colors.changedAmount }]}>
                      {customAisle ?? custom.aisle} · change
                    </Text>
                  </Pressable>
                  <Text style={[styles.secondary, { color: colors.textSecondary }]}> · Custom item</Text>
                  {custom.existing ? (
                    <Text
                      numberOfLines={1}
                      style={[styles.secondary, styles.customExisting, { color: colors.textSecondary }]}
                    >
                      {formatExistingNote({
                        id: custom.existing.id,
                        name: custom.existing.name,
                        amount: custom.existing.amount,
                        checked: custom.existing.checked,
                        ...(custom.existing.mergedAmount ? { mergedAmount: custom.existing.mergedAmount } : {}),
                      }, custom.quantityDisplay) ?? ''}
                    </Text>
                  ) : null}
                </View>
              </View>
              <View style={[styles.indicator, { borderColor: colors.checkboxBorder }]}>
                <Plus size={13} strokeWidth={2.2} color={colors.textSecondary} />
              </View>
            </Pressable>
          ) : null}

          {!error && trimmedQuery.length > 0 && visibleSuggestions.length === 0 && !custom && !hasQueryText ? (
            <Text style={[styles.secondary, styles.emptyText, { color: colors.textSecondary }]}>
              Add the item name too, like “2 kg potatoes”.
            </Text>
          ) : null}

          {!error && trimmedQuery.length > 0 && visibleSuggestions.length === 0 && custom && custom.quantityDisplay === '' ? (
            <Text style={[styles.secondary, styles.emptyText, { color: colors.textSecondary }]}>
              No catalogue match — add it as a custom item.
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    minHeight: 50,
    borderRadius: RADII.field,
    backgroundColor: 'rgba(255, 255, 255, 0.55)',
    paddingHorizontal: 15,
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 50,
  },
  addCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.md,
  },
  input: {
    flex: 1,
    minHeight: SIZES.minTouchTarget,
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 24,
    letterSpacing: -0.2,
    paddingVertical: SPACING.sm,
  },
  panel: {
    marginTop: 6,
    padding: 8,
    borderRadius: RADII.field,
    backgroundColor: 'rgba(255,255,255,0.78)',
    paddingBottom: SPACING.sm,
  },
  beforeTyping: {
    marginTop: 8,
    gap: SPACING.xs,
  },
  chipRow: {
    gap: SPACING.sm,
    paddingVertical: 2,
    paddingRight: SPACING.lg,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: SIZES.minTouchTarget,
    paddingHorizontal: 14,
    borderRadius: RADII.chip,
    maxWidth: 220,
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  chipText: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 15,
    lineHeight: 20,
    flexShrink: 1,
  },
  sectionLabel: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: 0.1,
    marginTop: SPACING.xs,
    marginBottom: SPACING.xs,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: SIZES.minTouchTarget + 6,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
  },
  suggestionText: {
    flex: 1,
    paddingRight: SPACING.md,
  },
  primary: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 24,
    letterSpacing: -0.18,
  },
  secondary: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 14,
    lineHeight: 19,
    letterSpacing: -0.05,
  },
  indicator: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  customMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    marginTop: 2,
  },
  aisleChip: {
    minHeight: 28,
    justifyContent: 'center',
  },
  customExisting: {
    flexShrink: 1,
  },
  stateRow: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
  },
  emptyText: {
    paddingVertical: SPACING.sm,
  },
});
