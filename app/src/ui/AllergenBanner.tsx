import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { AlertTriangle, X } from 'lucide-react-native';
import { createRevealAnimation, triggerHaptic } from './motion';
import { useDinnerTheme } from './ThemeProvider';
import { BRAND_COLORS, ELEVATION, FONT_FAMILY, RADII, SIZES, SPACING } from './tokens';

export interface AllergenBannerProps {
  /** Plain-language safety warning copy, e.g. "Heads up: Sam has a peanut allergy. This uses peanut butter." */
  message: string;
  /** Optional short lead-in line rendered in semibold above the message */
  title?: string;
  /** Optional action to jump straight to safe ingredient or dish swaps */
  onSwap?: () => void;
  /** Label for the swap action button (defaults to "Swap") */
  swapLabel?: string;
  /** Optional dismiss handler; shows a 44pt close button */
  onDismiss?: () => void;
  /** Custom VoiceOver announcement; defaults to title + message */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

const CRIMSON_GLASS_FILL = 'rgba(110, 26, 24, 0.84)';
const CRIMSON_SOLID_FALLBACK = '#611917';
const CRIMSON_BORDER = 'rgba(255, 210, 87, 0.34)';
const SWAP_PILL_BG = 'rgba(255, 255, 255, 0.18)';

/**
 * High-visibility, top-of-screen allergen safety banner.
 * Uses a warm crimson-tinted glass surface with strong white/butter contrast (>= 7:1)
 * so an allergen for someone currently at the Table is unmistakable.
 * Respects Reduce Transparency (solid crimson fallback) and Reduce Motion (plain fade).
 */
export function AllergenBanner({
  message,
  title,
  onSwap,
  swapLabel = 'Swap',
  onDismiss,
  accessibilityLabel,
  style,
}: AllergenBannerProps) {
  const { reduceTransparency, reduceMotion } = useDinnerTheme();
  const reveal = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = createRevealAnimation(reveal, 1, reduceMotion);
    anim.start();
    return () => anim.stop();
  }, [reveal, reduceMotion]);

  const handleSwap = () => {
    void triggerHaptic('selection');
    onSwap?.();
  };

  const handleDismiss = () => {
    void triggerHaptic('light');
    onDismiss?.();
  };

  const spokenLabel = accessibilityLabel ?? (title ? `${title}. ${message}` : message);

  const animatedStyle = {
    opacity: reveal,
    transform: reduceMotion
      ? []
      : [
          {
            translateY: reveal.interpolate({
              inputRange: [0, 1],
              outputRange: [-8, 0],
            }),
          },
        ],
  };

  const content = (
    <View style={styles.innerRow}>
      <View style={styles.iconWrap} accessible={false}>
        <AlertTriangle size={20} strokeWidth={2.2} color={BRAND_COLORS.butter} />
      </View>

      <View style={styles.copyColumn}>
        {title ? (
          <Text allowFontScaling style={styles.title}>
            {title}
          </Text>
        ) : null}
        <Text allowFontScaling style={styles.message}>
          {message}
        </Text>

        {onSwap ? (
          <View style={styles.actionsRow}>
            <Pressable
              onPress={handleSwap}
              accessibilityRole="button"
              accessibilityLabel={`${swapLabel} ingredient`}
              style={({ pressed }) => [
                styles.swapButton,
                { opacity: pressed ? 0.78 : 1 },
              ]}
            >
              <Text allowFontScaling style={styles.swapLabel}>
                {swapLabel}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {onDismiss ? (
        <Pressable
          onPress={handleDismiss}
          accessibilityRole="button"
          accessibilityLabel="Dismiss allergen alert"
          hitSlop={4}
          style={({ pressed }) => [
            styles.dismissButton,
            { opacity: pressed ? 0.7 : 1 },
          ]}
        >
          <X size={18} strokeWidth={2.2} color={BRAND_COLORS.white} />
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <Animated.View
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      accessibilityLabel={spokenLabel}
      style={[styles.outer, ELEVATION.glass, animatedStyle, style]}
    >
      {reduceTransparency ? (
        <View style={[styles.surface, { backgroundColor: CRIMSON_SOLID_FALLBACK }]}>
          {content}
        </View>
      ) : (
        <BlurView
          intensity={52}
          tint="dark"
          style={[styles.surface, { backgroundColor: CRIMSON_GLASS_FILL }]}
        >
          {content}
        </BlurView>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  outer: {
    borderRadius: RADII.calendarPhoto + 5,
    borderWidth: 1,
    borderColor: CRIMSON_BORDER,
    overflow: 'hidden',
    marginHorizontal: SPACING.controlMargin,
  },
  surface: {
    paddingLeft: SPACING.lg,
    paddingRight: SPACING.sm,
    paddingVertical: SPACING.md,
  },
  innerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  iconWrap: {
    marginTop: 2,
    marginRight: SPACING.md,
  },
  copyColumn: {
    flex: 1,
    paddingRight: SPACING.xs,
  },
  title: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 16,
    lineHeight: 21,
    letterSpacing: -0.2,
    color: BRAND_COLORS.butter,
    marginBottom: 2,
  },
  message: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 15,
    lineHeight: 21,
    letterSpacing: -0.1,
    color: BRAND_COLORS.white,
  },
  actionsRow: {
    flexDirection: 'row',
    marginTop: SPACING.sm,
  },
  swapButton: {
    minHeight: SIZES.minTouchTarget,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.pill,
    backgroundColor: SWAP_PILL_BG,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  swapLabel: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 15,
    lineHeight: 19,
    letterSpacing: -0.15,
    color: BRAND_COLORS.white,
  },
  dismissButton: {
    minWidth: SIZES.minTouchTarget,
    minHeight: SIZES.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -6,
  },
});
