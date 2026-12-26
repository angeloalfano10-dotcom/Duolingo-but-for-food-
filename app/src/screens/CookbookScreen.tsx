import React from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Body,
  Caption,
  DinnerBackdrop,
  Display,
  FOOD_ACCENT_LIST,
  SPACING,
  TheStill,
  useDinnerTheme,
} from '@/ui';

export function CookbookScreen() {
  const insets = useSafeAreaInsets();
  const { setFoodPreset, foodPresetId } = useDinnerTheme();

  return (
    <DinnerBackdrop>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{
          paddingTop: insets.top + SPACING.lg,
          paddingBottom: insets.bottom + 116,
          gap: SPACING.xxl,
        }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Caption tone="secondary">No photo yet uses butter</Caption>
          <Display>Cookbook</Display>
          <Body tone="secondary">Dinner gets better every time.</Body>
        </View>

        <View style={styles.grid}>
          {FOOD_ACCENT_LIST.map((preset) => (
            <Pressable
              key={preset.id}
              onPress={() => setFoodPreset(preset.id)}
              accessibilityRole="button"
              accessibilityLabel={`Select ${preset.name}`}
              style={styles.cardWrap}
            >
              <TheStill
                variant="card"
                dishName={preset.name}
                dominantHex={preset.dominantHex}
              />
              {preset.id === foodPresetId ? (
                <Caption tone="butter" weight="semibold" style={styles.activeHint}>
                  Selected mood
                </Caption>
              ) : null}
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  header: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.xs,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.md,
    paddingHorizontal: SPACING.controlMargin,
  },
  cardWrap: {
    width: '47%',
    flexGrow: 1,
    gap: SPACING.xs,
  },
  activeHint: {
    paddingHorizontal: 4,
  },
});
