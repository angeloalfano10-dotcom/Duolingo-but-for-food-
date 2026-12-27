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
import { createRevealAnimation, triggerHaptic } from './motion';
import { useDinnerTheme } from './ThemeProvider';
import { BRAND_COLORS, FONT_FAMILY, RADII, SIZES } from './tokens';

export interface AllergenBannerProps {
  message: string;
  title?: string;
  onSwap?: () => void;
  swapLabel?: string;
  onDismiss?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * The unmistakable red allergy notice from 1.2: solid alarm-red block,
 * bold 25pt title, plain 17pt detail, 22pt corners.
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
  const { reduceMotion } = useDinnerTheme();
  const reveal = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = createRevealAnimation(reveal, 1, reduceMotion);
    anim.start();
    return () => anim.stop();
  }, [reveal, reduceMotion]);

  const spokenLabel = accessibilityLabel ?? (title ? `${title}. ${message}` : message);

  return (
    <Animated.View
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      accessibilityLabel={spokenLabel}
      style={[
        styles.outer,
        {
          opacity: reveal,
          transform: reduceMotion
            ? []
            : [
                {
                  translateY: reveal.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }),
                },
              ],
        },
        style,
      ]}
    >
      <View style={styles.inner}>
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
            <Pressable
              onPress={() => {
                void triggerHaptic('selection');
                onSwap();
              }}
              accessibilityRole="button"
              accessibilityLabel={`${swapLabel} ingredient`}
              style={({ pressed }) => [styles.swapButton, { opacity: pressed ? 0.78 : 1 }]}
            >
              <Text allowFontScaling style={styles.swapLabel}>
                {swapLabel}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {onDismiss ? (
          <Pressable
            onPress={() => {
              void triggerHaptic('light');
              onDismiss();
            }}
            accessibilityRole="button"
            accessibilityLabel="Dismiss allergen alert"
            hitSlop={6}
            style={({ pressed }) => [styles.dismissButton, { opacity: pressed ? 0.7 : 1 }]}
          >
            <Text style={styles.dismissLabel}>×</Text>
          </Pressable>
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  outer: {
    backgroundColor: BRAND_COLORS.alarm,
    borderRadius: RADII.alert,
    paddingHorizontal: 18,
    paddingVertical: 18,
    overflow: 'hidden',
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  copyColumn: {
    flex: 1,
  },
  title: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 25,
    lineHeight: 29,
    letterSpacing: -1,
    color: BRAND_COLORS.white,
    marginBottom: 4,
  },
  message: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 17,
    lineHeight: 23,
    letterSpacing: -0.18,
    color: BRAND_COLORS.white,
  },
  swapButton: {
    minHeight: SIZES.minTouchTarget,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    marginTop: 6,
  },
  swapLabel: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: -0.3,
    color: BRAND_COLORS.white,
    textDecorationLine: 'underline',
  },
  dismissButton: {
    minWidth: SIZES.minTouchTarget,
    minHeight: SIZES.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -8,
    marginTop: -8,
  },
  dismissLabel: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 24,
    lineHeight: 26,
    color: BRAND_COLORS.white,
  },
});
