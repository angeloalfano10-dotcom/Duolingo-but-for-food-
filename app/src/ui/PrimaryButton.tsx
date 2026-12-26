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
import { BRAND_COLORS, FONT_FAMILY, RADII, SIZES, SPACING } from './tokens';

export type PrimaryButtonVariant = 'main' | 'butter' | 'photo';

export interface PrimaryButtonProps {
  label: string;
  onPress: () => void;
  /**
   * Default `main`: white #FFFFFF pill with black #171614 text (light mode inverts to black pill with white text).
   * One main button per screen per BRAND.md v4.2.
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
 * Signature 60pt tall fully rounded main button (BRAND.md v4.2).
 * "One white main button per screen, 60 high, fully rounded."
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
  const { colors, reduceMotion } = useDinnerTheme();

  const backgroundColor =
    variant === 'butter'
      ? BRAND_COLORS.butter
      : variant === 'photo'
        ? BRAND_COLORS.white
        : colors.mainButtonBg;

  const textColor =
    variant === 'butter' || variant === 'photo'
      ? BRAND_COLORS.black
      : colors.mainButtonText;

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
        fullWidth && styles.fullWidth,
        {
          backgroundColor,
          opacity: disabled ? 0.45 : pressed ? 0.86 : 1,
          transform: !reduceMotion && pressed ? [{ scale: 0.985 }] : [],
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={textColor} size="small" />
      ) : (
        <View style={styles.content}>
          {leftIcon ? <View style={styles.iconSlot}>{leftIcon}</View> : null}
          <Text
            allowFontScaling
            style={[styles.label, { color: textColor }]}
            numberOfLines={1}
          >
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
  /** Default 62pt per BRAND.md (60–64); minimum 44pt enforced */
  size?: number;
  /** `glass` is strictly for controls floating over a photo; respects Reduce Transparency */
  variant?: 'glass' | 'solid' | 'butter';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Circular floating glass button (60–64pt) used over photos for camera, mic, close, or `+`.
 * Falls back to solid fill when iOS Reduce Transparency is enabled.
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
          intensity={isDark ? 42 : 52}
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
      ? BRAND_COLORS.butter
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
    borderRadius: RADII.pill,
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
    fontSize: 18,
    lineHeight: 22,
    letterSpacing: -0.24,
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
