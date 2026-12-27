import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Minus, Plus } from 'lucide-react-native';
import { triggerHaptic } from './motion';
import { useDinnerTheme } from './ThemeProvider';
import { BRAND_COLORS, FONT_FAMILY, RADII, SIZES, SPACING } from './tokens';

export type UnitSystem = 'metric' | 'cups';

export interface ScalePreset {
  label: string;
  multiplier: number;
}

export const DEFAULT_SCALE_PRESETS: readonly ScalePreset[] = [
  { label: '½×', multiplier: 0.5 },
  { label: '1×', multiplier: 1 },
  { label: '2×', multiplier: 2 },
] as const;

export interface ScalingStepperProps {
  servings?: number;
  onChangeServings?: (next: number) => void;
  minServings?: number;
  maxServings?: number;
  scale?: number;
  onChangeScale?: (multiplier: number) => void;
  presets?: readonly ScalePreset[];
  unitSystem?: UnitSystem;
  onChangeUnitSystem?: (next: UnitSystem) => void;
  style?: StyleProp<ViewStyle>;
}

/**
 * The 1.2 "For 4" portion row: plain − / + glyph buttons around a bold serving count,
 * with optional quiet scale chips and Metric/Cups switch.
 */
export function ScalingStepper({
  servings,
  onChangeServings,
  minServings = 1,
  maxServings = 24,
  scale,
  onChangeScale,
  presets = DEFAULT_SCALE_PRESETS,
  unitSystem,
  onChangeUnitSystem,
  style,
}: ScalingStepperProps) {
  const { colors, isDark, reduceMotion } = useDinnerTheme();

  const hasStepper = servings !== undefined && onChangeServings !== undefined;
  const hasPresets = onChangeScale !== undefined;
  const hasUnits = unitSystem !== undefined && onChangeUnitSystem !== undefined;
  const canDecrease = servings !== undefined && servings > minServings;
  const canIncrease = servings !== undefined && servings < maxServings;

  const handleStep = (delta: number) => {
    if (servings === undefined || !onChangeServings) return;
    const next = Math.max(minServings, Math.min(maxServings, servings + delta));
    if (next === servings) return;
    void triggerHaptic('selection');
    onChangeServings(next);
  };

  return (
    <View style={[styles.container, style]}>
      <View style={styles.topRow}>
        {hasStepper && servings !== undefined ? (
          <View style={styles.stepper}>
            <Pressable
              onPress={() => handleStep(-1)}
              disabled={!canDecrease}
              accessibilityRole="button"
              accessibilityLabel="Decrease servings"
              accessibilityState={{ disabled: !canDecrease }}
              style={({ pressed }) => [
                styles.stepButton,
                { opacity: !canDecrease ? 0.32 : pressed ? 0.65 : 1 },
              ]}
            >
              <Minus size={20} strokeWidth={2.2} color={colors.textPrimary} />
            </Pressable>
            <Text
              allowFontScaling
              accessible
              accessibilityLabel={`${servings} ${servings === 1 ? 'serving' : 'servings'}`}
              style={[styles.servingsValue, { color: colors.textPrimary }]}
            >
              For {servings}
            </Text>
            <Pressable
              onPress={() => handleStep(1)}
              disabled={!canIncrease}
              accessibilityRole="button"
              accessibilityLabel="Increase servings"
              accessibilityState={{ disabled: !canIncrease }}
              style={({ pressed }) => [
                styles.stepButton,
                { opacity: !canIncrease ? 0.32 : pressed ? 0.65 : 1 },
              ]}
            >
              <Plus size={20} strokeWidth={2.2} color={colors.textPrimary} />
            </Pressable>
          </View>
        ) : null}

        {hasUnits && unitSystem !== undefined ? (
          <View style={styles.unitRow}>
            {(['metric', 'cups'] as const).map((unit) => {
              const isActive = unitSystem === unit;
              const unitLabel = unit === 'metric' ? 'Metric' : 'Cups';
              return (
                <Pressable
                  key={unit}
                  onPress={() => {
                    if (unitSystem === unit) return;
                    void triggerHaptic('selection');
                    onChangeUnitSystem?.(unit);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${unitLabel} units`}
                  accessibilityState={{ selected: isActive }}
                  style={({ pressed }) => [
                    styles.unitOption,
                    { opacity: pressed ? 0.7 : isActive ? 1 : 0.55 },
                  ]}
                >
                  <Text style={[styles.unitLabel, { color: colors.textPrimary }]}>{unitLabel}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </View>

      {hasPresets ? (
        <View style={styles.presetRow}>
          {presets.map((preset) => {
            const isSelected = scale !== undefined && Math.abs(scale - preset.multiplier) < 0.001;
            return (
              <Pressable
                key={preset.label}
                onPress={() => {
                  void triggerHaptic('selection');
                  onChangeScale?.(preset.multiplier);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Scale ${preset.label}`}
                accessibilityState={{ selected: isSelected }}
                style={({ pressed }) => [
                  styles.presetChip,
                  {
                    backgroundColor: isSelected
                      ? isDark
                        ? BRAND_COLORS.paper
                        : BRAND_COLORS.ink
                      : isDark
                        ? 'rgba(255,255,255,0.12)'
                        : 'rgba(255,255,255,0.5)',
                    opacity: pressed ? 0.8 : 1,
                    transform: !reduceMotion && pressed ? [{ scale: 0.96 }] : [],
                  },
                ]}
              >
                <Text
                  style={[
                    styles.presetLabel,
                    {
                      color: isSelected
                        ? isDark
                          ? BRAND_COLORS.ink
                          : BRAND_COLORS.paper
                        : colors.textPrimary,
                    },
                  ]}
                >
                  {preset.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.md,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: -14,
  },
  stepButton: {
    minWidth: SIZES.minTouchTarget,
    minHeight: SIZES.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  servingsValue: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 18,
    lineHeight: 23,
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
    minWidth: 58,
    textAlign: 'center',
  },
  unitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  unitOption: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
  },
  unitLabel: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: -0.2,
  },
  presetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  presetChip: {
    minHeight: 36,
    minWidth: 52,
    paddingHorizontal: 14,
    borderRadius: RADII.chip,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetLabel: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 15,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
});
