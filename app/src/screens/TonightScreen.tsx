import React from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Camera, Moon, Palette, Sun } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Body,
  BRAND_COLORS,
  BrandMark,
  Caption,
  DinnerBackdrop,
  Display,
  FOOD_ACCENT_LIST,
  IconCircleButton,
  PrimaryButton,
  SPACING,
  TheStill,
  Timer,
  useDinnerTheme,
} from '@/ui';

export function TonightScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, foodAccent, foodPresetId, setFoodPreset, isDark, toggleMode } = useDinnerTheme();

  return (
    <DinnerBackdrop>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{ paddingBottom: insets.bottom + 116 }}
        showsVerticalScrollIndicator={false}
      >
        <TheStill
          variant="full"
          dishName={foodAccent.name}
          dominantHex={foodAccent.dominantHex}
          style={styles.heroPhoto}
        >
          {/* Floating glass controls over the top edge */}
          <View style={[styles.topBar, { paddingTop: insets.top + SPACING.sm }]}>
            <BrandMark size={34} />

            <View style={styles.topActions}>
              <IconCircleButton
                size={46}
                variant="glass"
                accessibilityLabel={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                onPress={toggleMode}
                icon={
                  isDark ? (
                    <Sun size={19} strokeWidth={1.9} color={BRAND_COLORS.white} />
                  ) : (
                    <Moon size={19} strokeWidth={1.9} color={BRAND_COLORS.white} />
                  )
                }
              />
              <IconCircleButton
                size={46}
                variant="glass"
                accessibilityLabel="Open UI kit and design system"
                onPress={() => router.push('/design-system')}
                icon={<Palette size={19} strokeWidth={1.9} color={BRAND_COLORS.white} />}
              />
            </View>
          </View>
        </TheStill>

        <View style={styles.content}>
          <View style={styles.textBlock}>
            <Caption tone="secondary">Nearly there</Caption>
            <Display>{foodAccent.name}</Display>
            <Body tone="secondary">Good time to do the potatoes.</Body>
          </View>

          <View style={styles.timerBlock}>
            <Timer>26:40</Timer>
            <View style={[styles.progressTrack, { backgroundColor: colors.progressTrack }]}>
              <View style={[styles.progressFill, { backgroundColor: colors.progressFill, width: '64%' }]} />
            </View>
          </View>

          {/* One white main button per screen, 60 high, fully rounded */}
          <View style={styles.ctaRow}>
            <PrimaryButton
              label="Let's cook"
              onPress={() => router.push('/design-system')}
            />
            <IconCircleButton
              variant="glass"
              accessibilityLabel="Add dinner photo"
              onPress={() => router.push('/add-dish')}
              icon={<Camera size={22} strokeWidth={1.85} color={colors.textPrimary} />}
            />
          </View>

          {/* Plain text preset switcher — no cards, boxes, or dividers */}
          <View style={styles.presetRow}>
            {FOOD_ACCENT_LIST.map((preset) => {
              const active = preset.id === foodPresetId;
              return (
                <Pressable
                  key={preset.id}
                  onPress={() => setFoodPreset(preset.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Preview ${preset.name} backdrop`}
                  style={styles.presetButton}
                >
                  <Caption
                    weight={active ? 'semibold' : 'regular'}
                    tone={active ? 'butter' : 'secondary'}
                  >
                    {preset.name}
                  </Caption>
                </Pressable>
              );
            })}
          </View>
        </View>
      </ScrollView>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  heroPhoto: {
    height: 360,
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: SPACING.controlMargin,
    right: SPACING.controlMargin,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  content: {
    paddingTop: SPACING.xxl,
    gap: SPACING.xxl,
  },
  textBlock: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.xs,
  },
  timerBlock: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.sm,
  },
  progressTrack: {
    height: 3,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: 3,
    borderRadius: 2,
  },
  ctaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm + 2,
    paddingHorizontal: SPACING.controlMargin,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.lg,
    paddingHorizontal: SPACING.textMargin,
  },
  presetButton: {
    minHeight: 44,
    justifyContent: 'center',
  },
});
