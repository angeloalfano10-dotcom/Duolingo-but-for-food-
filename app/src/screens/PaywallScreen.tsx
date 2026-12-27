import React, { useCallback, useEffect, useState } from 'react';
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
import { useSession } from '@/core/session';
import {
  bindBillingActor,
  billingConfigured,
  classifyBillingError,
  loadBillingPackages,
  purchaseBillingPackage,
  restoreBilling,
  type BillingEntitlements,
  type BillingPackage,
} from '@/core/billing';
import type { HouseholdPlan } from '@/data';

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

const LIMIT_LABELS: Record<string, string> = {
  look: 'Look photo checks',
  living_recipe: 'Recipe improvements',
  import: 'Smart recipe imports',
};

const PERIOD_LABELS: Record<string, string> = {
  lifetime: 'total',
  day: 'today',
  month: 'this month',
};

function formatPlanDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Support Butterthumb — Honest, zero-dark-pattern screen.
 * Core cooking stays free forever; the server plan and AI allowances are shown as they really
 * are, and optional store support uses RevenueCat when public keys are configured.
 */
export function PaywallScreen({ initialState = 'ready' }: PaywallScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useDinnerTheme();
  const session = useSession();
  const [status, setStatus] = useState<PaywallState>(initialState);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [plan, setPlan] = useState<HouseholdPlan | null>(null);
  const [planError, setPlanError] = useState(false);
  const [packages, setPackages] = useState<BillingPackage[]>([]);
  const [offeringChecked, setOfferingChecked] = useState(false);
  const [storeError, setStoreError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'restore' | null>(null);
  const billingOn = billingConfigured();

  const loadPlan = useCallback(async () => {
    setPlanError(false);
    try {
      const current = await session.data.plan();
      setPlan(current);
      setStatus('ready');
      if (current.householdUntil && session.data.household.role === 'owner') {
        // Idempotent: heals a delayed RevenueCat webhook so the whole household gets access.
        void session.data.linkHouseholdSubscription().catch(() => undefined);
      }
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      setPlanError(true);
      if (code === 'unavailable' || code === 'offline') setStatus('offline');
    }
  }, [session.data]);

  useEffect(() => {
    if (initialState !== 'ready') return;
    let alive = true;
    void loadPlan();
    if (!billingOn) {
      setOfferingChecked(true);
      return () => { alive = false; };
    }
    void (async () => {
      try {
        const bound = await bindBillingActor(session.user.actorId);
        const list = bound ? await loadBillingPackages() : [];
        if (alive) { setPackages(list); setOfferingChecked(true); }
      } catch {
        if (alive) {
          setStoreError('Store options could not be loaded right now.');
          setOfferingChecked(true);
        }
      }
    })();
    return () => { alive = false; };
  }, [initialState, loadPlan, billingOn, session.user.actorId]);

  const handleSupport = () => {
    void triggerHaptic('light');
    setFeedback(
      "Thanks for caring about this. Supporter billing isn't turned on in this build — enjoy the app for free.",
    );
  };

  const refreshAfterStore = async (entitlements: BillingEntitlements) => {
    if (entitlements.household) {
      try {
        await session.data.linkHouseholdSubscription();
      } catch {
        // The RevenueCat webhook records the entitlement; linking succeeds on the next check.
      }
    }
    try {
      setPlan(await session.data.plan());
      setPlanError(false);
    } catch {
      // Keep showing the last server plan; the next open refreshes it.
    }
  };

  const handlePurchase = async (pkg: BillingPackage) => {
    if (busyId || busyAction) return;
    setStoreError(null);
    setFeedback(null);
    setBusyId(pkg.identifier);
    try {
      const entitlements = await purchaseBillingPackage(pkg.identifier);
      await refreshAfterStore(entitlements);
      setFeedback(
        entitlements.plus || entitlements.household
          ? 'Thank you — your support is active.'
          : 'Purchase complete. Your plan updates as soon as the store confirms it.',
      );
    } catch (error) {
      const kind = classifyBillingError(error);
      if (kind === 'cancelled') {
        setFeedback(null);
      } else if (kind === 'pending') {
        setFeedback('Payment is pending approval from the store.');
      } else if (kind === 'unavailable') {
        setStoreError('The store could not be reached. Check your connection and try again.');
      } else {
        setStoreError('The purchase could not be completed. Restore purchases to check before trying again.');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleRestore = async () => {
    if (busyId || busyAction) return;
    setStoreError(null);
    setFeedback(null);
    setBusyAction('restore');
    try {
      const entitlements = await restoreBilling();
      await refreshAfterStore(entitlements);
      setFeedback(
        entitlements.plus || entitlements.household
          ? 'Purchases restored.'
          : 'No active purchases were found for this account.',
      );
    } catch (error) {
      const kind = classifyBillingError(error);
      if (kind === 'unavailable') {
        setStoreError('The store could not be reached. Check your connection and try again.');
      } else if (kind !== 'cancelled') {
        setStoreError('Purchases could not be restored. Try again in a moment.');
      }
    } finally {
      setBusyAction(null);
    }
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
            <PrimaryButton label="Try again" onPress={() => { setStatus('ready'); void loadPlan(); }} />
          </View>
        ) : status === 'offline' ? (
          <View style={styles.centerState}>
            <Display>You&apos;re offline</Display>
            <Body tone="secondary">Your saved recipes still work without a signal. Plan details need a connection.</Body>
            <PrimaryButton label="Try again" onPress={() => { setStatus('ready'); void loadPlan(); }} />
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
              <Heading>Your plan</Heading>
              {!plan && planError ? (
                <>
                  <Caption tone="secondary">Couldn&apos;t read your plan right now.</Caption>
                  <Pressable
                    onPress={() => { void loadPlan(); }}
                    accessibilityRole="button"
                    accessibilityLabel="Retry loading your plan"
                    style={styles.secondaryButton}
                  >
                    <Caption tone="secondary" weight="semibold">Try again</Caption>
                  </Pressable>
                </>
              ) : !plan ? (
                <View style={styles.planLoading}>
                  <ActivityIndicator size="small" color={colors.textPrimary} />
                  <Caption tone="secondary">Checking your plan…</Caption>
                </View>
              ) : (
                <>
                  <Body weight="semibold">
                    {plan.plan === 'plus' ? 'Supporter' : 'Free plan'}
                  </Body>
                  {plan.plusUntil ? (
                    <Caption tone="secondary">
                      Supporter until {formatPlanDate(plan.plusUntil)}
                    </Caption>
                  ) : null}
                  {plan.householdUntil ? (
                    <Caption tone="secondary">
                      Household subscription active until {formatPlanDate(plan.householdUntil)}
                    </Caption>
                  ) : null}
                  {Object.entries(plan.limits).map(([feature, limit]) => (
                    <View key={feature} style={styles.row}>
                      <Check size={18} strokeWidth={2.3} color={colors.textSecondary} />
                      <Body tone="secondary" style={styles.rowText}>
                        {LIMIT_LABELS[feature] ?? 'Smart features'}:{' '}
                        {limit.allowance === null
                          ? `${limit.used} used`
                          : `${limit.used} of ${limit.allowance} ${PERIOD_LABELS[limit.period] ?? 'used'}`}
                      </Body>
                    </View>
                  ))}
                  {!plan.aiEnabled ? (
                    <Caption tone="secondary">
                      Smart features are switched off by the operator right now.
                    </Caption>
                  ) : null}
                </>
              )}
            </View>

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

              {billingOn ? (
                <>
                  {!offeringChecked ? (
                    <Caption tone="secondary">Checking store options…</Caption>
                  ) : packages.length === 0 ? (
                    <Caption tone="secondary">
                      {storeError ?? 'Supporter options are not available in the store yet.'}
                    </Caption>
                  ) : (
                    packages.map((pkg) => {
                      const busy = busyId === pkg.identifier;
                      return (
                        <Pressable
                          key={pkg.identifier}
                          onPress={() => { void handlePurchase(pkg); }}
                          disabled={Boolean(busyId) || Boolean(busyAction)}
                          accessibilityRole="button"
                          accessibilityState={{ busy, disabled: Boolean(busyId) || Boolean(busyAction) }}
                          accessibilityLabel={`Support with ${pkg.title}, ${pkg.price}`}
                          style={({ pressed }) => [styles.offerButton, { opacity: pressed ? 0.72 : 1 }]}
                        >
                          {busy ? (
                            <ActivityIndicator size="small" color={colors.textPrimary} />
                          ) : (
                            <Caption weight="semibold">{pkg.title}</Caption>
                          )}
                          <Caption tone="secondary" tabular>{pkg.price}</Caption>
                        </Pressable>
                      );
                    })
                  )}
                  {storeError && packages.length > 0 ? (
                    <Caption tone="butter">{storeError}</Caption>
                  ) : null}
                </>
              ) : null}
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
            {billingOn ? (
              <Pressable
                onPress={() => { void handleRestore(); }}
                disabled={Boolean(busyAction) || Boolean(busyId)}
                accessibilityRole="button"
                accessibilityLabel="Restore purchases"
                accessibilityState={{ busy: busyAction === 'restore', disabled: Boolean(busyAction) || Boolean(busyId) }}
                style={styles.secondaryButton}
              >
                <Caption tone="secondary" weight="semibold">
                  {busyAction === 'restore' ? 'Restoring…' : 'Restore purchases'}
                </Caption>
              </Pressable>
            ) : (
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
            )}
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
  planLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: SIZES.minTouchTarget,
  },
  offerButton: {
    minHeight: SIZES.minTouchTarget + 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(127, 127, 127, 0.35)',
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
