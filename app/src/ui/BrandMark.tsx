import React from 'react';
import Svg, { Defs, Ellipse, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { BRAND_COLORS } from './tokens';

export interface BrandMarkProps {
  /** Square icon pixel size */
  size?: number;
}

/**
 * Butterthumb app icon (BRAND.md v4.2):
 * A pat of butter (#FFD257) with a thumb pressed into it.
 * No letters, no fork, no chef's hat.
 */
export function BrandMark({ size = 56 }: BrandMarkProps) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      accessibilityRole="image"
      accessibilityLabel="Butterthumb icon"
    >
      <Defs>
        <LinearGradient id="btMarkBase" x1="12" y1="6" x2="88" y2="94" gradientUnits="userSpaceOnUse">
          <Stop offset="0%" stopColor="#FFDE78" />
          <Stop offset="55%" stopColor={BRAND_COLORS.butter} />
          <Stop offset="100%" stopColor="#EDBA34" />
        </LinearGradient>
        <RadialGradient id="btMarkGlow" cx="35%" cy="22%" r="60%">
          <Stop offset="0%" stopColor="#FFF2B8" stopOpacity="0.58" />
          <Stop offset="100%" stopColor={BRAND_COLORS.butter} stopOpacity="0" />
        </RadialGradient>
        <RadialGradient id="btMarkRecess" cx="52%" cy="54%" r="44%">
          <Stop offset="0%" stopColor="#DDA922" stopOpacity="0.62" />
          <Stop offset="70%" stopColor="#EDBD3A" stopOpacity="0.34" />
          <Stop offset="100%" stopColor={BRAND_COLORS.butter} stopOpacity="0" />
        </RadialGradient>
        <LinearGradient id="btMarkRim" x1="35" y1="26" x2="67" y2="77" gradientUnits="userSpaceOnUse">
          <Stop offset="0%" stopColor="#C99614" stopOpacity="0.55" />
          <Stop offset="50%" stopColor={BRAND_COLORS.butter} stopOpacity="0.06" />
          <Stop offset="100%" stopColor="#FFF5C4" stopOpacity="0.72" />
        </LinearGradient>
      </Defs>

      <Rect x="0" y="0" width="100" height="100" rx="22" fill="url(#btMarkBase)" />
      <Rect x="0" y="0" width="100" height="100" rx="22" fill="url(#btMarkGlow)" />

      <Ellipse
        cx="50"
        cy="51.5"
        rx="19.2"
        ry="25.6"
        transform="rotate(-12 50 51.5)"
        fill="url(#btMarkRecess)"
      />
      <Ellipse
        cx="50"
        cy="51.5"
        rx="18.8"
        ry="25.2"
        transform="rotate(-12 50 51.5)"
        stroke="url(#btMarkRim)"
        strokeWidth="1.2"
        fill="none"
      />
      <Ellipse
        cx="49.4"
        cy="49.8"
        rx="11"
        ry="15.4"
        transform="rotate(-12 49.4 49.8)"
        fill="#E3B12A"
        fillOpacity="0.22"
      />
    </Svg>
  );
}
