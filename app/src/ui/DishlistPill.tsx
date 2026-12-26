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
import { triggerHaptic } from './motion';
import { useDinnerTheme } from './ThemeProvider';
import { BRAND_COLORS, FONT_FAMILY, RADII, SIZES, SPACING } from './tokens';

export interface DishlistPillProps {
  label: string;
  selected: boolean;
  onPress: () => void;
  /** Optional subtle tabular count shown beside the Dishlist name */
  count?: number;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Thumb-friendly rounded selector pill for Dishlists (44pt minimum height).
 * - Selected: #FFD257 butter fill with #171614 ink.
 * - Unselected: translucent glass fill with white ink (solid fallback when Reduce Transparency is on).
 */
export function DishlistPill({
  label,
  selected,
  onPress,
  count,
  disabled = false,
  accessibilityLabel,
  style,
}: DishlistPillProps) {
  const { colors, isDark, reduceTransparency, reduceMotion } = useDinnerTheme();

  const handlePress = () => {
    void triggerHaptic('selection');
    onPress();
  };

  const inkColor = selected
    ? BRAND_COLORS.black
    : isDark
      ? BRAND_COLORS.white
      : colors.textPrimary;

  const countColor = selected
    ? 'rgba(23, 22, 20, 0.68)'
    : colors.textSecondary;

  const a11yLabel =
    accessibilityLabel ??
    (count !== undefined ? `${label}, ${count} ${count === 1 ? 'dish' : 'dishes'}` : label);

  const labelContent = (
    <View style={styles.content}>
      <Text
        allowFontScaling
        numberOfLines={1}
        style={[
          styles.label,
          {
            color: inkColor,
            fontFamily: selected ? FONT_FAMILY.semibold : FONT_FAMILY.regular,
          },
        ]}
      >
        {label}
      </Text>
      {count !== undefined ? (
        <Text
          allowFontScaling
          style={[styles.count, { color: countColor }]}
        >
          {count}
        </Text>
      ) : null}
    </View>
  );

  if (!selected && !reduceTransparency) {
    return (
      <Pressable
        onPress={handlePress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={a11yLabel}
        accessibilityState={{ selected, disabled }}
        style={({ pressed }) => [
          styles.pillOuter,
          {
            borderColor: colors.glassBorder,
            opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
            transform: !reduceMotion && pressed ? [{ scale: 0.97 }] : [],
          },
          style,
        ]}
      >
        <BlurView
          intensity={isDark ? 38 : 48}
          tint={isDark ? 'dark' : 'light'}
          style={[styles.pillInner, { backgroundColor: colors.glassFill }]}
        >
          {labelContent}
        </BlurView>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={handlePress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityState={{ selected, disabled }}
      style={({ pressed }) => [
        styles.pillFallback,
        {
          backgroundColor: selected ? BRAND_COLORS.butter : colors.glassFallback,
          borderColor: selected ? BRAND_COLORS.butter : colors.glassBorder,
          opacity: disabled ? 0.45 : pressed ? 0.84 : 1,
          transform: !reduceMotion && pressed ? [{ scale: 0.97 }] : [],
        },
        style,
      ]}
    >
      {labelContent}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pillOuter: {
    minHeight: SIZES.minTouchTarget,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    alignSelf: 'flex-start',
  },
  pillInner: {
    minHeight: SIZES.minTouchTarget,
    paddingHorizontal: SPACING.lg + 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillFallback: {
    minHeight: SIZES.minTouchTarget,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.lg + 2,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs + 2,
  },
  label: {
    fontSize: 16,
    lineHeight: 20,
    letterSpacing: -0.18,
  },
  count: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 14,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
  },
});
