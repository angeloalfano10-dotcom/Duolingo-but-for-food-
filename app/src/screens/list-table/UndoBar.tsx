import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  BRAND_COLORS,
  Caption,
  MOTION,
  RADII,
  SIZES,
  SPACING,
  useDinnerTheme,
} from '@/ui';

export interface UndoBarProps {
  message: string | null;
  onUndo: () => void;
  bottomOffset: number;
}

/**
 * Subtle transient bottom undo bar for accidental shopping ticks.
 * Appears only right after a tick, with a 44pt+ plain "Undo" action.
 */
export function UndoBar({ message, onUndo, bottomOffset }: UndoBarProps) {
  const { colors, isDark, reduceMotion } = useDinnerTheme();
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(12)).current;

  useEffect(() => {
    if (message) {
      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: reduceMotion ? MOTION.fast : MOTION.normal,
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: 0,
          duration: reduceMotion ? MOTION.fast : MOTION.normal,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 0,
          duration: MOTION.fast,
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: reduceMotion ? 0 : 12,
          duration: MOTION.fast,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [message, opacity, reduceMotion, translateY]);

  if (!message) {
    return null;
  }

  const handleUndo = () => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    onUndo();
  };

  return (
    <Animated.View
      accessibilityLiveRegion="polite"
      style={[
        styles.wrapper,
        {
          bottom: bottomOffset,
          opacity,
          transform: reduceMotion ? [] : [{ translateY }],
        },
      ]}
    >
      <View
        style={[
          styles.bar,
          {
            backgroundColor: isDark
              ? 'rgba(23, 22, 20, 0.88)'
              : 'rgba(23, 22, 20, 0.92)',
          },
        ]}
      >
        <Caption
          numberOfLines={1}
          style={styles.message}
        >
          {message}
        </Caption>

        <Pressable
          onPress={handleUndo}
          accessibilityRole="button"
          accessibilityLabel={`Undo: ${message}`}
          style={({ pressed }) => [
            styles.undoButton,
            { opacity: pressed ? 0.65 : 1 },
          ]}
        >
          <Caption
            weight="semibold"
            style={{ color: BRAND_COLORS.butter }}
          >
            Undo
          </Caption>
        </Pressable>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: SPACING.controlMargin,
    right: SPACING.controlMargin,
  },
  bar: {
    minHeight: SIZES.minTouchTarget + 4,
    borderRadius: RADII.pill,
    paddingLeft: SPACING.xl,
    paddingRight: SPACING.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  message: {
    flex: 1,
    color: BRAND_COLORS.white,
    paddingRight: SPACING.md,
  },
  undoButton: {
    minHeight: SIZES.minTouchTarget,
    minWidth: SIZES.minTouchTarget + 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.md,
  },
});
