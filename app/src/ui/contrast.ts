/**
 * Pure WCAG 2.1 luminance, contrast ratio, and scrim opacity math for TheStill (S2).
 * Zero React Native imports so it can be unit-verified directly in Node.
 */

export interface RGB {
  r: number;
  g: number;
  b: number;
}

/** WCAG AA contrast for normal/body text */
export const WCAG_AA_TEXT = 4.5;
/** WCAG AA contrast for large titles (>= 24pt / 40-52pt per BRAND.md) */
export const WCAG_AA_LARGE = 3.0;
export const DEFAULT_OVERLAY_TEXT_HEX = '#FFFFFF';

export function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function hexToRgb(hex: string): RGB {
  const cleaned = hex.trim().replace(/^#/, '');
  const expanded =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : cleaned;

  if (expanded.length !== 6) {
    throw new Error(`Invalid hex color: "${hex}"`);
  }

  const r = parseInt(expanded.slice(0, 2), 16);
  const g = parseInt(expanded.slice(2, 4), 16);
  const b = parseInt(expanded.slice(4, 6), 16);

  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    throw new Error(`Invalid hex color: "${hex}"`);
  }

  return { r, g, b };
}

function srgbChannelToLinear(channel255: number): number {
  const s = clamp01(channel255 / 255);
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** WCAG 2.1 relative luminance in [0, 1]. */
export function getRelativeLuminance(input: string | RGB): number {
  const { r, g, b } = typeof input === 'string' ? hexToRgb(input) : input;
  const lr = srgbChannelToLinear(r);
  const lg = srgbChannelToLinear(g);
  const lb = srgbChannelToLinear(b);
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

/** WCAG 2.1 contrast ratio in [1, 21]. */
export function getContrastRatio(foreground: string | RGB, background: string | RGB): number {
  const l1 = getRelativeLuminance(foreground);
  const l2 = getRelativeLuminance(background);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Composites an RGBA scrim (`scrim` at `alpha`) over an opaque `backdrop` RGB color. */
export function compositeOver(scrim: RGB, alpha: number, backdrop: RGB): RGB {
  const a = clamp01(alpha);
  return {
    r: Math.round(scrim.r * a + backdrop.r * (1 - a)),
    g: Math.round(scrim.g * a + backdrop.g * (1 - a)),
    b: Math.round(scrim.b * a + backdrop.b * (1 - a)),
  };
}

export interface ScrimComputation {
  /** Minimum opacity in [minOpacity, maxOpacity] needed for target contrast */
  opacity: number;
  /** Contrast ratio before applying the scrim */
  rawContrast: number;
  /** Guaranteed contrast ratio after compositing the scrim */
  effectiveContrast: number;
  /** True when the effective contrast meets or exceeds the target */
  passes: boolean;
}

export interface ComputeScrimOptions {
  /** Target WCAG contrast ratio (default 4.5 for AA normal text; use 3.0 for large titles) */
  minContrast?: number;
  /** Scrim base color (default #171614 Butterthumb black) */
  scrimHex?: string;
  /** Overlay text color (default #FFFFFF Butterthumb white) */
  textHex?: string;
  /** Minimum floor opacity so edges feel softly grounded even on dark dishes */
  minOpacity?: number;
  /** Maximum cap opacity */
  maxOpacity?: number;
}

/**
 * Computes the minimum dark scrim opacity over a sampled photo colour so that
 * overlaid white text achieves at least `minContrast` (default 4.5:1 WCAG AA).
 */
export function computeScrimOpacity(
  backgroundHex: string,
  options: ComputeScrimOptions = {}
): ScrimComputation {
  const {
    minContrast = WCAG_AA_TEXT,
    scrimHex = '#171614',
    textHex = DEFAULT_OVERLAY_TEXT_HEX,
    minOpacity = 0.24,
    maxOpacity = 0.92,
  } = options;

  const bgRgb = hexToRgb(backgroundHex);
  const scrimRgb = hexToRgb(scrimHex);
  const textRgb = hexToRgb(textHex);

  const rawContrast = getContrastRatio(textRgb, bgRgb);
  const floorAlpha = clamp01(minOpacity);
  const ceilAlpha = Math.max(floorAlpha, clamp01(maxOpacity));

  const floorContrast = getContrastRatio(textRgb, compositeOver(scrimRgb, floorAlpha, bgRgb));
  if (floorContrast >= minContrast) {
    return {
      opacity: round2(floorAlpha),
      rawContrast: round2(rawContrast),
      effectiveContrast: round2(floorContrast),
      passes: true,
    };
  }

  let low = floorAlpha;
  let high = ceilAlpha;
  let bestAlpha = ceilAlpha;
  let bestContrast = getContrastRatio(textRgb, compositeOver(scrimRgb, ceilAlpha, bgRgb));

  for (let i = 0; i < 24; i += 1) {
    const mid = (low + high) / 2;
    const ratio = getContrastRatio(textRgb, compositeOver(scrimRgb, mid, bgRgb));
    if (ratio >= minContrast) {
      bestAlpha = mid;
      bestContrast = ratio;
      high = mid;
    } else {
      low = mid;
    }
  }

  // Round up to 2 decimals so rounded opacity never drops below minContrast.
  const roundedAlpha = Math.min(ceilAlpha, Math.ceil(bestAlpha * 100) / 100);
  const finalContrast = getContrastRatio(textRgb, compositeOver(scrimRgb, roundedAlpha, bgRgb));

  return {
    opacity: round2(roundedAlpha),
    rawContrast: round2(rawContrast),
    effectiveContrast: round2(Math.max(finalContrast, bestContrast)),
    passes: finalContrast >= minContrast,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function rgbaString(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${clamp01(alpha).toFixed(2)})`;
}
