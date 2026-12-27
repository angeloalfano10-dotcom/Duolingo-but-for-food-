import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useDinnerTheme } from './ThemeProvider';
import { FONT_FAMILY } from './tokens';

export interface InsightNoteProps {
  text?: string;
  label?: string;
  tone?: 'butter' | 'subtle';
  accessibilityLabel?: string;
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * Quiet, unboxed contextual note from 1.2. The lead-in is the accent colour
 * (glow on dusk, hot on the table); the body stays calm secondary ink.
 */
export function InsightNote({
  text,
  label,
  tone = 'butter',
  accessibilityLabel,
  children,
  style,
}: InsightNoteProps) {
  const { colors } = useDinnerTheme();
  const leadColor = tone === 'butter' ? colors.changedAmount : colors.textSecondary;
  const computedA11y =
    accessibilityLabel ?? (text ? (label ? `${label}. ${text}` : text) : undefined);

  return (
    <View
      accessible={Boolean(computedA11y)}
      accessibilityRole="text"
      accessibilityLabel={computedA11y}
      style={[styles.container, style]}
    >
      {label ? (
        <Text allowFontScaling style={[styles.label, { color: leadColor }]}>
          {label}
        </Text>
      ) : null}
      {text ? (
        <Text allowFontScaling style={[styles.body, { color: colors.textSecondary }]}>
          {text}
        </Text>
      ) : (
        children
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: 5,
    gap: 2,
  },
  label: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 16,
    lineHeight: 21,
    letterSpacing: -0.25,
  },
  body: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 16,
    lineHeight: 22,
    letterSpacing: -0.16,
  },
});
