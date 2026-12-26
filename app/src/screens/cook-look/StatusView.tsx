import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, WifiOff } from 'lucide-react-native';
import {
  Body,
  BRAND_COLORS,
  DinnerBackdrop,
  IconCircleButton,
  PrimaryButton,
  SIZES,
  SPACING,
  Title,
  useDinnerTheme,
} from '@/ui';
import type { ScreenDataState } from './types';

export interface StatusViewProps {
  state: Exclude<ScreenDataState, 'ready'>;
  dominantHex?: string;
  context: 'cook' | 'look';
  onBack: () => void;
  onRetry?: () => void;
}

const COPY: Record<
  'cook' | 'look',
  Record<Exclude<ScreenDataState, 'ready'>, { title: string; body: string; cta?: string }>
> = {
  cook: {
    loading: {
      title: 'Getting the timer ready',
      body: 'Just a second while we pull up the steps.',
    },
    empty: {
      title: 'Nothing cooking yet',
      body: "Pick a dish from Tonight and we'll keep time with you.",
      cta: 'Back to Tonight',
    },
    error: {
      title: "Couldn't load this step",
      body: 'Your timer is safe. Give it another go in a moment.',
      cta: 'Try again',
    },
    offline: {
      title: "You're offline",
      body: "Timers still work without signal. We'll sync when you're back.",
      cta: 'Keep cooking',
    },
  },
  look: {
    loading: {
      title: 'Opening the camera',
      body: 'Give us a second to get set.',
    },
    empty: {
      title: 'Nothing to check yet',
      body: "Start cooking a dish first, then come back when you'd like a look.",
      cta: 'Go back',
    },
    error: {
      title: "Couldn't read that photo",
      body: "It's probably the light or a bit of motion. Try one more shot.",
      cta: 'Try again',
    },
    offline: {
      title: "You're offline",
      body: 'Look needs signal to check a photo. Keep an eye on the pan for now.',
      cta: 'Back to timer',
    },
  },
};

export function StatusView({
  state,
  dominantHex = '#5E3A1E',
  context,
  onBack,
  onRetry,
}: StatusViewProps) {
  const { isDark } = useDinnerTheme();
  const content = COPY[context][state];
  const iconColor = isDark ? BRAND_COLORS.white : BRAND_COLORS.black;

  return (
    <DinnerBackdrop tintHex={dominantHex}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <IconCircleButton
            size={SIZES.minTouchTarget}
            variant="glass"
            onPress={onBack}
            accessibilityLabel="Close"
            icon={<ArrowLeft size={20} color={iconColor} strokeWidth={2} />}
          />
        </View>

        <View style={styles.body}>
          {state === 'loading' ? (
            <ActivityIndicator
              size="large"
              color={isDark ? BRAND_COLORS.white : BRAND_COLORS.black}
              style={styles.indicator}
            />
          ) : state === 'offline' ? (
            <WifiOff
              size={32}
              color={isDark ? BRAND_COLORS.white : BRAND_COLORS.black}
              style={styles.indicator}
            />
          ) : null}

          <Title tone="primary" accessibilityRole="header">
            {content.title}
          </Title>
          <Body tone="secondary" style={styles.message}>
            {content.body}
          </Body>
        </View>

        <View style={styles.footer}>
          {content.cta ? (
            <PrimaryButton
              label={content.cta}
              onPress={state === 'empty' || state === 'offline' ? onBack : (onRetry ?? onBack)}
            />
          ) : (
            <Pressable
              onPress={onBack}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              style={styles.cancelLink}
            >
              <Body tone="secondary">Cancel</Body>
            </Pressable>
          )}
        </View>
      </SafeAreaView>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    justifyContent: 'space-between',
  },
  header: {
    paddingHorizontal: SPACING.controlMargin,
    paddingTop: SPACING.sm,
    flexDirection: 'row',
    alignItems: 'center',
  },
  body: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.md,
  },
  indicator: {
    alignSelf: 'flex-start',
    marginBottom: SPACING.xs,
  },
  message: {
    maxWidth: 320,
  },
  footer: {
    paddingHorizontal: SPACING.controlMargin,
    paddingBottom: SPACING.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelLink: {
    minHeight: SIZES.minTouchTarget,
    minWidth: SIZES.minTouchTarget,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
  },
});
