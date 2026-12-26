import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Body,
  Caption,
  DinnerBackdrop,
  PrimaryButton,
  SPACING,
  Title,
  useDinnerTheme,
} from '@/ui';
import type { ScreenViewState } from './types';

export interface StateViewProps {
  state: Exclude<ScreenViewState, 'ready'>;
  title?: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
  presetId?: 'roast-chicken' | 'prawn-spaghetti' | 'chickpea-curry';
  noPhoto?: boolean;
}

const DEFAULT_COPY: Record<
  Exclude<ScreenViewState, 'ready'>,
  { title: string; message: string; actionLabel: string }
> = {
  loading: {
    title: 'Checking tonight…',
    message: 'Won’t be a second.',
    actionLabel: 'Cancel',
  },
  empty: {
    title: 'Nothing saved yet',
    message: 'Add a dish you like and we’ll remember it for next time.',
    actionLabel: 'Add a dish',
  },
  error: {
    title: 'Something tripped up',
    message: "Couldn't load this right now. Give it another go.",
    actionLabel: 'Try again',
  },
  offline: {
    title: "You're offline",
    message: 'No signal at the moment. Your saved dishes are still here.',
    actionLabel: 'Use saved dishes',
  },
};

/**
 * Shared warm, card-free state view for loading, empty, error, and offline states.
 */
export function StateView({
  state,
  title,
  message,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondaryAction,
  presetId,
  noPhoto = false,
}: StateViewProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useDinnerTheme();
  const copy = DEFAULT_COPY[state];
  const primaryTone = noPhoto ? 'onButter' : 'primary';
  const secondaryTone = noPhoto ? 'onButter' : 'secondary';

  return (
    <DinnerBackdrop preset={presetId} noPhoto={noPhoto}>
      <View
        style={[
          styles.container,
          {
            paddingTop: insets.top + SPACING.huge,
            paddingBottom: insets.bottom + 116,
          },
        ]}
      >
        <View style={styles.textBlock}>
          {state === 'loading' ? (
            <ActivityIndicator
              size="small"
              color={noPhoto ? colors.textOnButter : colors.textPrimary}
              style={styles.spinner}
              accessibilityLabel="Loading"
            />
          ) : null}
          <Title tone={primaryTone}>{title ?? copy.title}</Title>
          <Body tone={secondaryTone}>{message ?? copy.message}</Body>
        </View>

        <View style={styles.actions}>
          {state !== 'loading' && onAction ? (
            <View style={styles.ctaRow}>
              <PrimaryButton
                label={actionLabel ?? copy.actionLabel}
                onPress={onAction}
                variant={noPhoto ? 'main' : 'photo'}
              />
            </View>
          ) : null}

          {secondaryLabel && onSecondaryAction ? (
            <Pressable
              onPress={onSecondaryAction}
              accessibilityRole="button"
              accessibilityLabel={secondaryLabel}
              style={styles.secondaryButton}
            >
              <Caption tone={secondaryTone} weight="semibold">
                {secondaryLabel}
              </Caption>
            </Pressable>
          ) : null}
        </View>
      </View>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'flex-end',
    gap: SPACING.xxl,
  },
  textBlock: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.sm,
  },
  spinner: {
    alignSelf: 'flex-start',
    marginBottom: SPACING.sm,
  },
  actions: {
    gap: SPACING.md,
  },
  ctaRow: {
    paddingHorizontal: SPACING.controlMargin,
    flexDirection: 'row',
  },
  secondaryButton: {
    minHeight: 44,
    paddingHorizontal: SPACING.textMargin,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
