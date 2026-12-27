import React from 'react';
import { Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';
import { useDinnerTheme } from './ThemeProvider';
import { BRAND_COLORS, FONT_FAMILY, type FontWeightToken, TYPOGRAPHY } from './tokens';

export type TextTone =
  | 'primary'
  | 'secondary'
  | 'onPhoto'
  | 'onPhotoDim'
  | 'onButter'
  | 'butter'
  | 'hot'
  | 'alarm'
  | 'glow'
  | 'ink'
  | 'paper';

export interface BaseTextProps extends RNTextProps {
  tone?: TextTone;
  weight?: FontWeightToken;
  tabular?: boolean;
  align?: TextStyle['textAlign'];
}

function useToneColor(tone: TextTone): string {
  const { colors } = useDinnerTheme();
  switch (tone) {
    case 'secondary':
      return colors.textSecondary;
    case 'onPhoto':
      return colors.textOnPhoto;
    case 'onPhotoDim':
      return colors.textOnPhotoDim;
    case 'onButter':
      return colors.textOnButter;
    case 'butter':
    case 'glow':
      return colors.changedAmount;
    case 'hot':
      return BRAND_COLORS.hot;
    case 'alarm':
      return BRAND_COLORS.alarm;
    case 'ink':
      return BRAND_COLORS.ink;
    case 'paper':
      return BRAND_COLORS.paper;
    case 'primary':
    default:
      return colors.textPrimary;
  }
}

function createPrimitive(variant: keyof typeof TYPOGRAPHY, defaultWeight: FontWeightToken) {
  const spec = TYPOGRAPHY[variant];

  return function ButterthumbText({
    tone = 'primary',
    weight = defaultWeight,
    tabular = Boolean(spec.tabular),
    align = 'left',
    allowFontScaling = true,
    style,
    ...rest
  }: BaseTextProps) {
    const color = useToneColor(tone);
    const resolvedStyle: TextStyle = {
      fontFamily: FONT_FAMILY[weight],
      fontSize: spec.fontSize,
      lineHeight: spec.lineHeight,
      letterSpacing: spec.letterSpacing,
      color,
      textAlign: align,
      ...(tabular ? { fontVariant: ['tabular-nums'] } : null),
    };

    return (
      <RNText
        allowFontScaling={allowFontScaling}
        {...rest}
        style={[resolvedStyle, style]}
      />
    );
  };
}

export const Display = createPrimitive('display', 'semibold');
export const Title = createPrimitive('title', 'semibold');
export const Heading = createPrimitive('heading', 'semibold');
export const Body = createPrimitive('body', 'regular');
export const Caption = createPrimitive('caption', 'regular');
export const Timer = createPrimitive('timer', 'semibold');
export const Amount = createPrimitive('amount', 'regular');
