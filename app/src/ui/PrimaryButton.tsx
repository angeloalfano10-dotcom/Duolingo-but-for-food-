import React from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { useDinnerTheme } from './ThemeProvider';
import { BRAND_COLORS, ELEVATION, FONT_FAMILY, RADII, SIZES, SPACING } from './tokens';

export type PrimaryButtonVariant = 'main' | 'butter' | 'photo';

export interface PrimaryButtonProps {
  label: string;
  onPress: () => void;
  /**
   * `main` is the 1.2 ink glass button on the table (light by default).
   * `photo` is the light/white button used over dusk or photography.
   */
  variant?: PrimaryButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  leftIcon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

/**
 * The one main button on a screen, restored from 1.2:
 * 62pt tall, 24pt corners, Geist SemiBold 20, a short press spring.
 */
export function PrimaryButton({
  label,
  onPress,
  variant = 'main',
  disabled = false,
  loading = false,
  fullWidth = true,
  leftIcon,
  style,
  accessibilityLabel,
}: PrimaryButtonProps) {
  const { isDark, reduceMotion } = useDinnerTheme();

  const lightButton = variant === 'photo' || (variant === 'main' && isDark);
  const backgroundColor = lightButton ? BRAND_COLORS.paper : BRAND_COLORS.ink;
  const textColor = lightButton ? BRAND_COLORS.ink : BRAND_COLORS.paper;

  const handlePress = () => {
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    onPress();
  };

  return (
    <Pressable
      onPress={handlePress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      style={({ pressed }) => [
        styles.button,
        ELEVATION.glass,
        fullWidth && styles.fullWidth,
        {
          backgroundColor,
          borderColor: lightButton ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.14)',
          opacity: disabled ? 0.4 : pressed ? 0.92 : 1,
          transform: !reduceMotion && pressed ? [{ scale: 0.965 }] : [],
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={textColor} size="small" />
      ) : (
        <View style={styles.content}>
          {leftIcon ? <View style={styles.iconSlot}>{leftIcon}</View> : null}
          <Text allowFontScaling style={[styles.label, { color: textColor }]} numberOfLines={1}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

export interface IconCircleButtonProps {
  icon: React.ReactNode;
  onPress: () => void;
  accessibilityLabel: string;
  size?: number;
  variant?: 'glass' | 'solid' | 'butter';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Circular glass control from 1.2 (48–52pt, 44pt minimum). Falls back to a solid
 * surface when Reduce Transparency is on.
 */
export function IconCircleButton({
  icon,
  onPress,
  accessibilityLabel,
  size = SIZES.glassControl,
  variant = 'glass',
  disabled = false,
  style,
}: IconCircleButtonProps) {
  const { colors, isDark, reduceTransparency, reduceMotion } = useDinnerTheme();
  const resolvedSize = Math.max(SIZES.minTouchTarget, size);

  const handlePress = () => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    onPress();
  };

  if (variant === 'glass' && !reduceTransparency) {
    return (
      <Pressable
        onPress={handlePress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled }}
        style={({ pressed }) => [
          styles.circleOuter,
          ELEVATION.glass,
          {
            width: resolvedSize,
            height: resolvedSize,
            borderRadius: resolvedSize / 2,
            borderColor: colors.glassBorder,
            opacity: disabled ? 0.45 : pressed ? 0.82 : 1,
            transform: !reduceMotion && pressed ? [{ scale: 0.96 }] : [],
          },
          style,
        ]}
      >
        <BlurView
          intensity={isDark ? 36 : 44}
          tint={isDark ? 'dark' : 'light'}
          style={[
            styles.circleInner,
            {
              borderRadius: resolvedSize / 2,
              backgroundColor: colors.glassFill,
            },
          ]}
        >
          {icon}
        </BlurView>
      </Pressable>
    );
  }

  const fallbackBg =
    variant === 'butter'
      ? BRAND_COLORS.ink
      : variant === 'solid'
        ? colors.mainButtonBg
        : colors.glassFallback;

  return (
    <Pressable
      onPress={handlePress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.circleFallback,
        {
          width: resolvedSize,
          height: resolvedSize,
          borderRadius: resolvedSize / 2,
          backgroundColor: fallbackBg,
          borderColor: variant === 'glass' ? colors.glassBorder : 'transparent',
          borderWidth: variant === 'glass' ? StyleSheet.hairlineWidth : 0,
          opacity: disabled ? 0.45 : pressed ? 0.82 : 1,
          transform: !reduceMotion && pressed ? [{ scale: 0.96 }] : [],
        },
        style,
      ]}
    >
      {icon}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: SIZES.mainButtonHeight,
    borderRadius: RADII.button,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.xxl,
    paddingVertical: SPACING.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  fullWidth: {
    flex: 1,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSlot: {
    marginRight: SPACING.sm,
  },
  label: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 20,
    lineHeight: 24,
    letterSpacing: -0.5,
  },
  circleOuter: {
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  circleInner: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
