/**
 * Butterthumb Design Tokens (BRAND.md v4.2)
 *
 * - Exact palette: white #FFFFFF, black #171614, butter #FFD257, dim rgba(255,255,255,0.72).
 * - Everything else comes from dinner (blurred dish photo: radius 64, ~47% brightness, 150% saturation).
 * - Typography: Geist Regular (400) and SemiBold (600) ONLY. No Geist Mono, no bold/heavy/widened.
 * - Layout: 26 text margins, 22 control margins, 32-36 large photo corners, 15 calendar corners.
 * - No cards, divider lines, badges, or boxes around text.
 */

export type ThemeMode = 'dark' | 'light';

export type FoodPresetId = 'roast-chicken' | 'prawn-spaghetti' | 'chickpea-curry';

/** Official BRAND.md v4.2 colour tokens */
export const BRAND_COLORS = {
  white: '#FFFFFF',
  black: '#171614',
  butter: '#FFD257',
  dim: 'rgba(255, 255, 255, 0.72)',
  dimLight: 'rgba(23, 22, 20, 0.68)',
} as const;

export interface FoodAccentPalette {
  id: FoodPresetId;
  name: string;
  subtitle: string;
  /** Dominant colour derived from the dish photo */
  dominantHex: string;
  highlightHex: string;
  dark: {
    backdropTop: string;
    backdropMid: string;
    backdropBottom: string;
    glow: string;
  };
  light: {
    backdropTop: string;
    backdropMid: string;
    backdropBottom: string;
    glow: string;
  };
}

export const FOOD_ACCENTS: Record<FoodPresetId, FoodAccentPalette> = {
  'roast-chicken': {
    id: 'roast-chicken',
    name: 'Roast chicken',
    subtitle: 'Warm amber',
    dominantHex: '#5E3A1E',
    highlightHex: '#D8964C',
    dark: {
      backdropTop: '#6A401E',
      backdropMid: '#3A2414',
      backdropBottom: '#1F150E',
      glow: 'rgba(216, 150, 76, 0.28)',
    },
    light: {
      backdropTop: '#F4DFC4',
      backdropMid: '#FAF0E2',
      backdropBottom: '#FFF8EE',
      glow: 'rgba(216, 150, 76, 0.20)',
    },
  },
  'prawn-spaghetti': {
    id: 'prawn-spaghetti',
    name: 'Prawn spaghetti',
    subtitle: 'Deep terracotta',
    dominantHex: '#3B2018',
    highlightHex: '#C96A4B',
    dark: {
      backdropTop: '#562B1D',
      backdropMid: '#2E1A13',
      backdropBottom: '#1A110D',
      glow: 'rgba(201, 106, 75, 0.26)',
    },
    light: {
      backdropTop: '#F2DDD4',
      backdropMid: '#F8ECE6',
      backdropBottom: '#FFF8F5',
      glow: 'rgba(201, 106, 75, 0.18)',
    },
  },
  'chickpea-curry': {
    id: 'chickpea-curry',
    name: 'Chickpea curry',
    subtitle: 'Golden ochre',
    dominantHex: '#6E4B16',
    highlightHex: '#E0B24C',
    dark: {
      backdropTop: '#785216',
      backdropMid: '#402C0D',
      backdropBottom: '#211709',
      glow: 'rgba(224, 178, 76, 0.26)',
    },
    light: {
      backdropTop: '#F6E8BF',
      backdropMid: '#FBF3DC',
      backdropBottom: '#FFFBF2',
      glow: 'rgba(224, 178, 76, 0.22)',
    },
  },
};

export const FOOD_ACCENT_LIST: readonly FoodAccentPalette[] = [
  FOOD_ACCENTS['roast-chicken'],
  FOOD_ACCENTS['prawn-spaghetti'],
  FOOD_ACCENTS['chickpea-curry'],
] as const;

export interface ThemeColors {
  white: string;
  black: string;
  butter: string;
  dim: string;
  textPrimary: string;
  textSecondary: string;
  textOnPhoto: string;
  textOnPhotoDim: string;
  textOnButter: string;
  mainButtonBg: string;
  mainButtonText: string;
  /** Glass floating control fill over photos */
  glassFill: string;
  /** Solid fallback when Reduce Transparency is enabled */
  glassFallback: string;
  glassBorder: string;
  selectedTabTint: string;
  unselectedTabTint: string;
  checkboxBorder: string;
  checkboxCheckedBg: string;
  checkboxCheckmark: string;
  changedAmount: string;
  previousAmount: string;
  progressTrack: string;
  progressFill: string;
}

export const THEME_COLORS: Record<ThemeMode, ThemeColors> = {
  dark: {
    white: BRAND_COLORS.white,
    black: BRAND_COLORS.black,
    butter: BRAND_COLORS.butter,
    dim: BRAND_COLORS.dim,
    textPrimary: BRAND_COLORS.white,
    textSecondary: BRAND_COLORS.dim,
    textOnPhoto: BRAND_COLORS.white,
    textOnPhotoDim: BRAND_COLORS.dim,
    textOnButter: BRAND_COLORS.black,
    mainButtonBg: BRAND_COLORS.white,
    mainButtonText: BRAND_COLORS.black,
    glassFill: 'rgba(23, 22, 20, 0.42)',
    glassFallback: '#24211D',
    glassBorder: 'rgba(255, 255, 255, 0.18)',
    selectedTabTint: BRAND_COLORS.butter,
    unselectedTabTint: 'rgba(255, 255, 255, 0.78)',
    checkboxBorder: 'rgba(255, 255, 255, 0.45)',
    checkboxCheckedBg: BRAND_COLORS.butter,
    checkboxCheckmark: BRAND_COLORS.black,
    changedAmount: BRAND_COLORS.butter,
    previousAmount: 'rgba(255, 255, 255, 0.56)',
    progressTrack: 'rgba(255, 255, 255, 0.24)',
    progressFill: BRAND_COLORS.white,
  },
  light: {
    white: BRAND_COLORS.white,
    black: BRAND_COLORS.black,
    butter: BRAND_COLORS.butter,
    dim: BRAND_COLORS.dimLight,
    textPrimary: BRAND_COLORS.black,
    textSecondary: BRAND_COLORS.dimLight,
    textOnPhoto: BRAND_COLORS.white,
    textOnPhotoDim: BRAND_COLORS.dim,
    textOnButter: BRAND_COLORS.black,
    mainButtonBg: BRAND_COLORS.black,
    mainButtonText: BRAND_COLORS.white,
    glassFill: 'rgba(255, 255, 255, 0.58)',
    glassFallback: '#F4F1EA',
    glassBorder: 'rgba(23, 22, 20, 0.12)',
    selectedTabTint: BRAND_COLORS.black,
    unselectedTabTint: 'rgba(23, 22, 20, 0.62)',
    checkboxBorder: 'rgba(23, 22, 20, 0.34)',
    checkboxCheckedBg: BRAND_COLORS.butter,
    checkboxCheckmark: BRAND_COLORS.black,
    changedAmount: '#8A6300',
    previousAmount: 'rgba(23, 22, 20, 0.46)',
    progressTrack: 'rgba(23, 22, 20, 0.16)',
    progressFill: BRAND_COLORS.black,
  },
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  /** BRAND.md control horizontal margin */
  controlMargin: 22,
  /** BRAND.md text horizontal margin */
  textMargin: 26,
  xxl: 24,
  xxxl: 32,
  huge: 44,
} as const;

export const SIZES = {
  /** BRAND.md main button height: 60 */
  mainButtonHeight: 60,
  /** BRAND.md tab bar & round glass buttons: 60–64 */
  glassControl: 62,
  /** Minimum accessible touch target */
  minTouchTarget: 44,
} as const;

export const RADII = {
  xs: 6,
  sm: 10,
  /** BRAND.md calendar photo corners: 15 */
  calendarPhoto: 15,
  /** BRAND.md large photo corners: 32–36 */
  photoLarge: 34,
  pill: 999,
} as const;

/**
 * BRAND.md blurred background defaults:
 * radius 64, brightness ~47% (dark overlay 0.53), saturation 150%.
 */
export const BACKDROP_BLUR = {
  radius: 64,
  brightnessOverlayAlpha: 0.53,
  saturationFactor: 1.5,
} as const;

/**
 * Geist Regular (400) and SemiBold (600) ONLY.
 * No Geist Mono, no bold (700), no heavy, no light, no italic.
 */
export const FONT_FAMILY = {
  regular: 'Geist_400Regular',
  semibold: 'Geist_600SemiBold',
} as const;

export type FontWeightToken = 'regular' | 'semibold';

export interface TypeSpec {
  fontFamily: (typeof FONT_FAMILY)[FontWeightToken];
  fontSize: number;
  lineHeight: number;
  letterSpacing: number;
  tabular?: boolean;
}

/**
 * Exact BRAND.md v4.2 type scale:
 * - Display / Title: semibold 40–52, tracking -3%
 * - Heading: semibold 24–28
 * - Timer: semibold 100, tabular-nums
 * - Body: regular 17–21
 * - Caption: regular 15
 * - Amount: regular 18, tabular-nums
 */
export const TYPOGRAPHY: Record<
  'display' | 'title' | 'heading' | 'body' | 'caption' | 'timer' | 'amount',
  TypeSpec
> = {
  display: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 44,
    lineHeight: 46,
    letterSpacing: -1.32, // -3%
  },
  title: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 40,
    lineHeight: 43,
    letterSpacing: -1.2, // -3%
  },
  heading: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 22,
    lineHeight: 27,
    letterSpacing: -0.44,
  },
  body: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 25,
    letterSpacing: -0.18,
  },
  caption: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: -0.1,
  },
  timer: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 100,
    lineHeight: 104,
    letterSpacing: -3, // -3%
    tabular: true,
  },
  amount: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 24,
    letterSpacing: -0.15,
    tabular: true,
  },
};

export const ELEVATION = {
  glass: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.24,
    shadowRadius: 24,
    elevation: 10,
  },
} as const;

export const MOTION = {
  fast: 140,
  normal: 220,
  slow: 360,
  backdropFade: 380,
} as const;
