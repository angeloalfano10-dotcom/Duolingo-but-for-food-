import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Camera, FileText, Link2, Mail, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Body,
  BRAND_COLORS,
  BrandMark,
  Caption,
  DinnerBackdrop,
  Display,
  FONT_FAMILY,
  IconCircleButton,
  ListRow,
  PrimaryButton,
  SIZES,
  SPACING,
  triggerHaptic,
} from '@/ui';

export type OnboardingState = 'ready' | 'loading' | 'empty' | 'error' | 'offline';
type Step = 0 | 1 | 2;

export interface OnboardingScreenProps {
  initialState?: OnboardingState;
}

/**
 * S11 — First-time setup & sign-in.
 * Fast 3-step flow designed to get the first dish saved within 2 minutes:
 * 1) Welcome  2) Sign in (or try first)  3) Save your first dish.
 * Plain butter (#FFD257) ground with dark ink (#171614), Geist 400/600 only, no cards/dividers.
 */
export function OnboardingScreen({ initialState = 'ready' }: OnboardingScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<Step>(0);
  const [email, setEmail] = useState('');
  const [showEmailField, setShowEmailField] = useState(false);
  const [status, setStatus] = useState<OnboardingState>(initialState);
  const [notice, setNotice] = useState<string | null>(null);

  const advance = (next: Step) => {
    void triggerHaptic('light');
    setNotice(null);
    setStep(next);
  };

  const handleAppleSignIn = () => {
    void triggerHaptic('selection');
    setStatus('loading');
    setNotice(null);
    setTimeout(() => {
      setStatus('ready');
      setNotice("Signed in placeholder. Auth connects once backend C2 lands.");
      setStep(2);
    }, 350);
  };

  const handleEmailLink = () => {
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setNotice('Pop in a valid email address first.');
      return;
    }
    void triggerHaptic('selection');
    setStatus('loading');
    setNotice(null);
    setTimeout(() => {
      setStatus('ready');
      setNotice(`We'll send a link to ${trimmed} once sign-in is wired up.`);
      setStep(2);
    }, 350);
  };

  const openImport = () => {
    void triggerHaptic('light');
    router.replace('/add-dish');
  };

  const finishToTonight = () => {
    void triggerHaptic('success');
    router.replace('/');
  };

  const renderStateView = () => {
    if (status === 'loading') {
      return (
        <View style={styles.stateBlock}>
          <ActivityIndicator size="small" color={BRAND_COLORS.black} />
          <Body tone="onButter">Just a moment…</Body>
        </View>
      );
    }

    if (status === 'error') {
      return (
        <View style={styles.stateBlock}>
          <Display tone="onButter">Couldn&apos;t set things up</Display>
          <Body tone="onButter" style={styles.dimOnButter}>
            Nothing you saved is lost. Try again in a moment, or skip straight to Tonight.
          </Body>
          <PrimaryButton
            label="Try again"
            variant="photo"
            onPress={() => setStatus('ready')}
          />
        </View>
      );
    }

    if (status === 'offline') {
      return (
        <View style={styles.stateBlock}>
          <Display tone="onButter">You&apos;re offline</Display>
          <Body tone="onButter" style={styles.dimOnButter}>
            You can still peek around and add a dish once you&apos;re back online.
          </Body>
          <PrimaryButton
            label="Open Tonight"
            variant="photo"
            onPress={finishToTonight}
          />
        </View>
      );
    }

    if (status === 'empty') {
      return (
        <View style={styles.stateBlock}>
          <Display tone="onButter">No dishes yet</Display>
          <Body tone="onButter" style={styles.dimOnButter}>
            Start with one dinner you already love. Paste a link or snap a photo.
          </Body>
          <PrimaryButton
            label="Save your first dish"
            variant="photo"
            onPress={openImport}
          />
        </View>
      );
    }

    return null;
  };

  return (
    <DinnerBackdrop noPhoto>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View
          style={[
            styles.flex,
            { paddingTop: insets.top + SPACING.md, paddingBottom: insets.bottom + SPACING.xxl },
          ]}
        >
          {/* Quiet top bar */}
          <View style={styles.topBar}>
            <Caption tone="onButter" weight="semibold" tabular>
              {step + 1} of 3
            </Caption>
            <IconCircleButton
              size={44}
              variant="solid"
              accessibilityLabel="Close setup"
              onPress={() => router.back()}
              icon={<X size={20} strokeWidth={1.9} color={BRAND_COLORS.white} />}
            />
          </View>

          {status !== 'ready' ? (
            <View style={styles.body}>{renderStateView()}</View>
          ) : (
            <ScrollView
              style={styles.flex}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {step === 0 ? (
                <View style={styles.stepContent}>
                  <BrandMark size={72} />
                  <View style={styles.copyStack}>
                    <Display tone="onButter">Dinner gets better every time.</Display>
                    <Body tone="onButter" style={styles.dimOnButter}>
                      Save the food you actually cook. Say what happened after dinner, and the recipe adjusts itself for next time.
                    </Body>
                  </View>
                </View>
              ) : null}

              {step === 1 ? (
                <View style={styles.stepContent}>
                  <View style={styles.copyStack}>
                    <Display tone="onButter">Sign in when you&apos;re ready</Display>
                    <Body tone="onButter" style={styles.dimOnButter}>
                      Keep your recipes and shopping list in sync with your household. Or skip this and try it first.
                    </Body>
                  </View>

                  {showEmailField ? (
                    <View style={styles.emailBlock}>
                      <Caption tone="onButter" weight="semibold">
                        Email address
                      </Caption>
                      <TextInput
                        value={email}
                        onChangeText={setEmail}
                        placeholder="you@example.com"
                        placeholderTextColor="rgba(23, 22, 20, 0.48)"
                        keyboardType="email-address"
                        autoCapitalize="none"
                        autoCorrect={false}
                        accessibilityLabel="Email address"
                        style={styles.emailInput}
                      />
                      <Pressable
                        onPress={handleEmailLink}
                        accessibilityRole="button"
                        accessibilityLabel="Send sign-in link"
                        style={styles.textLink}
                      >
                        <Caption tone="onButter" weight="semibold">
                          Send me a link
                        </Caption>
                      </Pressable>
                    </View>
                  ) : (
                    <Pressable
                      onPress={() => setShowEmailField(true)}
                      accessibilityRole="button"
                      accessibilityLabel="Use email instead"
                      style={styles.emailToggle}
                    >
                      <Mail size={19} strokeWidth={1.85} color={BRAND_COLORS.black} />
                      <Body tone="onButter" weight="semibold">
                        Use email instead
                      </Body>
                    </Pressable>
                  )}

                  {notice ? (
                    <Caption tone="onButter" style={styles.dimOnButter}>
                      {notice}
                    </Caption>
                  ) : null}
                </View>
              ) : null}

              {step === 2 ? (
                <View style={styles.stepContent}>
                  <View style={styles.copyStack}>
                    <Display tone="onButter">Add your first dish</Display>
                    <Body tone="onButter" style={styles.dimOnButter}>
                      Takes under two minutes. Pick whichever is easiest right now.
                    </Body>
                  </View>

                  {notice ? (
                    <Caption tone="onButter" style={styles.dimOnButter}>
                      {notice}
                    </Caption>
                  ) : null}

                  <View>
                    <ListRow
                      variant="navigation"
                      label="Paste a recipe link"
                      subtitle="We keep the original source URL"
                      leftIcon={<Link2 size={20} strokeWidth={1.85} color={BRAND_COLORS.black} />}
                      onPress={openImport}
                      style={styles.darkRow}
                    />
                    <ListRow
                      variant="navigation"
                      label="Snap a cookbook page"
                      subtitle="Or a photo of tonight's dinner"
                      leftIcon={<Camera size={20} strokeWidth={1.85} color={BRAND_COLORS.black} />}
                      onPress={openImport}
                      style={styles.darkRow}
                    />
                    <ListRow
                      variant="navigation"
                      label="Paste recipe text"
                      subtitle="Any rough note or message works"
                      leftIcon={<FileText size={20} strokeWidth={1.85} color={BRAND_COLORS.black} />}
                      onPress={openImport}
                      style={styles.darkRow}
                    />
                  </View>
                </View>
              ) : null}
            </ScrollView>
          )}

          {/* Bottom thumb zone — single main button per step */}
          {status === 'ready' ? (
            <View style={styles.footer}>
              {step === 0 ? (
                <PrimaryButton
                  label="Get started"
                  variant="photo"
                  onPress={() => advance(1)}
                />
              ) : null}

              {step === 1 ? (
                <View style={styles.footerStack}>
                  <PrimaryButton
                    label="Continue with Apple"
                    variant="photo"
                    onPress={handleAppleSignIn}
                  />
                  <Pressable
                    onPress={() => advance(2)}
                    accessibilityRole="button"
                    accessibilityLabel="Try it first without signing in"
                    style={styles.skipButton}
                  >
                    <Body tone="onButter" weight="semibold">
                      Try it first
                    </Body>
                  </Pressable>
                </View>
              ) : null}

              {step === 2 ? (
                <View style={styles.footerStack}>
                  <PrimaryButton
                    label="Save a dish"
                    variant="photo"
                    onPress={openImport}
                  />
                  <Pressable
                    onPress={finishToTonight}
                    accessibilityRole="button"
                    accessibilityLabel="Skip to Tonight"
                    style={styles.skipButton}
                  >
                    <Body tone="onButter" weight="semibold">
                      Skip to Tonight
                    </Body>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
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
  body: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: SPACING.textMargin,
  },
  stateBlock: {
    gap: SPACING.md,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: SPACING.textMargin,
    paddingVertical: SPACING.xxl,
  },
  stepContent: {
    gap: SPACING.xxl,
  },
  copyStack: {
    gap: SPACING.md,
  },
  dimOnButter: {
    opacity: 0.78,
  },
  emailBlock: {
    gap: SPACING.sm,
  },
  emailInput: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 24,
    color: BRAND_COLORS.black,
    borderBottomWidth: 1.5,
    borderBottomColor: 'rgba(23, 22, 20, 0.45)',
    paddingVertical: SPACING.sm + 2,
    minHeight: SIZES.minTouchTarget,
  },
  textLink: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
  },
  emailToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: SIZES.minTouchTarget,
  },
  darkRow: {
    paddingVertical: SPACING.md,
  },
  footer: {
    paddingHorizontal: SPACING.controlMargin,
    paddingTop: SPACING.md,
  },
  footerStack: {
    gap: SPACING.sm,
  },
  skipButton: {
    minHeight: SIZES.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
