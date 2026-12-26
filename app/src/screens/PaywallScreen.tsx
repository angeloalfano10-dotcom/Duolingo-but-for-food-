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
  Body,
  BRAND_COLORS,
  Caption,
  DinnerBackdrop,
  Display,
  Heading,
  IconCircleButton,
  InsightNote,
  PrimaryButton,
  SIZES,
  SPACING,
  triggerHaptic,
  useDinnerTheme,
} from '@/ui';

export type PaywallState = 'ready' | 'loading' | 'empty' | 'error' | 'offline';

export interface PaywallScreenProps {
  initialState?: PaywallState;
}

const FREE_FOREVER_ITEMS: readonly string[] = [
  'Unlimited recipes and living versions',
  'Cooking view, timers, and scaling',
  'Calendar, Dishlists, and Table allergies',
  'Full JSON export whenever you want',
] as const;

const SUPPORTER_ITEMS: readonly string[] = [
  'Helps cover server AI costs for smart imports',
  'Funds pan-check features as we build them',
  'Keeps Butterthumb ad-free and calm',
] as const;

/**
 * Support Butterthumb — Honest, zero-dark-pattern screen.
 * Replaces any aggressive paywall: core cooking stays free forever,
 * optional supporter tier exists only to help keep server AI running.
 */
export function PaywallScreen({ initialState = 'ready' }: PaywallScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useDinnerTheme();
  const [status, setStatus] = useState<PaywallState>(initialState);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleSupport = () => {
    void triggerHaptic('light');
    setFeedback(
      "Thanks for caring about this. Supporter billing isn't turned on yet — enjoy the app for free.",
    );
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
          <Caption tone="secondary">Support Butterthumb</Caption>
          <IconCircleButton
            size={44}
            variant="glass"
            accessibilityLabel="Close support screen"
            onPress={() => router.back()}
            icon={<X size={20} strokeWidth={1.9} color={colors.textPrimary} />}
          />
        </View>

        {status === 'loading' ? (
          <View style={styles.centerState}>
            <ActivityIndicator size="small" color={colors.textPrimary} />
            <Body tone="secondary">One second…</Body>
          </View>
        ) : status === 'error' ? (
          <View style={styles.centerState}>
            <Display>Couldn&apos;t load that</Display>
            <Body tone="secondary">Nothing was charged. Your recipes still work fine.</Body>
            <PrimaryButton label="Try again" onPress={() => setStatus('ready')} />
          </View>
        ) : status === 'offline' ? (
          <View style={styles.centerState}>
            <Display>You&apos;re offline</Display>
            <Body tone="secondary">Your saved recipes still work without a signal.</Body>
            <PrimaryButton label="Back" onPress={() => router.back()} />
          </View>
        ) : status === 'empty' ? (
          <View style={styles.centerState}>
            <Display>Nothing to buy yet</Display>
            <Body tone="secondary">Everything in Butterthumb is open while we build it.</Body>
            <PrimaryButton label="Back" onPress={() => router.back()} />
          </View>
        ) : (
          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.header}>
              <Display>Support Butterthumb</Display>
              <Body tone="secondary">
                We&apos;re building something we&apos;d actually want to cook with every night — not a subscription trap.
              </Body>
            </View>

            <InsightNote
              label="Free forever"
              text="Your recipes, cooking mode, timers, calendar, Dishlists, and full export will never be locked behind a paywall."
            />

            <View style={styles.section}>
              <Heading>Always free</Heading>
              <View style={styles.list}>
                {FREE_FOREVER_ITEMS.map((item) => (
                  <View key={item} style={styles.row}>
                    <Check size={18} strokeWidth={2.3} color={BRAND_COLORS.butter} />
                    <Body style={styles.rowText}>{item}</Body>
                  </View>
                ))}
              </View>
            </View>

            <View style={styles.section}>
              <Heading>Optional supporter tier</Heading>
              <Body tone="secondary">
                If you love using Butterthumb later on, an optional chip-in helps fund server AI features without turning your kitchen into an ad feed.
              </Body>
              <View style={styles.list}>
                {SUPPORTER_ITEMS.map((item) => (
                  <View key={item} style={styles.row}>
                    <Check size={18} strokeWidth={2.3} color={colors.textSecondary} />
                    <Body tone="secondary" style={styles.rowText}>
                      {item}
                    </Body>
                  </View>
                ))}
              </View>
            </View>

            {feedback ? <Caption tone="butter">{feedback}</Caption> : null}
          </ScrollView>
        )}

        {status === 'ready' ? (
          <View style={styles.footer}>
            <PrimaryButton
              label="Keep cooking for free"
              onPress={() => router.back()}
            />
            <Pressable
              onPress={handleSupport}
              accessibilityRole="button"
              accessibilityLabel="Join optional supporter waitlist"
              style={styles.secondaryButton}
            >
              <Caption tone="secondary" weight="semibold">
                Tell me when supporter tier opens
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
  section: {
    gap: SPACING.md,
  },
  list: {
    gap: SPACING.sm + 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  rowText: {
    flex: 1,
  },
  footer: {
    paddingHorizontal: SPACING.controlMargin,
    paddingTop: SPACING.md,
    gap: SPACING.sm,
  },
  secondaryButton: {
    minHeight: SIZES.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
