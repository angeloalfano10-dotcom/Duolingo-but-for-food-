import React, { useCallback, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Check, Mic, Minus, Plus } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Body,
  Caption,
  DinnerBackdrop,
  Display,
  FONT_FAMILY,
  Heading,
  IconCircleButton,
  PrimaryButton,
  SIZES,
  SPACING,
  TheStill,
  useDinnerTheme,
} from '@/ui';
import {
  DEFAULT_PROPOSAL,
  formatChangeValue,
  formatFraction,
  formatMinutes,
  getCookById,
  getDishById,
  getVersionsForDish,
  StateView,
  type Change,
  type ScreenLoadState,
} from './next-book';

export interface AfterDinnerScreenProps {
  cookId?: string;
  stateOverride?: ScreenLoadState;
  onSkip?: () => void;
  onSaved?: (newVersionNumber: number) => void;
}

const DEFAULT_FEEDBACK = 'Bit salty, and it needed longer.';

/**
 * S7 After dinner (design/screens/next.png)
 * Under 10 seconds from finish to done.
 * Circular dish photo over blurred DinnerBackdrop, "How was it?",
 * quoted one-sentence feedback (voice trigger + editable text fallback),
 * plain reply with changed amounts in butter (#FFD257),
 * optional quick tweak on proposed Change items (creates a new version, never overwrites),
 * bottom row: 62pt glass mic button + 60pt white PrimaryButton ("Sounds good").
 */
export function AfterDinnerScreen({
  cookId,
  stateOverride,
  onSkip,
  onSaved,
}: AfterDinnerScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useDinnerTheme();

  const cook = useMemo(() => getCookById(cookId), [cookId]);
  const dish = useMemo(() => getDishById(cook?.dishId), [cook?.dishId]);
  const versions = useMemo(() => getVersionsForDish(dish.id), [dish.id]);
  const currentVersion = versions[versions.length - 1];
  const nextVersionNumber = (currentVersion?.number ?? 1) + 1;

  const [loadState, setLoadState] = useState<ScreenLoadState>(stateOverride ?? 'ready');
  const [feedback, setFeedback] = useState<string>(cook?.feedback ?? DEFAULT_FEEDBACK);
  const [isEditingText, setIsEditingText] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [showTweaks, setShowTweaks] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedVersion, setSavedVersion] = useState<number | null>(null);

  const [changes, setChanges] = useState<Change[]>(DEFAULT_PROPOSAL.changes);
  const [enabledTargets, setEnabledTargets] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const c of DEFAULT_PROPOSAL.changes) {
      initial[c.targetId] = true;
    }
    return initial;
  });

  const activeState = stateOverride ?? loadState;

  const activeChanges = useMemo(
    () => changes.filter((c) => enabledTargets[c.targetId] !== false),
    [changes, enabledTargets],
  );

  const handleSkip = useCallback(() => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    if (onSkip) {
      onSkip();
      return;
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/cookbook');
    }
  }, [onSkip, router]);

  const handleMicPress = useCallback(() => {
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    if (isListening) {
      setIsListening(false);
      if (!feedback.trim()) {
        setFeedback(DEFAULT_FEEDBACK);
      }
      return;
    }
    setIsEditingText(false);
    setIsListening(true);
  }, [feedback, isListening]);

  const handleToggleChange = useCallback((targetId: string) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    setEnabledTargets((prev) => ({ ...prev, [targetId]: !(prev[targetId] ?? true) }));
  }, []);

  const handleAdjustChange = useCallback((targetId: string, delta: number) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    setChanges((prev) =>
      prev.map((c) => {
        if (c.targetId !== targetId || typeof c.to !== 'number') return c;
        if (c.field === 'timerSeconds') {
          const next = Math.max(60, c.to + delta * 300);
          return { ...c, to: next };
        }
        const next = Math.max(0.25, Math.round((c.to + delta * 0.25) * 100) / 100);
        return { ...c, to: next };
      }),
    );
  }, []);

  const handleSave = useCallback(() => {
    if (saving) return;
    setSaving(true);
    setIsListening(false);
    setIsEditingText(false);

    setTimeout(() => {
      setSaving(false);
      setSavedVersion(nextVersionNumber);
      onSaved?.(nextVersionNumber);
    }, 180);
  }, [nextVersionNumber, onSaved, saving]);

  const saltChange = activeChanges.find((c) => c.targetId === 'ing-salt');
  const roastChange = activeChanges.find((c) => c.targetId === 'step-roast');

  const renderReply = () => {
    if (!feedback.trim()) {
      return (
        <Body tone="secondary">
          Say one sentence or tap to type what you’d change next time.
        </Body>
      );
    }

    if (activeChanges.length === 0) {
      return (
        <Body tone="secondary">
          Okay. We’ll keep {dish.name.toLowerCase()} as it is for now.
        </Body>
      );
    }

    return (
      <Text
        allowFontScaling
        accessibilityRole="text"
        style={[styles.replyText, { color: colors.textPrimary }]}
      >
        {"Okay. Next time it’s "}
        {saltChange && typeof saltChange.to === 'number' ? (
          <>
            <Text style={[styles.replyHighlight, { color: colors.changedAmount }]}>
              {formatFraction(saltChange.to)} tsp
            </Text>
            {' of salt'}
          </>
        ) : null}
        {saltChange && roastChange ? ' and ' : null}
        {roastChange && typeof roastChange.to === 'number' ? (
          <Text style={[styles.replyHighlight, { color: colors.changedAmount }]}>
            {formatMinutes(roastChange.to)}
          </Text>
        ) : null}
        {'.'}
      </Text>
    );
  };

  if (activeState === 'loading') {
    return (
      <DinnerBackdrop preset={dish.preset} tintHex={dish.dominantHex} photoSource={dish.photoUrl}>
        <View style={[styles.safeContainer, { paddingTop: insets.top + SPACING.sm }]}>
          <View style={styles.topBar}>
            <View />
            <Pressable
              onPress={handleSkip}
              accessibilityRole="button"
              accessibilityLabel="Skip feedback"
              style={styles.skipButton}
            >
              <Body tone="secondary">Skip</Body>
            </Pressable>
          </View>
          <StateView state="loading" title="One second…" message="Checking what changed." />
        </View>
      </DinnerBackdrop>
    );
  }

  if (activeState === 'error') {
    return (
      <DinnerBackdrop preset={dish.preset} tintHex={dish.dominantHex} photoSource={dish.photoUrl}>
        <View style={[styles.safeContainer, { paddingTop: insets.top + SPACING.sm }]}>
          <View style={styles.topBar}>
            <View />
            <Pressable
              onPress={handleSkip}
              accessibilityRole="button"
              accessibilityLabel="Skip feedback"
              style={styles.skipButton}
            >
              <Body tone="secondary">Skip</Body>
            </Pressable>
          </View>
          <StateView
            state="error"
            title="Couldn’t read that note"
            message="No worries. Give it another go or skip for tonight."
            actionLabel="Try again"
            onAction={() => setLoadState('ready')}
            secondaryLabel="Skip for now"
            onSecondary={handleSkip}
          />
        </View>
      </DinnerBackdrop>
    );
  }

  if (activeState === 'empty') {
    return (
      <DinnerBackdrop preset={dish.preset} tintHex={dish.dominantHex} photoSource={dish.photoUrl}>
        <View style={[styles.safeContainer, { paddingTop: insets.top + SPACING.sm }]}>
          <View style={styles.topBar}>
            <View />
            <Pressable
              onPress={handleSkip}
              accessibilityRole="button"
              accessibilityLabel="Skip feedback"
              style={styles.skipButton}
            >
              <Body tone="secondary">Skip</Body>
            </Pressable>
          </View>
          <StateView
            state="empty"
            title="How was it?"
            message="Tell us one thing to tweak, or leave the recipe just as it is."
            actionLabel="Add a note"
            onAction={() => {
              setFeedback('');
              setIsEditingText(true);
              setLoadState('ready');
            }}
            secondaryLabel="Skip for now"
            onSecondary={handleSkip}
          />
        </View>
      </DinnerBackdrop>
    );
  }

  return (
    <DinnerBackdrop
      preset={dish.preset}
      tintHex={dish.dominantHex}
      photoSource={dish.photoUrl}
    >
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View
          style={[
            styles.safeContainer,
            {
              paddingTop: insets.top + SPACING.sm,
              paddingBottom: Math.max(insets.bottom, SPACING.lg) + SPACING.md,
            },
          ]}
        >
          {/* Top bar: obvious, easy Skip */}
          <View style={styles.topBar}>
            {activeState === 'offline' ? (
              <Caption tone="secondary" accessibilityLabel="Offline mode">
                Offline — saves on this phone
              </Caption>
            ) : (
              <View />
            )}

            <Pressable
              onPress={handleSkip}
              accessibilityRole="button"
              accessibilityLabel="Skip after-dinner note"
              style={({ pressed }) => [styles.skipButton, { opacity: pressed ? 0.6 : 1 }]}
            >
              <Body tone="secondary" weight="semibold">
                Skip
              </Body>
            </Pressable>
          </View>

          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Circular dish photo over blurred DinnerBackdrop */}
            <View style={styles.photoRow}>
              <TheStill
                variant="circle"
                source={dish.photoUrl}
                dishName={dish.name}
                dominantHex={dish.dominantHex}
                style={styles.dishCircle}
              />
            </View>

            {savedVersion !== null ? (
              <View style={styles.savedBlock}>
                <Caption tone="butter" weight="semibold">
                  Saved as version {savedVersion}
                </Caption>
                <Display>{dish.name} is updated.</Display>
                <Body tone="secondary">
                  Your earlier version is still safe in Cookbook if you ever want to look back.
                </Body>
              </View>
            ) : (
              <>
                <View style={styles.promptBlock}>
                  <Body tone="secondary">
                    {isListening ? 'Listening… tap the mic when you’re done.' : 'How was it?'}
                  </Body>

                  {isEditingText ? (
                    <TextInput
                      allowFontScaling
                      value={feedback}
                      onChangeText={setFeedback}
                      onBlur={() => setIsEditingText(false)}
                      placeholder="Bit salty, needed longer…"
                      placeholderTextColor={colors.textSecondary}
                      multiline
                      autoFocus
                      accessibilityLabel="Your feedback about dinner"
                      selectionColor={colors.changedAmount}
                      style={[
                        styles.feedbackInput,
                        {
                          color: colors.textPrimary,
                        },
                      ]}
                    />
                  ) : (
                    <Pressable
                      onPress={() => {
                        setIsListening(false);
                        setIsEditingText(true);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Feedback: ${feedback || 'empty'}. Tap to type.`}
                      style={styles.quoteButton}
                    >
                      <Display style={styles.quoteText}>
                        {feedback.trim()
                          ? `"${feedback.trim()}"`
                          : 'Tap to say or type a note.'}
                      </Display>
                    </Pressable>
                  )}
                </View>

                {/* Plain reply with changed amounts in butter */}
                <View style={styles.replyBlock}>
                  {renderReply()}

                  <Pressable
                    onPress={() => setShowTweaks((v) => !v)}
                    accessibilityRole="button"
                    accessibilityLabel={showTweaks ? 'Hide change controls' : 'Tweak these changes'}
                    style={({ pressed }) => [styles.tweakToggle, { opacity: pressed ? 0.6 : 1 }]}
                  >
                    <Caption tone="secondary" weight="semibold">
                      {showTweaks
                        ? 'Done tweaking'
                        : `Tweak changes (makes v${nextVersionNumber})`}
                    </Caption>
                  </Pressable>
                </View>

                {/* Optional quick edit/tweak on Change items — never overwrites old version */}
                {showTweaks ? (
                  <View style={styles.tweakList}>
                    {changes.map((change) => {
                      const enabled = enabledTargets[change.targetId] !== false;
                      const label =
                        change.targetId === 'ing-salt' ? 'Sea salt' : 'Roast time';
                      const fromText = formatChangeValue(change, change.from);
                      const toText = formatChangeValue(change, change.to);

                      return (
                        <View key={change.targetId} style={styles.tweakRow}>
                          <Pressable
                            onPress={() => handleToggleChange(change.targetId)}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: enabled }}
                            accessibilityLabel={`${label}, ${toText}, was ${fromText}`}
                            style={styles.tweakCheckWrap}
                          >
                            <View
                              style={[
                                styles.checkCircle,
                                enabled
                                  ? {
                                      backgroundColor: colors.checkboxCheckedBg,
                                      borderColor: colors.checkboxCheckedBg,
                                    }
                                  : {
                                      borderColor: colors.checkboxBorder,
                                    },
                              ]}
                            >
                              {enabled ? (
                                <Check
                                  size={14}
                                  strokeWidth={2.4}
                                  color={colors.checkboxCheckmark}
                                />
                              ) : null}
                            </View>
                            <View style={styles.tweakCopy}>
                              <Body weight="semibold">{label}</Body>
                              <Caption tone="secondary">
                                was {fromText} →{' '}
                                <Text style={{ color: enabled ? colors.changedAmount : colors.textSecondary }}>
                                  {toText}
                                </Text>
                              </Caption>
                            </View>
                          </Pressable>

                          <View style={styles.stepper}>
                            <Pressable
                              onPress={() => handleAdjustChange(change.targetId, -1)}
                              accessibilityRole="button"
                              accessibilityLabel={`Decrease ${label}`}
                              style={({ pressed }) => [
                                styles.stepButton,
                                { opacity: pressed ? 0.55 : 1 },
                              ]}
                            >
                              <Minus size={18} strokeWidth={2} color={colors.textPrimary} />
                            </Pressable>
                            <Pressable
                              onPress={() => handleAdjustChange(change.targetId, 1)}
                              accessibilityRole="button"
                              accessibilityLabel={`Increase ${label}`}
                              style={({ pressed }) => [
                                styles.stepButton,
                                { opacity: pressed ? 0.55 : 1 },
                              ]}
                            >
                              <Plus size={18} strokeWidth={2} color={colors.textPrimary} />
                            </Pressable>
                          </View>
                        </View>
                      );
                    })}
                    <Caption tone="secondary">
                      Old version stays in your history as v{currentVersion?.number ?? 1}.
                    </Caption>
                  </View>
                ) : null}

                {activeState === 'offline' ? (
                  <View style={styles.offlineHint}>
                    <Heading>Offline right now</Heading>
                    <Caption tone="secondary">
                      We’ll keep this tweak on your phone and sync it when you reconnect.
                    </Caption>
                  </View>
                ) : null}
              </>
            )}
          </ScrollView>

          {/* Bottom row: 62pt glass mic button + 60pt white PrimaryButton */}
          <View style={styles.footer}>
            {savedVersion !== null ? (
              <PrimaryButton
                label="Done"
                onPress={handleSkip}
                accessibilityLabel="Done, close after dinner"
              />
            ) : (
              <>
                <IconCircleButton
                  variant={isListening ? 'butter' : 'glass'}
                  size={SIZES.glassControl}
                  accessibilityLabel={isListening ? 'Stop voice note' : 'Record voice note'}
                  onPress={handleMicPress}
                  icon={
                    <Mic
                      size={24}
                      strokeWidth={1.9}
                      color={
                        isListening
                          ? colors.textOnButter
                          : isDark
                            ? colors.textPrimary
                            : colors.textPrimary
                      }
                    />
                  }
                />
                <PrimaryButton
                  label="Sounds good"
                  loading={saving}
                  onPress={handleSave}
                  accessibilityLabel={`Sounds good, save version ${nextVersionNumber}`}
                />
              </>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  safeContainer: {
    flex: 1,
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.controlMargin,
    minHeight: SIZES.minTouchTarget,
  },
  skipButton: {
    minHeight: SIZES.minTouchTarget,
    minWidth: SIZES.minTouchTarget,
    justifyContent: 'center',
    alignItems: 'flex-end',
    paddingHorizontal: SPACING.xs,
  },
  scrollContent: {
    paddingHorizontal: SPACING.textMargin,
    paddingTop: SPACING.xl,
    paddingBottom: SPACING.xxxl,
    gap: SPACING.xl,
  },
  photoRow: {
    alignItems: 'flex-start',
  },
  dishCircle: {
    width: 124,
    height: 124,
    borderRadius: 62,
  },
  promptBlock: {
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  quoteButton: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
  },
  quoteText: {
    fontSize: 42,
    lineHeight: 45,
    letterSpacing: -1.26,
  },
  feedbackInput: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 36,
    lineHeight: 40,
    letterSpacing: -1.08,
    padding: 0,
    minHeight: 88,
    textAlignVertical: 'top',
  },
  replyBlock: {
    gap: SPACING.sm,
  },
  replyText: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 21,
    lineHeight: 29,
    letterSpacing: -0.22,
  },
  replyHighlight: {
    fontFamily: FONT_FAMILY.semibold,
  },
  tweakToggle: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  tweakList: {
    gap: SPACING.sm,
  },
  tweakRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: SIZES.minTouchTarget + 8,
  },
  tweakCheckWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: SPACING.md,
  },
  checkCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tweakCopy: {
    flex: 1,
    gap: 2,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  stepButton: {
    width: SIZES.minTouchTarget,
    height: SIZES.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineHint: {
    gap: SPACING.xs,
    marginTop: SPACING.sm,
  },
  savedBlock: {
    gap: SPACING.md,
    marginTop: SPACING.md,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.controlMargin,
    paddingTop: SPACING.sm,
  },
});
