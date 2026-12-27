import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import {
  FOOD_ACCENTS,
  type FoodAccentPalette,
  type FoodPresetId,
  THEME_COLORS,
  type ThemeColors,
  type ThemeMode,
} from './tokens';

export interface DinnerThemeContextValue {
  mode: ThemeMode;
  isDark: boolean;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
  foodPresetId: FoodPresetId;
  setFoodPreset: (id: FoodPresetId) => void;
  foodAccent: FoodAccentPalette;
  /** Optional photo-derived dominant hex override for adaptive screens */
  customDominantHex: string | null;
  setCustomDominantHex: (hex: string | null) => void;
  /** iOS Accessibility: Reduce Transparency -> solid fallback instead of glass blur */
  reduceTransparency: boolean;
  /** iOS Accessibility: Reduce Motion -> plain fades only */
  reduceMotion: boolean;
  colors: ThemeColors;
  backdropPalette: FoodAccentPalette['dark'] | FoodAccentPalette['light'];
}

const DinnerThemeContext = createContext<DinnerThemeContextValue | null>(null);

export interface ThemeProviderProps {
  children: React.ReactNode;
  initialMode?: ThemeMode;
  initialFoodPreset?: FoodPresetId;
}

export function ThemeProvider({
  children,
  initialMode,
  initialFoodPreset = 'roast-chicken',
}: ThemeProviderProps) {
  const systemScheme = useColorScheme();
  // The 1.2 visual language is light at the table, with cooking and after-dinner on dusk.
  const resolvedInitial: ThemeMode = initialMode ?? 'light';

  const [mode, setModeState] = useState<ThemeMode>(resolvedInitial);
  const [foodPresetId, setFoodPresetId] = useState<FoodPresetId>(initialFoodPreset);
  const [customDominantHex, setCustomDominantHex] = useState<string | null>(null);
  const [reduceTransparency, setReduceTransparency] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let active = true;

    AccessibilityInfo.isReduceTransparencyEnabled?.()
      .then((enabled) => {
        if (active) setReduceTransparency(Boolean(enabled));
      })
      .catch(() => undefined);

    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReduceMotion(Boolean(enabled));
      })
      .catch(() => undefined);

    const rtSub = AccessibilityInfo.addEventListener(
      'reduceTransparencyChanged',
      (enabled) => setReduceTransparency(Boolean(enabled))
    );
    const rmSub = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      (enabled) => setReduceMotion(Boolean(enabled))
    );

    return () => {
      active = false;
      rtSub.remove();
      rmSub.remove();
    };
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
  }, []);

  const toggleMode = useCallback(() => {
    setModeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setFoodPreset = useCallback((id: FoodPresetId) => {
    setFoodPresetId(id);
    setCustomDominantHex(null);
  }, []);

  const value = useMemo<DinnerThemeContextValue>(() => {
    const foodAccent = FOOD_ACCENTS[foodPresetId];
    const baseBackdrop = mode === 'dark' ? foodAccent.dark : foodAccent.light;
    const backdropPalette =
      customDominantHex && mode === 'dark'
        ? { ...baseBackdrop, backdropTop: customDominantHex }
        : baseBackdrop;

    return {
      mode,
      isDark: mode === 'dark',
      setMode,
      toggleMode,
      foodPresetId,
      setFoodPreset,
      foodAccent,
      customDominantHex,
      setCustomDominantHex,
      reduceTransparency,
      reduceMotion,
      colors: THEME_COLORS[mode],
      backdropPalette,
    };
  }, [
    customDominantHex,
    foodPresetId,
    mode,
    reduceMotion,
    reduceTransparency,
    setFoodPreset,
    setMode,
    toggleMode,
  ]);

  return (
    <DinnerThemeContext.Provider value={value}>
      {children}
    </DinnerThemeContext.Provider>
  );
}

export function useDinnerTheme(): DinnerThemeContextValue {
  const ctx = useContext(DinnerThemeContext);
  if (!ctx) {
    throw new Error('useDinnerTheme must be used inside <ThemeProvider>.');
  }
  return ctx;
}
