import { Animated, Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { MOTION } from './tokens';

/**
 * Shared motion & haptics helpers for Butterthumb (S13).
 *
 * Rules from BRAND.md v4.2:
 * - Springy but quick, like iOS itself. Everything can be interrupted.
 * - Reduce Motion: plain fades only.
 */

export const IOS_SPRING_CONFIG = {
  damping: 22,
  stiffness: 260,
  mass: 0.9,
  useNativeDriver: true,
} as const;

export function createRevealAnimation(
  value: Animated.Value,
  toValue: number,
  reduceMotion: boolean,
  durationMs: number = MOTION.normal
): Animated.CompositeAnimation {
  if (reduceMotion) {
    return Animated.timing(value, {
      toValue,
      duration: Math.min(durationMs, MOTION.fast),
      useNativeDriver: true,
    });
  }

  return Animated.spring(value, {
    toValue,
    ...IOS_SPRING_CONFIG,
  });
}

export function createFadeAnimation(
  value: Animated.Value,
  toValue: number,
  durationMs: number = MOTION.normal
): Animated.CompositeAnimation {
  return Animated.timing(value, {
    toValue,
    duration: durationMs,
    useNativeDriver: true,
  });
}

export type HapticKind = 'selection' | 'light' | 'medium' | 'success' | 'warning';

/**
 * Safe haptics wrapper that silently no-ops on web or unsupported devices.
 */
export async function triggerHaptic(kind: HapticKind): Promise<void> {
  if (Platform.OS === 'web') return;

  try {
    switch (kind) {
      case 'selection':
        await Haptics.selectionAsync();
        break;
      case 'light':
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        break;
      case 'medium':
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        break;
      case 'success':
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        break;
      case 'warning':
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        break;
    }
  } catch {
    // Gracefully ignore when device haptics are unavailable
  }
}
