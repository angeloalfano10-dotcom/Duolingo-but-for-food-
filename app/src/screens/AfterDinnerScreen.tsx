import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as Crypto from 'expo-crypto';
import { Mic } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  formatAmount,
  useButterthumb, useDishDetails, type Proposal,
  type Change,
  type Version,
} from '@/core';
import {
  Body,
  BRAND_COLORS,
  Caption,
  DinnerBackdrop,
  Display,
  FONT_FAMILY,
  IconCircleButton,
  InsightNote,
  PrimaryButton,
  RADII,
  SIZES,
  SPACING,
  TheStill,
  useDinnerTheme,
} from '@/ui';
import { StateView } from './tonight-dish/StateView';
import type { ScreenViewState } from './tonight-dish/types';

export interface AfterDinnerScreenProps {
  cookId?: string;
  dishId?: string;
  stateOverride?: ScreenViewState;
  onSkip?: () => void;
  onSaved?: (newVersionNumber: number) => void;
}

const QUICK_CHIPS = [
  'Bit salty',
  'Needed 5 min longer',
  'More garlic',
  'Too spicy',
  'Loved it, no changes',
];

function formatTimerMins(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  return `${mins} min`;
}

function formatChangeDiff(change: Change, version: Version): { name: string; fromText: string; toText: string } {
  if (change.target === 'ingredient') {
    const ing = version.ingredients.find((i) => i.id === change.targetId);
    const fromText =
      typeof change.from === 'number' && ing
        ? formatAmount(change.from, ing.unit)
        : String(change.from ?? '—');
    const toText =
      typeof change.to === 'number' && ing
        ? formatAmount(change.to, ing.unit)
        : String(change.to);
    return {
      name: ing?.name ?? 'Ingredient',
      fromText,
      toText,
    };
  }

  if (change.field === 'timerSeconds') {
    const stepIdx = version.steps.findIndex((s) => s.id === change.targetId);
    const fromText =
      typeof change.from === 'number' ? formatTimerMins(change.from) : '—';
    const toText =
      typeof change.to === 'number' ? formatTimerMins(change.to) : String(change.to);
    return {
      name: stepIdx >= 0 ? `Step ${stepIdx + 1} timer` : 'Timer',
      fromText,
      toText,
    };
  }

  const stepIdx = version.steps.findIndex((s) => s.id === change.targetId);
  return {
    name: stepIdx >= 0 ? `Step ${stepIdx + 1} note` : 'Method note',
    fromText: 'Original',
    toText: change.label,
  };
}

export function AfterDinnerScreen({
  cookId,
  dishId: dishIdProp,
  stateOverride,
  onSkip,
  onSaved,
}: AfterDinnerScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useDinnerTheme();
  const params = useLocalSearchParams<{ dishId?: string; versionId?: string }>();
  const paramDishId = Array.isArray(params.dishId) ? params.dishId[0] : params.dishId;

  const {
    dishes,
    cooks,
    patternInsights,
    getDishById,
    getVersionsForDish,
    acceptProposal,
    logCook, requestProposal, connected,
  } = useButterthumb();

  const resolvedDish = useMemo(() => {
    if (dishIdProp) {
      const found = getDishById(dishIdProp);
      if (found) return found;
    }
    if (paramDishId) {
      const found = getDishById(paramDishId);
      if (found) return found;
    }
    if (cookId) {
      const cookMatch = cooks.find((c) => c.id === cookId);
      if (cookMatch?.dishId) {
        const found = getDishById(cookMatch.dishId);
        if (found) return found;
      }
      // Handle cookId formatted as `cook-<dishId>-<timestamp>`
      const fromCookId = dishes.find((d) => cookId.includes(d.id));
      if (fromCookId) return fromCookId;
    }
    return undefined;
  }, [cookId, cooks, dishIdProp, dishes, getDishById, paramDishId]);

  const detailStatus = useDishDetails(resolvedDish?.id ?? dishIdProp ?? paramDishId);
  const versions = useMemo(
    () => (resolvedDish ? getVersionsForDish(resolvedDish.id) : []),
    [getVersionsForDish, resolvedDish]
  );

  const currentVersion = useMemo(() => {
    if (!resolvedDish) return undefined;
    return typeof params.versionId === "string" ? versions.find(v => v.id === params.versionId) : versions.find((v) => v.id === resolvedDish.currentVersionId);
  }, [resolvedDish, versions, params.versionId]);

  const [loadState, setLoadState] = useState<ScreenViewState>(stateOverride ?? 'ready');
  const [feedback, setFeedback] = useState('');
  const [isEditingText, setIsEditingText] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [savedState, setSavedState] = useState<{
    kind: 'version' | 'logged';
    versionNumber?: number;
  } | null>(null);

  const activeState = stateOverride ?? loadState;

  const [proposal, setProposal] = useState<Proposal | null>(null);
  // A cook logged from Cook mode arrives with its real id; only legacy quick-log links need a save.
  const [savedCookId, setSavedCookId] = useState<string | null>(() => (
    typeof cookId === 'string' && cookId.trim() !== '' && !cookId.startsWith('cook-') ? cookId : null
  ));
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const proposalMutationId = useRef(Crypto.randomUUID());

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
      router.replace('/');
    }
  }, [onSkip, router]);

  const handleChipPress = useCallback((chip: string) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    setIsEditingText(false);
    setIsListening(false);
    if (!savedCookId) setFeedback(chip);
  }, [savedCookId]);

  const handleMicPress = useCallback(() => {
    setIsEditingText(true);
    setIsListening(false);
  }, []);

  const handlePrimarySave = useCallback(async () => {
    if (!resolvedDish || !currentVersion || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setIsEditingText(false);
    setIsListening(false);
    try {
      if (proposal) {
        const created = await acceptProposal(resolvedDish.id, proposal);
        setSavedState({ kind: 'version', versionNumber: created.number });
        onSaved?.(created.number);
      } else {
        let id = savedCookId;
        if (!id) {
          const cook = await logCook(resolvedDish.id, feedback.trim() || undefined, 'solid', undefined, currentVersion.id);
          id = cook.id;
          setSavedCookId(id);
        }
        if (feedback.trim() && connected) {
          const suggested = await requestProposal(id, feedback.trim(), proposalMutationId.current);
          if (suggested.confidence === 'high' && suggested.changes.length) setProposal(suggested);
          else setSavedState({ kind: 'logged' });
        } else setSavedState({ kind: 'logged' });
      }
      if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      Alert.alert('Could not complete this step', 'If the cook was saved, retrying will not log another one. Connect to the internet to suggest or accept changes.');
    } finally { inFlight.current = false; setBusy(false); }
  }, [resolvedDish, currentVersion, proposal, savedCookId, acceptProposal, logCook, feedback, connected, requestProposal, onSaved]);

  if (activeState === 'loading' || detailStatus === 'loading') {
    return <StateView state="loading" title="Checking your note…" />;
  }

  if (activeState === 'error') {
    return (
      <StateView
        state="error"
        title="Couldn't read that note"
        message="No worries. Give it another go or skip for tonight."
        actionLabel="Try again"
        onAction={() => setLoadState('ready')}
        secondaryLabel="Skip for now"
        onSecondaryAction={handleSkip}
      />
    );
  }

  if (!resolvedDish || !currentVersion) {
    return (
      <StateView
        state="empty"
        title="No dish selected"
        message="Finish cooking a dish and we'll remember how it went."
        actionLabel="Back to Tonight"
        onAction={() => router.replace('/')}
      />
    );
  }

  const hasPhoto = Boolean(resolvedDish.photoUrl);
  const isButterScreen = !hasPhoto;
  const textTone = isButterScreen ? 'onButter' : 'primary';
  const dimTone = isButterScreen ? 'onButter' : 'secondary';
  const hasFeedback = feedback.trim().length > 0;
  const isPurePraise = false;
  const nextVersionNumber = currentVersion.number + 1;

  const primaryLabel = savedState
    ? 'See the recipe'
    : proposal
      ? `Keep as v${nextVersionNumber}`
      : hasFeedback
        ? (savedCookId ? 'Retry suggestions' : 'Save cook & suggest changes')
        : savedCookId
          ? 'Done'
          : 'Log this cook';

  return (
    <DinnerBackdrop photoSource={resolvedDish.photoUrl} noPhoto={isButterScreen}>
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
          {/* Top bar: obvious, zero-guilt Skip */}
          <View style={styles.topBar}>
            <Caption tone={dimTone} weight="semibold">
              {`${resolvedDish.name} · v${currentVersion.number}`}
            </Caption>

            <Pressable
              onPress={handleSkip}
              accessibilityRole="button"
              accessibilityLabel="Skip after-dinner note"
              style={({ pressed }) => [styles.skipButton, { opacity: pressed ? 0.6 : 1 }]}
            >
              <Body tone={dimTone} weight="semibold">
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
            <View style={styles.photoRow}>
              <TheStill
                variant="circle"
                source={resolvedDish.photoUrl}
                dishName={resolvedDish.name}
                style={styles.dishCircle}
              />
            </View>

            {savedState ? (
              <View style={styles.savedBlock}>
                <Caption tone={isButterScreen ? 'onButter' : 'butter'} weight="semibold">
                  {savedState.kind === 'version'
                    ? `Saved as version ${savedState.versionNumber}`
                    : 'Logged without changes'}
                </Caption>
                <Display tone={textTone}>
                  {savedState.kind === 'version'
                    ? `${resolvedDish.name} is updated.`
                    : `Glad it hit the spot.`}
                </Display>
                <Body tone={dimTone}>
                  {savedState.kind === 'version'
                    ? `Version ${currentVersion.number} is still safe in your history. You've made this ${resolvedDish.timesMade} times now.`
                    : `We left the recipe untouched and logged tonight's cook.`}
                </Body>

                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/dish/[id]/history',
                      params: { id: resolvedDish.id },
                    } as Href)
                  }
                  accessibilityRole="button"
                  accessibilityLabel="Open version history"
                  style={styles.secondaryTextBtn}
                >
                  <Caption tone={textTone} weight="semibold">
                    View version history
                  </Caption>
                </Pressable>
              </View>
            ) : (
              <>
                <View style={styles.promptBlock}>
                  <Body tone={dimTone}>
                    {isListening
                      ? "Listening… tap the mic when you're done."
                      : 'How was it?'}
                  </Body>

                  {isEditingText ? (
                    <TextInput
                      allowFontScaling
                      value={feedback}
                      editable={!savedCookId && !busy}
                      onChangeText={setFeedback}
                      onBlur={() => setIsEditingText(false)}
                      placeholder="Bit salty, needed 5 min longer…"
                      placeholderTextColor={
                        isButterScreen ? 'rgba(23,22,20,0.45)' : colors.textSecondary
                      }
                      multiline
                      autoFocus
                      accessibilityLabel="Your feedback about dinner"
                      selectionColor={isButterScreen ? BRAND_COLORS.black : colors.changedAmount}
                      style={[
                        styles.feedbackInput,
                        { color: isButterScreen ? BRAND_COLORS.black : colors.textPrimary },
                      ]}
                    />
                  ) : (
                    <Pressable
                      onPress={() => {
                        if (savedCookId) return;
                        setIsListening(false);
                        setIsEditingText(true);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Feedback: ${feedback || 'empty'}. Tap to type.`}
                      style={styles.quoteButton}
                    >
                      <Display tone={textTone} style={styles.quoteText}>
                        {hasFeedback
                          ? `"${feedback.trim()}"`
                          : 'Type one line or tap a chip.'}
                      </Display>
                    </Pressable>
                  )}
                </View>

                {/* Quick feedback chips running the REAL parser live */}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chipRow}
                  accessibilityLabel="Quick feedback options"
                >
                  {QUICK_CHIPS.map((chip) => {
                    const selected = feedback.trim().toLowerCase() === chip.toLowerCase();
                    const bg = selected
                      ? isButterScreen
                        ? BRAND_COLORS.black
                        : BRAND_COLORS.butter
                      : isButterScreen
                        ? 'rgba(23,22,20,0.08)'
                        : 'rgba(255,255,255,0.14)';
                    const fg = selected
                      ? isButterScreen
                        ? BRAND_COLORS.white
                        : BRAND_COLORS.black
                      : isButterScreen
                        ? BRAND_COLORS.black
                        : BRAND_COLORS.white;

                    return (
                      <Pressable
                        key={chip}
                        onPress={() => handleChipPress(chip)}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        style={({ pressed }) => [
                          styles.chip,
                          { backgroundColor: bg, opacity: pressed ? 0.76 : 1 },
                        ]}
                      >
                        <Caption
                          weight={selected ? 'semibold' : 'regular'}
                          style={{ color: fg }}
                        >
                          {chip}
                        </Caption>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {/* Live parser preview */}
                {!hasFeedback ? (
                  <Body tone={dimTone}>
                    One sentence updates the recipe for next time. Pure praise keeps it just as it is.
                  </Body>
                ) : isPurePraise ? (
                  <InsightNote
                    label="No recipe changes"
                    text={`Love that. We'll keep ${resolvedDish.name.toLowerCase()} right where it is and just log tonight's cook.`}
                    tone={isButterScreen ? 'subtle' : 'butter'}
                  />
                ) : proposal ? (
                  <View style={styles.diffBlock}>
                    <Body tone={textTone} weight="semibold">
                      {`Here's what changes in v${nextVersionNumber}:`}
                    </Body>

                    {proposal.changes.map((change) => {
                      const { name, fromText, toText } = formatChangeDiff(change, currentVersion);
                      return (
                        <View
                          key={`${change.target}-${change.targetId}-${change.field}`}
                          style={styles.diffRow}
                        >
                          <Body tone={textTone} weight="semibold">
                            {name}
                          </Body>
                          <Text
                            allowFontScaling
                            style={[
                              styles.diffAmount,
                              {
                                color: isButterScreen
                                  ? 'rgba(23,22,20,0.68)'
                                  : colors.previousAmount,
                              },
                            ]}
                          >
                            {fromText}
                            {'  →  '}
                            <Text
                              style={{
                                fontFamily: FONT_FAMILY.semibold,
                                color: isButterScreen
                                  ? BRAND_COLORS.black
                                  : colors.changedAmount,
                              }}
                            >
                              {toText}
                            </Text>
                          </Text>
                        </View>
                      );
                    })}

                    <Caption tone={dimTone}>
                      {`Version ${currentVersion.number} stays saved in your history.`}
                    </Caption>

                    {proposal.patternNote ? (
                      <InsightNote
                        label="Pattern noticed"
                        text={proposal.patternNote}
                        tone={isButterScreen ? 'subtle' : 'butter'}
                      />
                    ) : null}
                  </View>
                ) : null}
              </>
            )}
          </ScrollView>

          {/* Bottom row: 62pt mic button + 60pt PrimaryButton */}
          <View style={styles.footer}>
            {savedState ? (
              <PrimaryButton
                label={primaryLabel}
                variant={isButterScreen ? 'main' : 'photo'}
                onPress={() =>
                  router.replace({
                    pathname: '/dish/[id]',
                    params: { id: resolvedDish.id },
                  } as Href)
                }
                accessibilityLabel={`Open ${resolvedDish.name} recipe`}
              />
            ) : (
              <>
                <IconCircleButton
                  variant={isListening ? 'butter' : isButterScreen ? 'solid' : 'glass'}
                  size={SIZES.glassControl}
                  accessibilityLabel="Type your feedback"
                  onPress={handleMicPress}
                  icon={
                    <Mic
                      size={24}
                      strokeWidth={1.9}
                      color={
                        isListening
                          ? BRAND_COLORS.black
                          : isDark || isButterScreen
                            ? BRAND_COLORS.white
                            : colors.textPrimary
                      }
                    />
                  }
                />
                <PrimaryButton
                  label={primaryLabel}
                  variant={isButterScreen ? 'main' : 'photo'}
                  loading={busy}
                  onPress={handlePrimarySave}
                  accessibilityLabel={primaryLabel}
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
    paddingTop: SPACING.lg,
    paddingBottom: SPACING.xxxl,
    gap: SPACING.xl,
  },
  photoRow: {
    alignItems: 'flex-start',
  },
  dishCircle: {
    width: 108,
    height: 108,
    borderRadius: 54,
  },
  promptBlock: {
    gap: SPACING.sm,
  },
  quoteButton: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
  },
  quoteText: {
    fontSize: 38,
    lineHeight: 42,
    letterSpacing: -1.14,
  },
  feedbackInput: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 32,
    lineHeight: 36,
    letterSpacing: -0.96,
    padding: 0,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  chipRow: {
    gap: SPACING.sm,
    paddingVertical: 2,
  },
  chip: {
    minHeight: SIZES.minTouchTarget,
    borderRadius: RADII.pill,
    paddingHorizontal: SPACING.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  diffBlock: {
    gap: SPACING.md,
  },
  diffRow: {
    gap: 2,
  },
  diffAmount: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 24,
    fontVariant: ['tabular-nums'],
  },
  savedBlock: {
    gap: SPACING.md,
    marginTop: SPACING.sm,
  },
  secondaryTextBtn: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.controlMargin,
    paddingTop: SPACING.sm,
  },
});
