import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image, type ImageSource } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { computeScrimOpacity, rgbaString, WCAG_AA_TEXT } from './contrast';
import { useDinnerTheme } from './ThemeProvider';
import {
  BACKDROP_BLUR,
  BRAND_COLORS,
  FOOD_ACCENTS,
  type FoodAccentPalette,
  type FoodPresetId,
  MOTION,
  type ThemeMode,
} from './tokens';

export interface DinnerBackdropProps {
  children?: React.ReactNode;
  /**
   * Real dish photo source. Per BRAND.md v4.2, screens without a full photo use
   * a heavy blur of that dish's photo (radius 64, brightness ~47%, darkened further if contrast fails).
   */
  photoSource?: ImageSource | string | number | null;
  /** Optional explicit food preset fallback when no photoSource is passed */
  preset?: FoodPresetId;
  /** Optional explicit mode override; defaults to current ThemeProvider mode */
  mode?: ThemeMode;
  /** Dominant photo hex used to compute contrast darkening overlay */
  tintHex?: string;
  /** Plain butter #FFD257 screen for dishes with no photo yet */
  noPhoto?: boolean;
  style?: StyleProp<ViewStyle>;
}

function resolvePalette(
  accent: FoodAccentPalette,
  mode: ThemeMode,
  tintHex?: string
): FoodAccentPalette['dark'] | FoodAccentPalette['light'] {
  const base = mode === 'dark' ? accent.dark : accent.light;
  if (!tintHex) return base;
  return {
    ...base,
    backdropTop: tintHex,
  };
}

/**
 * Full-bleed ambient background coloured by dinner (BRAND.md v4.2).
 * - With `photoSource`: heavy blur (`radius 64`) + brightness/saturation darkening
 *   so white text passes ≥ 4.5:1 contrast.
 * - With `noPhoto`: plain butter (`#FFD257`) surface.
 * - Otherwise: food-derived gradient wash (never flat black).
 */
export function DinnerBackdrop({
  children,
  photoSource,
  preset,
  mode: modeOverride,
  tintHex,
  noPhoto = false,
  style,
}: DinnerBackdropProps) {
  const theme = useDinnerTheme();
  const activeMode = modeOverride ?? theme.mode;
  const activeAccent = preset ? FOOD_ACCENTS[preset] : theme.foodAccent;
  const resolvedTint = tintHex ?? (preset ? undefined : theme.customDominantHex ?? undefined);

  const palette = resolvePalette(activeAccent, activeMode, resolvedTint);
  const fadeAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    fadeAnim.setValue(theme.reduceMotion ? 0.92 : 0.72);
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: theme.reduceMotion ? MOTION.fast : MOTION.backdropFade,
      useNativeDriver: true,
    }).start();
  }, [activeAccent.id, activeMode, resolvedTint, noPhoto, theme.reduceMotion, fadeAnim]);

  if (noPhoto) {
    return (
      <View style={[styles.container, { backgroundColor: BRAND_COLORS.butter }, style]}>
        {children}
      </View>
    );
  }

  const dominantHex = resolvedTint ?? activeAccent.dominantHex;
  const darkening = computeScrimOpacity(dominantHex, {
    minContrast: WCAG_AA_TEXT,
    scrimHex: BRAND_COLORS.black,
    textHex: BRAND_COLORS.white,
    minOpacity: BACKDROP_BLUR.brightnessOverlayAlpha,
    maxOpacity: 0.88,
  });

  return (
    <View style={[styles.container, { backgroundColor: palette.backdropBottom }, style]}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: fadeAnim }]}>
        {photoSource ? (
          <>
            <Image
              source={photoSource}
              contentFit="cover"
              blurRadius={BACKDROP_BLUR.radius}
              style={StyleSheet.absoluteFill}
            />
            <View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: rgbaString(BRAND_COLORS.black, darkening.opacity) },
              ]}
            />
          </>
        ) : (
          <>
            <LinearGradient
              colors={[palette.backdropTop, palette.backdropMid, palette.backdropBottom]}
              locations={[0, 0.48, 1]}
              start={{ x: 0.2, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <LinearGradient
              colors={[palette.glow, 'rgba(0,0,0,0)']}
              locations={[0, 0.7]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 0.75 }}
              style={StyleSheet.absoluteFill}
            />
          </>
        )}
      </Animated.View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
