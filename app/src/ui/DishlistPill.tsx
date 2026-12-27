import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { triggerHaptic } from './motion';
import { useDinnerTheme } from './ThemeProvider';
import { BRAND_COLORS, FONT_FAMILY, RADII, SIZES } from './tokens';

export interface DishlistPillProps {
  label: string;
  selected: boolean;
  onPress: () => void;
  count?: number;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * The 1.2 Chip: bold 17pt, 44pt tall, 16pt corners. Switched on = ink background;
 * off = soft translucent white (or ink tint on paper).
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
  const { colors, isDark, reduceMotion } = useDinnerTheme();
  const a11yLabel =
    accessibilityLabel ??
    (count !== undefined ? `${label}, ${count} ${count === 1 ? 'dish' : 'dishes'}` : label);

  return (
    <Pressable
      onPress={() => {
        void triggerHaptic('selection');
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityState={{ selected, disabled }}
      style={({ pressed }) => [
        styles.pill,
        {
          backgroundColor: selected
            ? isDark
              ? BRAND_COLORS.paper
              : BRAND_COLORS.ink
            : isDark
              ? 'rgba(255,255,255,0.12)'
              : 'rgba(255,255,255,0.55)',
          opacity: disabled ? 0.45 : pressed ? 0.82 : 1,
          transform: !reduceMotion && pressed ? [{ scale: 0.96 }] : [],
        },
        style,
      ]}
    >
      <Text
        allowFontScaling
        numberOfLines={1}
        style={[
          styles.label,
          { color: selected ? (isDark ? BRAND_COLORS.ink : BRAND_COLORS.paper) : colors.textPrimary },
        ]}
      >
        {label}
      </Text>
      {count !== undefined ? <View style={styles.divider} /> : null}
      {count !== undefined ? (
        <Text
          allowFontScaling
          style={[
            styles.count,
            {
              color: selected
                ? isDark
                  ? 'rgba(26,27,30,0.68)'
                  : 'rgba(244,243,241,0.72)'
                : colors.textSecondary,
            },
          ]}
        >
          {count}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    minHeight: SIZES.minTouchTarget,
    borderRadius: RADII.chip,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
    gap: 6,
  },
  label: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: -0.4,
  },
  divider: {
    width: 1,
    height: 14,
    backgroundColor: 'rgba(127,127,127,0.35)',
  },
  count: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 15,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
});
