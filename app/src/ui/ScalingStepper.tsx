import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';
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
  /** Current number of servings (shown with − / + stepper) */
  servings?: number;
  /** Callback when servings change */
  onChangeServings?: (next: number) => void;
  /** Minimum servings (default 1) */
  minServings?: number;
  /** Maximum servings (default 24) */
  maxServings?: number;
  /** Current quick scale multiplier (e.g. 0.5, 1, 2) */
  scale?: number;
  /** Callback when a preset multiplier pill is tapped */
  onChangeScale?: (multiplier: number) => void;
  /** Optional custom presets; defaults to ½×, 1×, 2× */
  presets?: readonly ScalePreset[];
  /** Optional unit system toggle state */
  unitSystem?: UnitSystem;
  /** Callback when toggling between Metric and Cups */
  onChangeUnitSystem?: (next: UnitSystem) => void;
  style?: StyleProp<ViewStyle>;
}

/**
 * Tactile portion scaler with optional ½× / 1× / 2× quick presets, − / servings / + stepper,
 * and optional Metric / Cups unit toggle.
 * Displays tabular numerals, enforces 44pt touch targets, and respects Reduce Transparency & Reduce Motion.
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
  const { colors, isDark, reduceTransparency, reduceMotion } = useDinnerTheme();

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

  const handlePreset = (multiplier: number) => {
    if (!onChangeScale) return;
    void triggerHaptic('selection');
    onChangeScale(multiplier);
  };

  const handleUnit = (next: UnitSystem) => {
    if (unitSystem === undefined || !onChangeUnitSystem || next === unitSystem) return;
    void triggerHaptic('selection');
    onChangeUnitSystem(next);
  };

  const renderSurface = (children: React.ReactNode, innerStyle?: StyleProp<ViewStyle>) => {
    if (reduceTransparency) {
      return (
        <View
          style={[
            styles.glassFallback,
            { backgroundColor: colors.glassFallback, borderColor: colors.glassBorder },
            innerStyle,
          ]}
        >
          {children}
        </View>
      );
    }

    return (
      <View style={[styles.glassOuter, { borderColor: colors.glassBorder }]}>
        <BlurView
          intensity={isDark ? 40 : 52}
          tint={isDark ? 'dark' : 'light'}
          style={[styles.glassInner, { backgroundColor: colors.glassFill }, innerStyle]}
        >
          {children}
        </BlurView>
      </View>
    );
  };

  return (
    <View style={[styles.container, style]}>
      {hasPresets ? (
        <View style={styles.presetRow}>
          {presets.map((preset) => {
            const isSelected = scale !== undefined && Math.abs(scale - preset.multiplier) < 0.001;
            return (
              <Pressable
                key={preset.label}
                onPress={() => handlePreset(preset.multiplier)}
                accessibilityRole="button"
                accessibilityLabel={`Scale ${preset.label}`}
                accessibilityState={{ selected: isSelected }}
                style={({ pressed }) => [
                  styles.presetPill,
                  {
                    backgroundColor: isSelected
                      ? BRAND_COLORS.butter
                      : reduceTransparency
                        ? colors.glassFallback
                        : colors.glassFill,
                    borderColor: isSelected ? BRAND_COLORS.butter : colors.glassBorder,
                    opacity: pressed ? 0.8 : 1,
                    transform: !reduceMotion && pressed ? [{ scale: 0.96 }] : [],
                  },
                ]}
              >
                <Text
                  allowFontScaling
                  style={[
                    styles.presetLabel,
                    {
                      color: isSelected ? BRAND_COLORS.black : colors.textPrimary,
                      fontFamily: isSelected ? FONT_FAMILY.semibold : FONT_FAMILY.regular,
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

      <View style={styles.controlsRow}>
        {hasStepper && servings !== undefined
          ? renderSurface(
              <>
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
                  <Minus size={18} strokeWidth={2} color={colors.textPrimary} />
                </Pressable>

                <View
                  style={styles.servingsWrap}
                  accessible
                  accessibilityLabel={`${servings} ${servings === 1 ? 'serving' : 'servings'}`}
                >
                  <Text allowFontScaling style={[styles.servingsValue, { color: colors.textPrimary }]}>
                    {servings}
                  </Text>
                  <Text allowFontScaling style={[styles.servingsLabel, { color: colors.textSecondary }]}>
                    {servings === 1 ? 'serving' : 'servings'}
                  </Text>
                </View>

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
                  <Plus size={18} strokeWidth={2} color={colors.textPrimary} />
                </Pressable>
              </>,
              styles.stepperInner
            )
          : null}

        {hasUnits && unitSystem !== undefined
          ? renderSurface(
              <>
                {(['metric', 'cups'] as const).map((unit) => {
                  const isActive = unitSystem === unit;
                  const unitLabel = unit === 'metric' ? 'Metric' : 'Cups';
                  return (
                    <Pressable
                      key={unit}
                      onPress={() => handleUnit(unit)}
                      accessibilityRole="button"
                      accessibilityLabel={`${unitLabel} units`}
                      accessibilityState={{ selected: isActive }}
                      style={({ pressed }) => [
                        styles.unitOption,
                        {
                          backgroundColor: isActive ? BRAND_COLORS.butter : 'transparent',
                          opacity: pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Text
                        allowFontScaling
                        style={[
                          styles.unitLabel,
                          {
                            color: isActive ? BRAND_COLORS.black : colors.textPrimary,
                            fontFamily: isActive ? FONT_FAMILY.semibold : FONT_FAMILY.regular,
                          },
                        ]}
                      >
                        {unitLabel}
                      </Text>
                    </Pressable>
                  );
                })}
              </>,
              styles.unitInner
            )
          : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.md,
  },
  presetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  presetPill: {
    minHeight: SIZES.minTouchTarget,
    minWidth: 58,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetLabel: {
    fontSize: 16,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.sm + 2,
  },
  glassOuter: {
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  glassInner: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: SIZES.minTouchTarget + 4,
  },
  glassFallback: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: SIZES.minTouchTarget + 4,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  stepperInner: {
    paddingHorizontal: SPACING.xs,
  },
  stepButton: {
    minWidth: SIZES.minTouchTarget,
    minHeight: SIZES.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.pill,
  },
  servingsWrap: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
    paddingHorizontal: SPACING.sm,
  },
  servingsValue: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 18,
    lineHeight: 22,
    fontVariant: ['tabular-nums'],
  },
  servingsLabel: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 15,
    lineHeight: 20,
  },
  unitInner: {
    padding: 3,
    gap: 2,
  },
  unitOption: {
    minHeight: SIZES.minTouchTarget - 2,
    paddingHorizontal: SPACING.md + 2,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unitLabel: {
    fontSize: 15,
    lineHeight: 19,
    letterSpacing: -0.1,
  },
});
