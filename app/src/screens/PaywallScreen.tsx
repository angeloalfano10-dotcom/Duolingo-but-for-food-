import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Check, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Amount,
  Body,
  BRAND_COLORS,
  Caption,
  DinnerBackdrop,
  Display,
  Heading,
  IconCircleButton,
  PrimaryButton,
  SIZES,
  SPACING,
  triggerHaptic,
  useDinnerTheme,
} from '@/ui';

export type PaywallState = 'ready' | 'loading' | 'empty' | 'error' | 'offline';
type BillingPeriod = 'yearly' | 'monthly';

export interface PaywallScreenProps {
  initialState?: PaywallState;
}

const INCLUDED_ITEMS: readonly string[] = [
  'Unlimited recipes and living versions',
  'Ask about your pan while cooking',
  'Shared shopping list for your household',
] as const;

/**
 * S12 — Paywall.
 * Crystal-clear pricing placeholder, trial end date phrasing, and plain cancelling instructions.
 * Zero dark patterns, zero fake urgency, zero countdowns.
 * Live billing connects to RevenueCat in ChatGPT C10.
 */
export function PaywallScreen({ initialState = 'ready' }: PaywallScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useDinnerTheme();
  const [period, setPeriod] = useState<BillingPeriod>('yearly');
  const [status, setStatus] = useState<PaywallState>(initialState);
  const [feedback, setFeedback] = useState<string | null>(null);

  const isYearly = period === 'yearly';
  const priceLine = isYearly ? '£39.99 a year' : '£4.99 a month';
  const detailLine = isYearly
    ? 'About £3.33 a month. Renews yearly unless you cancel.'
    : 'Renews monthly unless you cancel.';

  const trialEndDate = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  })();

  const handleStartTrial = () => {
    void triggerHaptic('light');
    setStatus('loading');
    setFeedback(null);
    setTimeout(() => {
      setStatus('ready');
      setFeedback('Preview only — RevenueCat purchases connect in task C10.');
    }, 350);
  };

  const handleRestore = () => {
    void triggerHaptic('selection');
    setStatus('loading');
    setFeedback(null);
    setTimeout(() => {
      setStatus('ready');
      setFeedback('No earlier purchase found in this preview.');
    }, 350);
  };

  return (
    <DinnerBackdrop>
      <View
        style={[
          styles.flex,
          { paddingTop: insets.top + SPACING.md, paddingBottom: insets.bottom + SPACING.xxl },
        ]}
      >
        <View style={styles.topBar}>
          <Caption tone="secondary">Butterthumb Plus</Caption>
          <IconCircleButton
            size={44}
            variant="glass"
            accessibilityLabel="Close subscription screen"
            onPress={() => router.back()}
            icon={<X size={20} strokeWidth={1.9} color={colors.textPrimary} />}
          />
        </View>

        {status === 'loading' ? (
          <View style={styles.centerState}>
            <ActivityIndicator size="small" color={colors.textPrimary} />
            <Body tone="secondary">Checking with the App Store…</Body>
          </View>
        ) : status === 'error' ? (
          <View style={styles.centerState}>
            <Display>Couldn&apos;t load prices</Display>
            <Body tone="secondary">
              You haven&apos;t been charged. Give it another go in a moment.
            </Body>
            <PrimaryButton label="Try again" onPress={() => setStatus('ready')} />
          </View>
        ) : status === 'offline' ? (
          <View style={styles.centerState}>
            <Display>You&apos;re offline</Display>
            <Body tone="secondary">
              Prices need an internet connection. Your saved recipes still work fine.
            </Body>
            <PrimaryButton label="Back" onPress={() => router.back()} />
          </View>
        ) : status === 'empty' ? (
          <View style={styles.centerState}>
            <Display>Plans aren&apos;t ready yet</Display>
            <Body tone="secondary">
              We&apos;ll show exact App Store pricing here once testing opens.
            </Body>
            <PrimaryButton label="Back" onPress={() => router.back()} />
          </View>
        ) : (
          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.header}>
              <Display>Cook more, stress less</Display>
              <Body tone="secondary">
                14 days free, then {priceLine}. Your trial ends on {trialEndDate}.
              </Body>
            </View>

            {/* Plain text period switcher (no cards or boxes) */}
            <View style={styles.periodRow}>
              {(['yearly', 'monthly'] as const).map((option) => {
                const active = option === period;
                return (
                  <Pressable
                    key={option}
                    onPress={() => {
                      void triggerHaptic('selection');
                      setPeriod(option);
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={option === 'yearly' ? 'Yearly plan' : 'Monthly plan'}
                    style={styles.periodOption}
                  >
                    <Heading tone={active ? 'butter' : 'secondary'}>
                      {option === 'yearly' ? 'Yearly' : 'Monthly'}
                    </Heading>
                    <Amount tone={active ? 'primary' : 'secondary'}>
                      {option === 'yearly' ? '£39.99/yr' : '£4.99/mo'}
                    </Amount>
                  </Pressable>
                );
              })}
            </View>

            <Caption tone="secondary">{detailLine}</Caption>

            <View style={styles.includedList}>
              {INCLUDED_ITEMS.map((item) => (
                <View key={item} style={styles.includedRow}>
                  <Check size={18} strokeWidth={2.3} color={BRAND_COLORS.butter} />
                  <Body style={styles.includedText}>{item}</Body>
                </View>
              ))}
            </View>

            <Caption tone="secondary">
              Cancel anytime in iPhone Settings → Apple Account → Subscriptions. If you cancel before {trialEndDate}, you won&apos;t be charged.
            </Caption>

            {feedback ? (
              <Caption tone="butter">{feedback}</Caption>
            ) : null}
          </ScrollView>
        )}

        {status === 'ready' ? (
          <View style={styles.footer}>
            <PrimaryButton
              label={`Try free until ${trialEndDate}`}
              onPress={handleStartTrial}
            />
            <Pressable
              onPress={handleRestore}
              accessibilityRole="button"
              accessibilityLabel="Restore purchases"
              style={styles.restoreButton}
            >
              <Caption tone="secondary" weight="semibold">
                Restore purchases
              </Caption>
            </Pressable>
          </View>
        ) : null}
      </View>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.controlMargin,
    minHeight: SIZES.minTouchTarget,
  },
  centerState: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.md,
  },
  scrollContent: {
    paddingHorizontal: SPACING.textMargin,
    paddingTop: SPACING.xl,
    paddingBottom: SPACING.xxl,
    gap: SPACING.xxl,
  },
  header: {
    gap: SPACING.sm,
  },
  periodRow: {
    flexDirection: 'row',
    gap: SPACING.xxxl,
  },
  periodOption: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
    gap: 2,
  },
  includedList: {
    gap: SPACING.md,
  },
  includedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  includedText: {
    flex: 1,
  },
  footer: {
    paddingHorizontal: SPACING.controlMargin,
    paddingTop: SPACING.md,
    gap: SPACING.sm,
  },
  restoreButton: {
    minHeight: SIZES.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
