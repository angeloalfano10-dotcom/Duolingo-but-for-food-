import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { Body, Caption, Heading, SIZES, SPACING, useDinnerTheme } from '@/ui';

export interface StateViewProps {
  mode: 'loading' | 'empty' | 'error';
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
}

/**
 * Card-free, divider-free state view in Butterthumb's warm voice.
 */
export function StateView({
  mode,
  title,
  body,
  actionLabel,
  onAction,
}: StateViewProps) {
  const { colors } = useDinnerTheme();

  return (
    <View
      style={styles.container}
      accessibilityLiveRegion={mode === 'error' ? 'assertive' : 'polite'}
    >
      {mode === 'loading' ? (
        <ActivityIndicator
          size="small"
          color={colors.textPrimary}
          style={styles.spinner}
          accessibilityLabel={title}
        />
      ) : null}

      <Heading>{title}</Heading>
      <Body tone="secondary" style={styles.body}>
        {body}
      </Body>

      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          style={({ pressed }) => [
            styles.actionButton,
            { opacity: pressed ? 0.65 : 1 },
          ]}
        >
          <Caption
            weight="semibold"
            style={{ color: colors.changedAmount }}
          >
            {actionLabel}
          </Caption>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: SPACING.xxxl,
    gap: SPACING.sm,
    alignItems: 'flex-start',
  },
  spinner: {
    marginBottom: SPACING.xs,
  },
  body: {
    maxWidth: 320,
  },
  actionButton: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
    paddingRight: SPACING.lg,
    marginTop: SPACING.xs,
  },
});
