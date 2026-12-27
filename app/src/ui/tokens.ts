/**
 * Butterthumb design tokens — restored from the 1.2 visual language.
 *
 * - Typography: Geist Regular (400) and SemiBold (600) ONLY.
 * - Palette: ink #1A1B1E, paper #F4F3F1, hot #993300, alarm #B3261A,
 *   glow #FFC5A0, dusk #22242D and the pale grey table light.
 * - Surfaces are the table, glass controls and circular plates — no cards or divider boxes.
 * - Motion: short springs, 0.96 press scale, gentle fades.
 */

export type ThemeMode = 'dark' | 'light';

export type FoodPresetId = 'roast-chicken' | 'prawn-spaghetti' | 'chickpea-curry';

/** Restored 1.2 palette plus compatibility aliases used by existing screens. */
export const BRAND_COLORS = {
  white: '#FFFFFF',
  black: '#1A1B1E',
  ink: '#1A1B1E',
  softInk: 'rgba(26, 27, 30, 0.82)',
  paper: '#F4F3F1',
  hot: '#993300',
  alarm: '#B3261A',
  glow: '#FFC5A0',
  dusk: '#22242D',
  tableLight: '#CCC9C7',
  tableShade: '#A8A8B0',
  butter: '#FFD257',
  dim: 'rgba(255, 255, 255, 0.72)',
  dimLight: 'rgba(26, 27, 30, 0.62)',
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
      backdropTop: '#3A342E',
      backdropMid: '#2C2A2B',
      backdropBottom: '#22242D',
      glow: 'rgba(255, 197, 160, 0.18)',
    },
    light: {
      backdropTop: '#CCC9C7',
      backdropMid: '#BCBABD',
      backdropBottom: '#A8A8B0',
      glow: 'rgba(255, 245, 235, 0.34)',
    },
  },
  'prawn-spaghetti': {
    id: 'prawn-spaghetti',
    name: 'Prawn spaghetti',
    subtitle: 'Deep terracotta',
    dominantHex: '#3B2018',
    highlightHex: '#C96A4B',
    dark: {
      backdropTop: '#3A2E2A',
      backdropMid: '#2C2829',
      backdropBottom: '#22242D',
      glow: 'rgba(255, 197, 160, 0.15)',
    },
    light: {
      backdropTop: '#CCC9C7',
      backdropMid: '#BCBABD',
      backdropBottom: '#A8A8B0',
      glow: 'rgba(255, 245, 235, 0.30)',
    },
  },
  'chickpea-curry': {
    id: 'chickpea-curry',
    name: 'Chickpea curry',
    subtitle: 'Golden ochre',
    dominantHex: '#6E4B16',
    highlightHex: '#E0B24C',
    dark: {
      backdropTop: '#37312B',
      backdropMid: '#2B292A',
      backdropBottom: '#22242D',
      glow: 'rgba(255, 197, 160, 0.16)',
    },
    light: {
      backdropTop: '#CCC9C7',
      backdropMid: '#BCBABD',
      backdropBottom: '#A8A8B0',
      glow: 'rgba(255, 245, 235, 0.32)',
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
  /** Glass floating control fill */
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
    black: BRAND_COLORS.ink,
    butter: BRAND_COLORS.glow,
    dim: BRAND_COLORS.dim,
    textPrimary: BRAND_COLORS.white,
    textSecondary: 'rgba(255, 255, 255, 0.72)',
    textOnPhoto: BRAND_COLORS.white,
    textOnPhotoDim: 'rgba(255, 255, 255, 0.72)',
    textOnButter: BRAND_COLORS.white,
    mainButtonBg: BRAND_COLORS.paper,
    mainButtonText: BRAND_COLORS.ink,
    glassFill: 'rgba(255, 255, 255, 0.12)',
    glassFallback: '#2A2C35',
    glassBorder: 'rgba(255, 255, 255, 0.18)',
    selectedTabTint: BRAND_COLORS.paper,
    unselectedTabTint: 'rgba(255, 255, 255, 0.70)',
    checkboxBorder: 'rgba(255, 255, 255, 0.45)',
    checkboxCheckedBg: BRAND_COLORS.paper,
    checkboxCheckmark: BRAND_COLORS.ink,
    changedAmount: BRAND_COLORS.glow,
    previousAmount: 'rgba(255, 255, 255, 0.56)',
    progressTrack: 'rgba(255, 255, 255, 0.22)',
    progressFill: BRAND_COLORS.white,
  },
  light: {
    white: BRAND_COLORS.white,
    black: BRAND_COLORS.ink,
    butter: BRAND_COLORS.ink,
    dim: BRAND_COLORS.dimLight,
    textPrimary: BRAND_COLORS.ink,
    textSecondary: BRAND_COLORS.dimLight,
    textOnPhoto: BRAND_COLORS.white,
    textOnPhotoDim: BRAND_COLORS.dim,
    textOnButter: BRAND_COLORS.ink,
    mainButtonBg: BRAND_COLORS.ink,
    mainButtonText: BRAND_COLORS.paper,
    glassFill: 'rgba(255, 255, 255, 0.55)',
    glassFallback: '#EFECE8',
    glassBorder: 'rgba(26, 27, 30, 0.10)',
    selectedTabTint: BRAND_COLORS.ink,
    unselectedTabTint: 'rgba(26, 27, 30, 0.62)',
    checkboxBorder: 'rgba(26, 27, 30, 0.40)',
    checkboxCheckedBg: BRAND_COLORS.ink,
    checkboxCheckmark: BRAND_COLORS.paper,
    changedAmount: BRAND_COLORS.hot,
    previousAmount: 'rgba(26, 27, 30, 0.45)',
    progressTrack: 'rgba(26, 27, 30, 0.16)',
    progressFill: BRAND_COLORS.ink,
  },
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  /** 1.2 control horizontal margin */
  controlMargin: 20,
  /** 1.2 text horizontal margin */
  textMargin: 24,
  xxl: 24,
  xxxl: 32,
  huge: 44,
} as const;

export const SIZES = {
  /** 1.2 main button height */
  mainButtonHeight: 62,
  /** 1.2 floating round glass control */
  glassControl: 52,
  /** Minimum accessible touch target */
  minTouchTarget: 44,
} as const;

export const RADII = {
  xs: 6,
  sm: 10,
  field: 17,
  chip: 16,
  alert: 22,
  button: 24,
  /** 1.2 large photo corners */
  photoLarge: 22,
  calendarPhoto: 15,
  sheet: 38,
  pill: 999,
} as const;

export const BACKDROP_BLUR = {
  radius: 64,
  brightnessOverlayAlpha: 0.53,
  saturationFactor: 1.5,
} as const;

/**
 * Geist Regular (400) and SemiBold (600) ONLY.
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
 * Restored 1.2 type scale:
 * - Title / Display: semibold 40–60 with tight tracking (-4.5%)
 * - Heading: semibold 27, tracking -1.1
 * - Body: regular 18, tight -0.2, comfortable line height
 * - Caption: regular 15
 */
export const TYPOGRAPHY: Record<
  'display' | 'title' | 'heading' | 'body' | 'caption' | 'timer' | 'amount',
  TypeSpec
> = {
  display: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 44,
    lineHeight: 47,
    letterSpacing: -1.98,
  },
  title: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 40,
    lineHeight: 43,
    letterSpacing: -1.8,
  },
  heading: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 27,
    lineHeight: 32,
    letterSpacing: -1.1,
  },
  body: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 25,
    letterSpacing: -0.2,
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
    letterSpacing: -3,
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
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 8,
  },
} as const;

export const MOTION = {
  fast: 140,
  normal: 220,
  slow: 360,
  backdropFade: 380,
} as const;
