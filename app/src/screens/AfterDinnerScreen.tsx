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
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import * as Crypto from 'expo-crypto';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  formatAmount,
  useButterthumb,
  useDishDetails,
  type Proposal,
  type Change,
  type Version,
} from '@/core';
import {
  Body,
  Caption,
  DinnerBackdrop,
  Display,
  FONT_FAMILY,
  InsightNote,
  Plate,
  PrimaryButton,
  SPACING,
  ThemeProvider,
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

const WHITE = '#FFFFFF';
const SOFT = 'rgba(255,255,255,0.72)';

function formatTimerMins(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  return `${mins} min`;
}

function formatChangeDiff(change: Change, version: Version): { name: string; fromText: string; toText: string } {
  if (change.target === 'ingredient') {
    const ingredient = version.ingredients.find((item) => item.id === change.targetId);
    const fromText =
      typeof change.from === 'number' && ingredient
        ? formatAmount(change.from, ingredient.unit)
        : String(change.from ?? '—');
    const toText =
      typeof change.to === 'number' && ingredient
        ? formatAmount(change.to, ingredient.unit)
        : String(change.to);
    return { name: ingredient?.name ?? 'Ingredient', fromText, toText };
  }

  if (change.field === 'timerSeconds') {
    const stepIdx = version.steps.findIndex((step) => step.id === change.targetId);
    const fromText = typeof change.from === 'number' ? formatTimerMins(change.from) : '—';
    const toText = typeof change.to === 'number' ? formatTimerMins(change.to) : String(change.to);
    return {
      name: stepIdx >= 0 ? `Step ${stepIdx + 1} timer` : 'Timer',
      fromText,
      toText,
    };
  }

  const stepIdx = version.steps.findIndex((step) => step.id === change.targetId);
  return {
    name: stepIdx >= 0 ? `Step ${stepIdx + 1} note` : 'Method note',
    fromText: 'Original',
    toText: change.label,
  };
}

/**
 * After dinner, restored from 1.2: dark dusk, a big plate, "How was it?" and
 * plain feedback choices — still running the release proposal/version flow.
 */
export function AfterDinnerScreen({
  cookId,
  dishId: dishIdProp,
  stateOverride,
  onSkip,
  onSaved,
}: AfterDinnerScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ dishId?: string; versionId?: string }>();
  const paramDishId = Array.isArray(params.dishId) ? params.dishId[0] : params.dishId;

  const {
    dishes,
    cooks,
    getDishById,
    getVersionsForDish,
    acceptProposal,
    logCook,
    requestProposal,
    connected,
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
      const cookMatch = cooks.find((cook) => cook.id === cookId);
      if (cookMatch?.dishId) {
        const found = getDishById(cookMatch.dishId);
        if (found) return found;
      }
      const fromCookId = dishes.find((dish) => cookId.includes(dish.id));
      if (fromCookId) return fromCookId;
    }
    return undefined;
  }, [cookId, cooks, dishIdProp, dishes, getDishById, paramDishId]);

  const detailStatus = useDishDetails(resolvedDish?.id ?? dishIdProp ?? paramDishId);
  const versions = useMemo(
    () => (resolvedDish ? getVersionsForDish(resolvedDish.id) : []),
    [getVersionsForDish, resolvedDish],
  );

  const currentVersion = useMemo(() => {
    if (!resolvedDish) return undefined;
    return typeof params.versionId === 'string'
      ? versions.find((version) => version.id === params.versionId)
      : versions.find((version) => version.id === resolvedDish.currentVersionId);
  }, [resolvedDish, versions, params.versionId]);

  const [loadState, setLoadState] = useState<ScreenViewState>(stateOverride ?? 'ready');
  const [feedback, setFeedback] = useState('');
  const [isEditingText, setIsEditingText] = useState(false);
  const [savedState, setSavedState] = useState<{ kind: 'version' | 'logged'; versionNumber?: number } | null>(null);
  const activeState = stateOverride ?? loadState;

  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [savedCookId, setSavedCookId] = useState<string | null>(() => (
    typeof cookId === 'string' && cookId.trim() !== '' && !cookId.startsWith('cook-') ? cookId : null
  ));
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const proposalMutationId = useRef(Crypto.randomUUID());

  const handleSkip = useCallback(() => {
    if (Platform.OS !== 'web') void Haptics.selectionAsync();
    if (onSkip) {
      onSkip();
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [onSkip, router]);

  const handleChipPress = useCallback((chip: string) => {
    if (Platform.OS !== 'web') void Haptics.selectionAsync();
    setIsEditingText(false);
    if (!busy) setFeedback(chip);
  }, [busy]);

  const handlePrimarySave = useCallback(async () => {
    if (!resolvedDish || !currentVersion || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setIsEditingText(false);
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
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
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

  const hasFeedback = feedback.trim().length > 0;
  const isNoteOnly = hasFeedback && proposal === null;
  const nextVersionNumber = currentVersion.number + 1;
  const primaryLabel = savedState
    ? 'See the recipe'
    : proposal
      ? `Keep as v${nextVersionNumber}`
      : hasFeedback
        ? (savedCookId ? 'Suggest changes' : 'Save cook & suggest changes')
        : savedCookId
          ? 'Done'
          : 'Log this cook';

  return (
    <ThemeProvider initialMode="dark">
      <DinnerBackdrop tone="dusk">
        <StatusBar style="light" />
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View
            style={[
              styles.safeContainer,
              {
                paddingTop: insets.top + 8,
                paddingBottom: Math.max(insets.bottom, 16) + 8,
              },
            ]}
          >
            <View style={styles.topBar}>
              <Caption tone="onPhotoDim" weight="semibold">
                {`${resolvedDish.name} · v${currentVersion.number}`}
              </Caption>
              <Pressable
                onPress={handleSkip}
                accessibilityRole="button"
                accessibilityLabel="Skip after-dinner note"
                style={({ pressed }) => [styles.skipButton, { opacity: pressed ? 0.6 : 1 }]}
              >
                <Body weight="semibold" style={{ color: WHITE }}>Skip</Body>
              </Pressable>
            </View>

            <ScrollView
              style={styles.flex}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.plateRow}>
                <Plate
                  dishName={resolvedDish.name}
                  ingredients={currentVersion.ingredients.map((item) => item.name)}
                  photoSource={resolvedDish.photoUrl ?? null}
                  size={210}
                />
              </View>

              {savedState ? (
                <View style={styles.savedBlock}>
                  <Caption tone="butter" weight="semibold">
                    {savedState.kind === 'version'
                      ? `Saved as version ${savedState.versionNumber}`
                      : 'Logged without changes'}
                  </Caption>
                  <Display style={styles.savedTitle}>
                    {savedState.kind === 'version'
                      ? `${resolvedDish.name} is updated.`
                      : 'Dinner logged.'}
                  </Display>
                  <Body style={{ color: SOFT }}>
                    {savedState.kind === 'version'
                      ? `Your earlier versions are in history. You've made this ${resolvedDish.timesMade} times now.`
                      : "We left the recipe untouched and logged tonight's cook."}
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
                    <Body weight="semibold" style={{ color: WHITE }}>View version history</Body>
                  </Pressable>
                </View>
              ) : (
                <>
                  <Display accessibilityRole="header" style={styles.heading}>
                    How was it?
                  </Display>

                  <View style={styles.promptBlock}>
                    {isEditingText ? (
                      <TextInput
                        allowFontScaling
                        value={feedback}
                        editable={!busy}
                        onChangeText={setFeedback}
                        onBlur={() => setIsEditingText(false)}
                        placeholder="Bit salty, needed 5 min longer…"
                        placeholderTextColor="rgba(255,255,255,0.5)"
                        multiline
                        autoFocus
                        accessibilityLabel="Your feedback about dinner"
                        selectionColor="#FFC5A0"
                        style={styles.feedbackInput}
                      />
                    ) : (
                      <Pressable
                        onPress={() => {
                          if (busy) return;
                          setIsEditingText(true);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`Feedback: ${feedback || 'empty'}. Tap to type.`}
                        style={styles.quoteButton}
                      >
                        <Body weight="semibold" style={{ color: hasFeedback ? WHITE : SOFT, fontSize: 26, lineHeight: 32, letterSpacing: -0.7 }}>
                          {hasFeedback ? `"${feedback.trim()}"` : 'Or say it your way'}
                        </Body>
                      </Pressable>
                    )}
                  </View>

                  <View style={styles.chipWrap} accessibilityLabel="Quick feedback options">
                    {QUICK_CHIPS.map((chip) => {
                      const selected = feedback.trim().toLowerCase() === chip.toLowerCase();
                      return (
                        <Pressable
                          key={chip}
                          onPress={() => handleChipPress(chip)}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          style={({ pressed }) => [styles.chip, { opacity: pressed ? 0.65 : selected ? 1 : 0.55 }]}
                        >
                          <Body weight="semibold" style={{ color: selected ? '#FFC5A0' : WHITE, fontSize: 17, lineHeight: 22 }}>
                            {chip}
                          </Body>
                        </Pressable>
                      );
                    })}
                  </View>

                  {!hasFeedback ? (
                    <Body style={{ color: SOFT }}>
                      One sentence updates the recipe for next time. Pure praise keeps it just as it is.
                    </Body>
                  ) : isNoteOnly ? (
                    <InsightNote
                      label="No recipe changes yet"
                      text="Save this note and we'll check whether it changes the recipe."
                      tone="butter"
                    />
                  ) : proposal ? (
                    <View style={styles.diffBlock}>
                      <Body weight="semibold" style={{ color: WHITE }}>
                        {`Here's what changes in v${nextVersionNumber}:`}
                      </Body>
                      {proposal.changes.map((change) => {
                        const { name, fromText, toText } = formatChangeDiff(change, currentVersion);
                        return (
                          <View key={`${change.target}-${change.targetId}-${change.field}`} style={styles.diffRow}>
                            <Body weight="semibold" style={{ color: WHITE }}>{name}</Body>
                            <Text allowFontScaling style={styles.diffAmount}>
                              {fromText}
                              {'  →  '}
                              <Text style={[styles.diffAmount, { fontFamily: FONT_FAMILY.semibold, color: '#FFC5A0' }]}>
                                {toText}
                              </Text>
                            </Text>
                          </View>
                        );
                      })}
                      <Caption tone="onPhotoDim">
                        {`Version ${currentVersion.number} stays saved in your history.`}
                      </Caption>
                      {proposal.patternNote ? (
                        <InsightNote label="Pattern noticed" text={proposal.patternNote} tone="butter" />
                      ) : null}
                    </View>
                  ) : null}
                </>
              )}
            </ScrollView>

            <View style={styles.footer}>
              {savedState ? (
                <PrimaryButton
                  label={primaryLabel}
                  variant="photo"
                  onPress={() =>
                    router.replace({ pathname: '/dish/[id]', params: { id: resolvedDish.id } } as Href)
                  }
                  accessibilityLabel={`Open ${resolvedDish.name} recipe`}
                />
              ) : (
                <PrimaryButton
                  label={primaryLabel}
                  variant="photo"
                  loading={busy}
                  onPress={handlePrimarySave}
                  accessibilityLabel={primaryLabel}
                />
              )}
            </View>
          </View>
        </KeyboardAvoidingView>
      </DinnerBackdrop>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeContainer: {
    flex: 1,
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.controlMargin,
    minHeight: 44,
  },
  skipButton: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    alignItems: 'flex-end',
    paddingHorizontal: 4,
  },
  scrollContent: {
    paddingHorizontal: 28,
    paddingTop: 8,
    paddingBottom: 28,
    gap: 18,
  },
  plateRow: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  heading: {
    fontSize: 43,
    lineHeight: 47,
    letterSpacing: -1.93,
    color: WHITE,
  },
  promptBlock: {
    gap: 8,
  },
  quoteButton: {
    minHeight: 44,
    justifyContent: 'center',
  },
  feedbackInput: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 24,
    color: WHITE,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 17,
    padding: 15,
    minHeight: 96,
    textAlignVertical: 'top',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 18,
    rowGap: 6,
  },
  chip: {
    minHeight: 44,
    justifyContent: 'center',
  },
  diffBlock: {
    gap: 12,
  },
  diffRow: {
    gap: 2,
  },
  diffAmount: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 24,
    color: SOFT,
    fontVariant: ['tabular-nums'],
  },
  savedBlock: {
    gap: 12,
  },
  savedTitle: {
    fontSize: 43,
    lineHeight: 47,
    letterSpacing: -1.93,
    color: WHITE,
  },
  secondaryTextBtn: {
    minHeight: 44,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 8,
  },
});
