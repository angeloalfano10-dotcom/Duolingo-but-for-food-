import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useDinnerTheme } from './ThemeProvider';
import { FONT_FAMILY, SPACING } from './tokens';

export interface InsightNoteProps {
  /** Plain-language note copy (alternative to children) */
  text?: string;
  /** Optional short lead-in label, e.g. "Why" or "Oven note" */
  label?: string;
  /** Accent bar emphasis; defaults to `butter` */
  tone?: 'butter' | 'subtle';
  /** Custom VoiceOver label; defaults to label + text when provided */
  accessibilityLabel?: string;
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * Quiet, unboxed contextual learning/pattern callout (BRAND.md v4.2).
 * Left butter-accent bar + Geist text, with zero card border, fill, or badge clutter.
 * Used for "Why" lines, cross-dish oven quirks, and scaling warnings.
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
  const barColor = tone === 'butter' ? colors.changedAmount : colors.textSecondary;
  const computedA11y =
    accessibilityLabel ??
    (text ? (label ? `${label}. ${text}` : text) : undefined);

  return (
    <View
      accessible={Boolean(computedA11y)}
      accessibilityRole="text"
      accessibilityLabel={computedA11y}
      style={[styles.container, style]}
    >
      <View style={[styles.bar, { backgroundColor: barColor }]} />
      <View style={styles.content}>
        {label ? (
          <Text allowFontScaling style={[styles.label, { color: barColor }]}>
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
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: SPACING.xs,
  },
  bar: {
    width: 3,
    borderRadius: 2,
    marginRight: SPACING.md,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
  },
  label: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 13,
    lineHeight: 17,
    letterSpacing: -0.1,
    marginBottom: 2,
  },
  body: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 15,
    lineHeight: 21,
    letterSpacing: -0.12,
  },
});
