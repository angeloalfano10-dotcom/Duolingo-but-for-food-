import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Body, Heading, PrimaryButton, SIZES, SPACING, useDinnerTheme } from '@/ui';
import type { ScreenLoadState } from './types';

export interface StateViewProps {
  state: Exclude<ScreenLoadState, 'ready'>;
  title?: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}

const DEFAULT_COPY: Record<
  Exclude<ScreenLoadState, 'ready'>,
  { title: string; message: string; actionLabel: string }
> = {
  loading: {
    title: 'One second…',
    message: 'Getting your recipes ready.',
    actionLabel: '',
  },
  empty: {
    title: 'Nothing here yet',
    message: 'Save your first recipe and we’ll keep every tweak.',
    actionLabel: 'Add a dish',
  },
  error: {
    title: 'That didn’t load',
    message: 'Something went sideways on our end. Give it another go.',
    actionLabel: 'Try again',
  },
  offline: {
    title: 'You’re offline',
    message: 'We’ve kept your saved dishes here. Changes will sync when you’re back.',
    actionLabel: 'Keep going',
  },
};

/**
 * Plain, card-free state view in Butterthumb's warm voice.
 * No boxes, borders, or divider lines.
 */
export function StateView({
  state,
  title,
  message,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
}: StateViewProps) {
  const { colors } = useDinnerTheme();
  const copy = DEFAULT_COPY[state];
  const resolvedTitle = title ?? copy.title;
  const resolvedMessage = message ?? copy.message;
  const resolvedAction = actionLabel ?? copy.actionLabel;

  return (
    <View
      style={styles.container}
      accessibilityRole={state === 'error' ? 'alert' : 'text'}
      accessibilityLabel={`${resolvedTitle}. ${resolvedMessage}`}
    >
      {state === 'loading' ? (
        <ActivityIndicator size="small" color={colors.textPrimary} style={styles.spinner} />
      ) : null}

      <Heading style={styles.title}>{resolvedTitle}</Heading>
      <Body tone="secondary" style={styles.message}>
        {resolvedMessage}
      </Body>

      {state !== 'loading' && onAction && resolvedAction ? (
        <View style={styles.actions}>
          <PrimaryButton label={resolvedAction} onPress={onAction} />
        </View>
      ) : null}

      {secondaryLabel && onSecondary ? (
        <Pressable
          onPress={onSecondary}
          accessibilityRole="button"
          accessibilityLabel={secondaryLabel}
          style={({ pressed }) => [styles.secondaryButton, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Body tone="secondary" weight="semibold">
            {secondaryLabel}
          </Body>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.sm,
  },
  spinner: {
    alignSelf: 'flex-start',
    marginBottom: SPACING.sm,
  },
  title: {
    textAlign: 'left',
  },
  message: {
    textAlign: 'left',
    maxWidth: 320,
  },
  actions: {
    flexDirection: 'row',
    marginTop: SPACING.xl,
  },
  secondaryButton: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    marginTop: SPACING.xs,
  },
});
