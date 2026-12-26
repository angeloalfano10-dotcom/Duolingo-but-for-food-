import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Image, type ImageContentPosition, type ImageSource } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import {
  clamp01,
  computeScrimOpacity,
  DEFAULT_OVERLAY_TEXT_HEX,
  rgbaString,
  WCAG_AA_LARGE,
  WCAG_AA_TEXT,
} from './contrast';
import { BRAND_COLORS, FONT_FAMILY, RADII, SPACING } from './tokens';

export {
  computeScrimOpacity,
  getContrastRatio,
  getRelativeLuminance,
  compositeOver,
  hexToRgb,
  WCAG_AA_TEXT,
  WCAG_AA_LARGE,
} from './contrast';

export type TheStillVariant = 'full' | 'card' | 'hero' | 'thumb' | 'circle';

export interface FocalPoint {
  /** Horizontal focal coordinate from 0 (left) to 1 (right) */
  x: number;
  /** Vertical focal coordinate from 0 (top) to 1 (bottom) */
  y: number;
}

export interface TheStillProps {
  /** Layout variant across Tonight, Dish, Cook, Cookbook, and After Dinner */
  variant?: TheStillVariant;
  /**
   * Real photo source. Per BRAND.md v4.2: when no photo exists yet,
   * TheStill renders a plain butter (#FFD257) surface with the dish name in #171614.
   * Never a stock photo or drawn/AI food pretending to be their dinner.
   */
  source?: ImageSource | string | number | null;
  /** Dish name shown on the plain butter no-photo state and as VoiceOver label */
  dishName?: string;
  /** Dominant photo hex used to compute smart WCAG contrast scrim opacity */
  dominantHex?: string;
  /** Focal point for cover cropping (default center { x: 0.5, y: 0.5 }) */
  focalPoint?: FocalPoint;
  /** Gentle light & colour clean-up glaze (never alters the food itself) */
  cleanupTone?: boolean;
  /** Enable smart gradient scrim behind top overlaid text */
  topScrim?: boolean;
  /** Enable smart gradient scrim behind bottom overlaid text */
  bottomScrim?: boolean;
  /** Minimum WCAG contrast target for scrim computation (4.5 body / 3.0 large titles) */
  minTextContrast?: number;
  /** Force a state in tests or the Design System showcase */
  testState?: 'default' | 'loading' | 'error';
  /** Accessibility label describing the dish photo */
  accessibilityLabel?: string;
  /** Optional content rendered safely above the scrim inside the frame */
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

const VARIANT_STYLES: Record<TheStillVariant, ViewStyle> = {
  full: {
    width: '100%',
    height: 460,
    borderRadius: 0,
  },
  hero: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: RADII.photoLarge,
  },
  card: {
    width: '100%',
    aspectRatio: 3 / 4,
    borderRadius: RADII.calendarPhoto,
  },
  thumb: {
    width: 72,
    height: 72,
    borderRadius: RADII.calendarPhoto,
  },
  circle: {
    width: 60,
    height: 60,
    borderRadius: 30,
  },
};

function toContentPosition(focalPoint: FocalPoint): ImageContentPosition {
  return {
    left: `${Math.round(clamp01(focalPoint.x) * 100)}%`,
    top: `${Math.round(clamp01(focalPoint.y) * 100)}%`,
  };
}

/**
 * TheStill (S2): Unified photo component for Butterthumb food photography.
 * - Real photo: cover crop with focal point, gentle warm light/colour clean-up,
 *   and smart WCAG scrim so overlaid white text passes contrast even on bright plates.
 * - No photo yet: plain butter (#FFD257) surface with dish name (#171614) per BRAND.md v4.2.
 * - Loading & error states in the same warm, plain voice.
 */
export function TheStill({
  variant = 'card',
  source,
  dishName = 'Dinner',
  dominantHex = '#5E3A1E',
  focalPoint = { x: 0.5, y: 0.5 },
  cleanupTone = true,
  topScrim = false,
  bottomScrim = false,
  minTextContrast = WCAG_AA_TEXT,
  testState = 'default',
  accessibilityLabel,
  children,
  style,
}: TheStillProps) {
  const [imageLoading, setImageLoading] = useState(Boolean(source));
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
    setImageLoading(Boolean(source));
  }, [source]);

  const scrimResult = computeScrimOpacity(dominantHex, {
    minContrast: minTextContrast,
    scrimHex: BRAND_COLORS.black,
    textHex: DEFAULT_OVERLAY_TEXT_HEX,
    minOpacity: 0.24,
    maxOpacity: 0.92,
  });

  const isForcedLoading = testState === 'loading';
  const isForcedError = testState === 'error';
  const hasPhoto = Boolean(source);
  const showError = isForcedError || imageError;
  const showLoading = isForcedLoading || (hasPhoto && imageLoading && !showError);
  const isNoPhoto = !hasPhoto && !showError && !isForcedLoading;
  const isCompact = variant === 'thumb' || variant === 'circle';

  const topScrimColor = rgbaString(BRAND_COLORS.black, scrimResult.opacity);
  const bottomScrimColor = rgbaString(
    BRAND_COLORS.black,
    Math.min(0.92, scrimResult.opacity + 0.06)
  );

  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={
        accessibilityLabel ?? (isNoPhoto ? `${dishName}, no photo yet` : dishName)
      }
      style={[styles.frame, VARIANT_STYLES[variant], style]}
    >
      {showError ? (
        <View style={[StyleSheet.absoluteFill, styles.fallbackSurface]}>
          <Text allowFontScaling style={isCompact ? styles.fallbackInitial : styles.fallbackTitle}>
            {isCompact ? dishName.slice(0, 1) : "Couldn't load the photo"}
          </Text>
          {!isCompact ? (
            <Text allowFontScaling style={styles.fallbackBody}>
              Give it another go in a moment.
            </Text>
          ) : null}
        </View>
      ) : isNoPhoto ? (
        <View style={[StyleSheet.absoluteFill, styles.butterSurface]}>
          <Text
            allowFontScaling
            numberOfLines={isCompact ? 1 : 2}
            style={
              isCompact
                ? styles.butterCompactText
                : variant === 'card'
                  ? styles.butterCardTitle
                  : styles.butterTitle
            }
          >
            {isCompact ? dishName.slice(0, 1) : dishName}
          </Text>
        </View>
      ) : source ? (
        <Image
          source={source}
          contentFit="cover"
          contentPosition={toContentPosition(focalPoint)}
          transition={220}
          style={StyleSheet.absoluteFill}
          onLoadStart={() => setImageLoading(true)}
          onLoadEnd={() => setImageLoading(false)}
          onError={() => {
            setImageLoading(false);
            setImageError(true);
          }}
        />
      ) : null}

      {/* Gentle clean-up tone overlay (only on real photos) */}
      {hasPhoto && cleanupTone && !showError ? (
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(255, 232, 196, 0.07)', 'rgba(0,0,0,0)', 'rgba(23, 22, 20, 0.14)']}
          locations={[0, 0.48, 1]}
          style={StyleSheet.absoluteFill}
        />
      ) : null}

      {/* Smart top contrast scrim */}
      {hasPhoto && topScrim && !showError ? (
        <LinearGradient
          pointerEvents="none"
          colors={[topScrimColor, 'rgba(23, 22, 20, 0)']}
          locations={[0, 1]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 0.44 }}
          style={StyleSheet.absoluteFill}
        />
      ) : null}

      {/* Smart bottom contrast scrim */}
      {hasPhoto && bottomScrim && !showError ? (
        <LinearGradient
          pointerEvents="none"
          colors={[
            'rgba(23, 22, 20, 0)',
            rgbaString(BRAND_COLORS.black, scrimResult.opacity * 0.58),
            bottomScrimColor,
          ]}
          locations={[0.3, 0.68, 1]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      ) : null}

      {/* Loading overlay */}
      {showLoading ? (
        <View style={[StyleSheet.absoluteFill, styles.loadingOverlay]}>
          <ActivityIndicator size="small" color={BRAND_COLORS.white} />
          {!isCompact ? (
            <Text allowFontScaling style={styles.loadingText}>
              Loading photo…
            </Text>
          ) : null}
        </View>
      ) : null}

      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    backgroundColor: BRAND_COLORS.butter,
  },
  butterSurface: {
    backgroundColor: BRAND_COLORS.butter,
    justifyContent: 'flex-end',
    padding: SPACING.textMargin,
  },
  butterTitle: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 40,
    lineHeight: 43,
    letterSpacing: -1.2,
    color: BRAND_COLORS.black,
    textAlign: 'left',
  },
  butterCardTitle: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 22,
    lineHeight: 25,
    letterSpacing: -0.66,
    color: BRAND_COLORS.black,
    textAlign: 'left',
  },
  butterCompactText: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 24,
    lineHeight: 28,
    color: BRAND_COLORS.black,
    textAlign: 'center',
    alignSelf: 'center',
    marginBottom: 'auto',
    marginTop: 'auto',
  },
  fallbackSurface: {
    backgroundColor: '#2A241E',
    justifyContent: 'flex-end',
    padding: SPACING.textMargin,
    gap: 4,
  },
  fallbackInitial: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 22,
    color: BRAND_COLORS.white,
    textAlign: 'center',
    marginTop: 'auto',
    marginBottom: 'auto',
  },
  fallbackTitle: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 22,
    lineHeight: 27,
    letterSpacing: -0.44,
    color: BRAND_COLORS.white,
  },
  fallbackBody: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 17,
    lineHeight: 22,
    color: BRAND_COLORS.dim,
  },
  loadingOverlay: {
    backgroundColor: 'rgba(23, 22, 20, 0.56)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  loadingText: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 16,
    lineHeight: 21,
    color: BRAND_COLORS.dim,
  },
});
