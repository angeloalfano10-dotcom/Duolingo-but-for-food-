import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as RNText,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, type Href } from 'expo-router';
import { useFocusEffect } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Haptics from 'expo-haptics';
import {
  ListOrdered,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  LifeBuoy,
  Pause,
  Play,
  Plus,
  X,
} from 'lucide-react-native';
import {
  convertIngredientToSystem,
  formatAmount,
  scaleQuantity,
  useButterthumb,
  type Appliance,
  type Ingredient,
} from '@/core';
import {
  Body,
  BRAND_COLORS,
  Caption,
  FONT_FAMILY,
  Heading,
  IconCircleButton,
  InsightNote,
  PrimaryButton,
  RADII,
  SIZES,
  SPACING,
  TheStill,
  Timer,
  Title,
  WCAG_AA_LARGE,
} from '@/ui';
import {
  computeTimerProgress,
  formatTimerDisplay,
  formatVoiceOverTime,
} from './cook-look/formatTime';
import { StatusView } from './cook-look/StatusView';
import type { CookTimer, ScreenDataState } from './cook-look/types';
import { useCookTimers } from './cook-look/useCookTimers';

export interface CookScreenProps {
  dishId?: string;
  /** Optional seconds to add immediately when returning from Look rescue flow */
  incomingAddSeconds?: number;
  incomingTimerId?: string;
  /** Optional forced state for previewing loading / empty / error / offline */
  state?: ScreenDataState;
  /** Optional scale multiplier passed from DishScreen */
  scale?: number;
}

const APPLIANCE_LABELS: Record<Appliance, string> = {
  oven: 'oven',
  stovetop: 'stovetop',
  air_fryer: 'air fryer',
  microwave: 'microwave',
  rice_cooker: 'rice cooker',
  cast_iron: 'cast iron',
  wok: 'wok',
  blender: 'blender',
  slow_cooker: 'slow cooker',
};

const RESCUE_FIXES: Array<{ id: string; problem: string; fix: string }> = [
  {
    id: 'salty',
    problem: 'Too salty',
    fix: 'Add a splash of unsalted water, broth, or cream, plus a squeeze of lemon or a pinch of sugar to round it off.',
  },
  {
    id: 'burnt',
    problem: 'Catching or burnt',
    fix: "Pull it off the heat and move the unburnt food to a clean pan straight away. Don't scrape the dark bits in.",
  },
  {
    id: 'split',
    problem: 'Sauce split',
    fix: 'Take it off the heat, add a tablespoon of cold water or butter, and whisk gently until it comes back together.',
  },
  {
    id: 'thin',
    problem: 'Too thin or watery',
    fix: 'Simmer uncovered for 3 to 5 minutes stirring often, or mash a spoonful of veg or pasta water straight back in.',
  },
  {
    id: 'missing',
    problem: 'Missing an ingredient',
    fix: 'No lemon? Use a splash of vinegar. Out of cream? Use milk plus butter. No fresh herbs? Add them as a skip and finish with black pepper.',
  },
];

export function CookScreen({
  dishId,
  incomingAddSeconds,
  incomingTimerId,
  state = 'ready',
  scale: requestedScale,
}: CookScreenProps) {
  const router = useRouter();
  const { dishes, kitchenProfile, getDishById, getVersion, sessions, saveSession, endSession, getCooksForDish } = useButterthumb();

  const dish = useMemo(() => {
    if (dishId) return getDishById(dishId);
    return dishes[0];
  }, [dishId, dishes, getDishById]);

  const version = useMemo(
    () => (dish ? getVersion(dish.currentVersionId) : undefined),
    [dish, getVersion]
  );

  // Snapshot once. Writes must never reinitialize a running clock.
  const [saved] = useState(() => sessions.find(s =>
    s.dishId === dish?.id && s.versionId === version?.id &&
    (requestedScale === undefined || requestedScale === s.scale)
  ));
  const scale = requestedScale ?? saved?.scale ?? 1;
  const finished = useRef(false);
  const scroll = useRef<React.ElementRef<typeof ScrollView>>(null);
  useFocusEffect(useCallback(() => {
    if (Platform.OS === 'web') return;
    const tag = 'butterthumb-cook';
    const active = activateKeepAwakeAsync(tag);
    void active.catch(() => {});
    return () => { void active.then(() => deactivateKeepAwake(tag)).catch(() => {}); };
  }, []));

  const initialTimers = useMemo<CookTimer[]>(() => {
    if (!version) return [];
    const timedSteps = version.steps.filter(
      (step) => typeof step.timerSeconds === 'number' && step.timerSeconds > 0
    );
    if (timedSteps.length === 0) {
      return [
        {
          id: 'timer-main',
          label: 'Kitchen',
          durationSeconds: Math.max(60, version.minutes * 60),
          remainingMs: Math.max(60, version.minutes * 60) * 1000,
          endAt: null,
          status: 'paused',
        },
      ];
    }
    return timedSteps.map((step) => {
      const secs = step.timerSeconds ?? 300;
      return {
        id: `timer-${step.id}`,
        label: `Step ${version.steps.findIndex((s) => s.id === step.id) + 1}`,
        durationSeconds: secs,
        remainingMs: secs * 1000,
        endAt: null,
        status: 'idle',
        stepId: step.id,
      };
    });
  }, [version]);

  const [stepIndex, setStepIndex] = useState(saved?.step ?? 0);
  const [localState, setLocalState] = useState<ScreenDataState>(state);
  const [usingAltByStep, setUsingAltByStep] = useState<Record<string, Appliance | null>>(saved?.methods ?? {});
  const [overview, setOverview] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const [prepOpen, setPrepOpen] = useState(false);
  const [checkedIngredientIds, setCheckedIngredientIds] = useState<Record<string, boolean>>(saved?.checked ?? {});
  const [rescueOpen, setRescueOpen] = useState(false);
  const [selectedRescueId, setSelectedRescueId] = useState<string>(RESCUE_FIXES[0]!.id);
  const appliedIncomingRef = useRef<number | null>(null);

  useEffect(() => {
    setLocalState(state);
  }, [state]);

  const handleTimerComplete = useCallback(() => {
    if (Platform.OS !== 'web') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
  }, []);

  const {
    timers,
    snapshot,
    activeTimer,
    activeTimerId,
    setActiveTimerId,
    togglePause,
    addSeconds,
    addTimer,
  } = useCookTimers({
    dishId: dish?.id ?? 'unknown',
    dishName: dish?.name ?? 'Dinner',
    initialTimers: saved?.timers ?? initialTimers,
    initialActiveId: saved?.activeTimerId,
    onTimerComplete: handleTimerComplete,
  });

  useEffect(() => {
    if (!dish || !version || localState !== 'ready' || finished.current) return;
    saveSession({
      dishId: dish.id, versionId: version.id, step: stepIndex, scale,
      checked: checkedIngredientIds, methods: usingAltByStep, timers: snapshot, activeTimerId,
    });
  }, [dish?.id, version?.id, localState, stepIndex, scale, checkedIngredientIds, usingAltByStep, snapshot, activeTimerId, saveSession]);

  useEffect(() => {
    if (!incomingAddSeconds || incomingAddSeconds <= 0) return;
    if (appliedIncomingRef.current === incomingAddSeconds) return;
    appliedIncomingRef.current = incomingAddSeconds;

    const targetId = incomingTimerId ?? activeTimerId;
    if (targetId) {
      setActiveTimerId(targetId);
      addSeconds(targetId, incomingAddSeconds);
    }
  }, [activeTimerId, addSeconds, incomingAddSeconds, incomingTimerId, setActiveTimerId]);

  const handleClose = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  }, [router]);

  if (localState !== 'ready' || !dish || !version) {
    return (
      <StatusView
        state={localState === 'ready' ? 'empty' : localState}
        dominantHex="#5E3A1E"
        context="cook"
        onBack={handleClose}
        onRetry={() => setLocalState('ready')}
      />
    );
  }

  const steps = version.steps;
  const safeStepIdx = Math.min(Math.max(stepIndex, 0), Math.max(steps.length - 1, 0));
  const currentStep = steps[safeStepIdx] ?? steps[0];
  const isFirstStep = safeStepIdx === 0;
  const isLastStep = safeStepIdx >= steps.length - 1;
  const hasPhoto = Boolean(dish.photoUrl);

  // Detect if current step has an appliance alternative the user owns
  const ownedAltEntry = currentStep?.applianceAlt
    ? (Object.entries(currentStep.applianceAlt).find(([appKey]) =>
        kitchenProfile.appliances.includes(appKey as Appliance)
      ) as [Appliance, { text: string; timerSeconds?: number }] | undefined)
    : undefined;

  const activeAltAppliance = currentStep ? usingAltByStep[currentStep.id] ?? null : null;
  const activeAltData =
    activeAltAppliance && currentStep?.applianceAlt
      ? currentStep.applianceAlt[activeAltAppliance]
      : undefined;

  const displayedStepText = activeAltData?.text ?? currentStep?.text ?? dish.name;

  // Inline scaled ingredient callout for this step (matches ingredient names mentioned in step text)
  const stepMentionedIngredients = version.ingredients.filter((ing) => {
    const words = displayedStepText.toLowerCase().match(/[a-z]+/g) ?? [];
    return ing.name.toLowerCase().split(/[^a-z]+/).some(token =>
      token.length >= 3 && !['the', 'and', 'with', 'fresh', 'large', 'small', 'ground'].includes(token) &&
      words.some(word => word === token || word === token + 's' || token === word + 's')
    );
  });

  const primaryTextTone = hasPhoto ? 'onPhoto' : 'onButter';
  const secondaryTextTone = hasPhoto ? 'onPhotoDim' : 'onButter';
  const foregroundColor = hasPhoto ? BRAND_COLORS.white : BRAND_COLORS.black;
  const subtleColor = hasPhoto ? BRAND_COLORS.dim : 'rgba(23, 22, 20, 0.72)';
  const trackColor = hasPhoto ? 'rgba(255, 255, 255, 0.28)' : 'rgba(23, 22, 20, 0.18)';
  const pillActiveBg = hasPhoto ? 'rgba(255, 255, 255, 0.24)' : 'rgba(23, 22, 20, 0.14)';
  const pillIdleBg = hasPhoto ? 'rgba(23, 22, 20, 0.34)' : 'rgba(23, 22, 20, 0.08)';

  const remainingSeconds = activeTimer?.liveRemainingSeconds ?? 0;
  const progress = activeTimer
    ? computeTimerProgress(activeTimer.durationSeconds, activeTimer.liveRemainingMs)
    : 0;
  const isRunning = activeTimer?.status === 'running';
  const isDone = activeTimer?.status === 'done';

  const goToStep = (index: number) => {
    setWhyOpen(false);
    setPrepOpen(false);
    setStepIndex(index);
    scroll.current?.scrollTo({ y: 0, animated: false });
    const timer = timers.find(t => t.stepId === steps[index]?.id);
    if (timer) setActiveTimerId(timer.id);
  };

  const handlePrevStep = () => {
    if (isFirstStep) return;
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    goToStep(safeStepIdx - 1);
  };

  const handleNextOrDone = () => {
    if (isLastStep) {
      const cookId = `cook-${dish.id}-${Date.now()}`;
      finished.current = true;
      endSession(dish.id);
      router.replace(
        `/after-dinner/${cookId}?dishId=${encodeURIComponent(dish.id)}` as Href
      );
      return;
    }
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    goToStep(safeStepIdx + 1);
  };

  const handleToggleApplianceAlt = () => {
    if (!currentStep || !ownedAltEntry) return;
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    const [appliance] = ownedAltEntry;
    setUsingAltByStep((prev) => ({
      ...prev,
      [currentStep.id]: prev[currentStep.id] === appliance ? null : appliance,
    }));
  };

  const handleTogglePause = () => {
    if (!activeTimer) return;
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    togglePause(activeTimer.id);
  };

  const handleAddMinute = () => {
    if (!activeTimer) return;
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    addSeconds(activeTimer.id, 60);
  };

  const handleAddConcurrentTimer = () => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    addTimer(`Timer ${timers.length + 1}`, 5 * 60, currentStep?.id);
  };

  const handleTogglePrepItem = (ingredientId: string) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    setCheckedIngredientIds((prev) => ({
      ...prev,
      [ingredientId]: !prev[ingredientId],
    }));
  };

  const formatScaledForPrep = (ing: Ingredient): string => {
    const qty = scaleQuantity(ing.quantity, scale, ing.unit);
    const converted = convertIngredientToSystem(
      { ...ing, quantity: qty },
      kitchenProfile.defaultUnitSystem
    );
    return formatAmount(converted.quantity, converted.unit);
  };

  const checkedCount = version.ingredients.filter(
    (ing) => checkedIngredientIds[ing.id]
  ).length;

  const selectedRescue =
    RESCUE_FIXES.find((r) => r.id === selectedRescueId) ?? RESCUE_FIXES[0]!;

  return (
    <View style={styles.root}>
      {hasPhoto && <TheStill
        variant="full"
        source={dish.photoUrl}
        dishName={dish.name}
        cleanupTone={false}
        topScrim
        bottomScrim
        minTextContrast={WCAG_AA_LARGE}
        accessibilityLabel={`${dish.name}, cooking step ${safeStepIdx + 1} of ${steps.length}`}
        style={[StyleSheet.absoluteFill, { height: '100%' }]}
      />}

      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <ScrollView
          ref={scroll}
          style={styles.topScroll}
          contentContainerStyle={styles.topSection}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.topHeaderLine}>
            <Caption tone={secondaryTextTone} weight="semibold" style={{ flex: 1 }}>
              {`Step ${safeStepIdx + 1} of ${steps.length} · ${dish.name}`}
            </Caption>
            <IconCircleButton
              size={SIZES.minTouchTarget}
              variant={hasPhoto ? 'glass' : 'solid'}
              onPress={handleClose}
              accessibilityLabel="Close cook mode"
              icon={<X size={20} color={BRAND_COLORS.white} strokeWidth={2} />}
            />
          </View>

          <View style={{ flexDirection: 'row', gap: 4 }}>
            {steps.map((step, index) => (
              <Pressable key={step.id} onPress={() => goToStep(index)}
                accessibilityRole="button" accessibilityLabel={`Go to step ${index + 1}`}
                accessibilityState={{ selected: index === safeStepIdx }}
                style={{ flex: 1, paddingVertical: 12 }}>
                <View style={{ height: 4, borderRadius: 2, backgroundColor: index <= safeStepIdx ? foregroundColor : trackColor }} />
              </Pressable>
            ))}
          </View>
          {isFirstStep && getCooksForDish(dish.id)[0]?.feedback ? (
            <InsightNote label="Last time" text={getCooksForDish(dish.id)[0]?.feedback} tone={hasPhoto ? 'butter' : 'subtle'} />
          ) : null}
          <RNText
            allowFontScaling
            accessibilityRole="header"
            style={[styles.guidanceText, { color: foregroundColor }]}
          >
            {displayedStepText}
          </RNText>

          {/* Inline scaled ingredient amounts for this step */}
          {stepMentionedIngredients.length > 0 ? (
            <Caption tone={secondaryTextTone}>
              Recipe totals · {stepMentionedIngredients
                .map((ing) => {
                  const amt = formatScaledForPrep(ing);
                  return amt ? `${amt} ${ing.name.toLowerCase()}` : ing.name.toLowerCase();
                })
                .join(' · ')}
            </Caption>
          ) : null}

          {/* Appliance-aware switch when user owns a matching alternative */}
          {ownedAltEntry ? (
            <View style={styles.altWrap}>
              <InsightNote
                label={
                  activeAltAppliance
                    ? `Using your ${APPLIANCE_LABELS[activeAltAppliance]}`
                    : `You own a ${APPLIANCE_LABELS[ownedAltEntry[0]]}`
                }
                tone={hasPhoto ? 'butter' : 'subtle'}
              >
                <Pressable
                  onPress={handleToggleApplianceAlt}
                  accessibilityRole="button"
                  accessibilityLabel={
                    activeAltAppliance
                      ? 'Switch back to main method'
                      : `Use ${APPLIANCE_LABELS[ownedAltEntry[0]]} instead`
                  }
                  style={({ pressed }) => [
                    styles.altButton,
                    { opacity: pressed ? 0.65 : 1 },
                  ]}
                >
                  <Caption tone={primaryTextTone} weight="semibold">
                    {activeAltAppliance
                      ? 'Back to main method'
                      : `Use ${APPLIANCE_LABELS[ownedAltEntry[0]]} instead`}
                  </Caption>
                </Pressable>
              </InsightNote>
            </View>
          ) : null}

          {/* LookFor cue + Safety note + Expandable Why + Prep checklist */}
          {currentStep?.lookFor ? (
            <Caption tone={secondaryTextTone}>
              {`Look for: ${currentStep.lookFor}`}
            </Caption>
          ) : null}

          {currentStep?.safetyNote ? (
            <InsightNote
              label="Food safety"
              text={currentStep.safetyNote}
              tone={hasPhoto ? 'butter' : 'subtle'}
            />
          ) : null}

          <View>
            <Pressable
              onPress={() => setPrepOpen((open) => !open)}
              accessibilityRole="button"
              accessibilityState={{ expanded: prepOpen }}
              accessibilityLabel={`Ingredients checklist, ${checkedCount} of ${version.ingredients.length} ready`}
              style={styles.whyToggle}
            >
              <Caption tone={primaryTextTone} weight="semibold">
                {`Ingredients (${checkedCount}/${version.ingredients.length}) · Serves ${Math.max(1, Math.round(version.servings * scale))}`}
              </Caption>
              {prepOpen ? (
                <ChevronUp size={16} strokeWidth={2} color={foregroundColor} />
              ) : (
                <ChevronDown size={16} strokeWidth={2} color={foregroundColor} />
              )}
            </Pressable>

            {prepOpen ? (
              <View style={styles.prepList}>
                {version.ingredients.map((ing) => {
                  const checked = Boolean(checkedIngredientIds[ing.id]);
                  const amt = formatScaledForPrep(ing);
                  return (
                    <Pressable
                      key={ing.id}
                      onPress={() => handleTogglePrepItem(ing.id)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                      accessibilityLabel={`${ing.name}${amt ? `, ${amt}` : ''}`}
                      style={({ pressed }) => [
                        styles.prepRow,
                        { opacity: pressed ? 0.72 : checked ? 0.56 : 1 },
                      ]}
                    >
                      <View
                        style={[
                          styles.prepCheck,
                          {
                            borderColor: checked ? foregroundColor : subtleColor,
                            backgroundColor: checked ? foregroundColor : 'transparent',
                          },
                        ]}
                      >
                        {checked ? (
                          <Check
                            size={13}
                            strokeWidth={2.6}
                            color={hasPhoto ? BRAND_COLORS.black : BRAND_COLORS.butter}
                          />
                        ) : null}
                      </View>
                      <Caption
                        tone={primaryTextTone}
                        style={[
                          styles.prepLabel,
                          checked ? styles.prepLabelChecked : undefined,
                        ]}
                      >
                        {ing.name}
                      </Caption>
                      {amt ? (
                        <Caption tone={secondaryTextTone} tabular>
                          {amt}
                        </Caption>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </View>

          {currentStep?.why ? (
            <View>
              <Pressable
                onPress={() => setWhyOpen((open) => !open)}
                accessibilityRole="button"
                accessibilityState={{ expanded: whyOpen }}
                accessibilityLabel={whyOpen ? 'Hide why' : 'Why this step matters'}
                style={styles.whyToggle}
              >
                <Caption tone={primaryTextTone} weight="semibold">
                  {whyOpen ? 'Hide why' : 'Why this works'}
                </Caption>
                {whyOpen ? (
                  <ChevronUp size={16} strokeWidth={2} color={foregroundColor} />
                ) : (
                  <ChevronDown size={16} strokeWidth={2} color={foregroundColor} />
                )}
              </Pressable>
              {whyOpen ? (
                <InsightNote
                  text={currentStep.why}
                  tone={hasPhoto ? 'butter' : 'subtle'}
                />
              ) : null}
            </View>
          ) : null}

          {steps[safeStepIdx + 1] && !prepOpen && (
            <View style={{ gap: 4, paddingVertical: 8 }}>
              <Caption tone={secondaryTextTone} weight="semibold">Up next</Caption>
              <Body tone={secondaryTextTone} numberOfLines={2}>{steps[safeStepIdx + 1]?.text}</Body>
            </View>
          )}
          {/* Concurrent timers strip */}
          {timers.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.timerStrip}
              accessibilityRole="tablist"
              accessibilityLabel="Active timers"
            >
              {timers.map((timer) => {
                const selected = timer.id === activeTimer?.id;
                return (
                  <Pressable
                    key={timer.id}
                    onPress={() => setActiveTimerId(timer.id)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`${timer.label}, ${formatVoiceOverTime(timer.liveRemainingSeconds)}${timer.status === 'paused' ? ', paused' : timer.status === 'done' ? ', done' : ''}`}
                    style={({ pressed }) => [
                      styles.timerPill,
                      {
                        backgroundColor: selected ? pillActiveBg : pillIdleBg,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.statusDot,
                        {
                          backgroundColor:
                            timer.status === 'running'
                              ? hasPhoto
                                ? BRAND_COLORS.butter
                                : BRAND_COLORS.black
                              : timer.status === 'done'
                                ? foregroundColor
                                : 'transparent',
                          borderColor:
                            timer.status === 'running' || timer.status === 'done'
                              ? 'transparent'
                              : subtleColor,
                          borderWidth:
                            timer.status === 'running' || timer.status === 'done' ? 0 : 1.5,
                        },
                      ]}
                    />
                    <Caption
                      tone={primaryTextTone}
                      weight={selected ? 'semibold' : 'regular'}
                      tabular
                    >
                      {`${timer.label} ${formatTimerDisplay(timer.liveRemainingSeconds)}`}
                    </Caption>
                  </Pressable>
                );
              })}

              <Pressable
                onPress={handleAddConcurrentTimer}
                accessibilityRole="button"
                accessibilityLabel="Add a 5 minute timer"
                style={({ pressed }) => [
                  styles.addTimerPill,
                  { backgroundColor: pillIdleBg, opacity: pressed ? 0.78 : 1 },
                ]}
              >
                <Plus size={16} color={foregroundColor} strokeWidth={2} />
                <Caption tone={primaryTextTone}>5 min</Caption>
              </Pressable>
            </ScrollView>
          ) : null}
        </ScrollView>

        {/* Bottom zone: giant timer, thin progress line, quick actions */}
        <View style={styles.bottomSection}>
          <View style={styles.timerBlock}>
            <Caption tone={primaryTextTone} weight="semibold" accessibilityLiveRegion="polite">
              {activeTimer?.label} · {isDone ? 'Time’s up' : isRunning ? 'Running' : activeTimer?.status === 'idle' ? 'Ready to start' : 'Paused'}
            </Caption>
            <Timer
              tone={primaryTextTone}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.72}
              accessibilityLabel={
                isDone
                  ? `${activeTimer?.label ?? 'Timer'} finished`
                  : `${activeTimer?.label ?? 'Timer'}, ${formatVoiceOverTime(remainingSeconds)}`
              }
              style={[styles.timerDigits, activeTimer?.status === 'idle' && activeTimer.stepId !== currentStep?.id && { fontSize: 48, lineHeight: 54 }]}
            >
              {formatTimerDisplay(remainingSeconds)}
            </Timer>

            <View
              style={[styles.progressTrack, { backgroundColor: trackColor }]}
              accessibilityRole="progressbar"
              accessibilityValue={{
                min: 0,
                max: 100,
                now: Math.round(progress * 100),
              }}
            >
              <View
                style={[
                  styles.progressFill,
                  {
                    backgroundColor: isDone ? foregroundColor : foregroundColor,
                    width: `${Math.round(progress * 100)}%`,
                  },
                ]}
              />
            </View>

            <View style={styles.metaRow}>
              <Body tone={secondaryTextTone} style={styles.meanwhileText}>
                {isDone ? 'Time’s up' : isRunning ? 'Pause timer' : activeTimer?.status === 'paused' ? 'Resume timer' : 'Start timer'}
              </Body>

              <View style={styles.inlineControls}>
                <Pressable
                  onPress={handleTogglePause}
                  accessibilityRole="button"
                  accessibilityLabel={
                    isRunning ? 'Pause timer' : isDone ? 'Restart timer' : activeTimer?.status === 'idle' ? 'Start timer' : 'Resume timer'
                  }
                  style={({ pressed }) => [
                    styles.controlButton,
                    { backgroundColor: pillIdleBg, opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  {isRunning ? (
                    <Pause size={18} color={foregroundColor} strokeWidth={2} />
                  ) : (
                    <Play size={18} color={foregroundColor} strokeWidth={2} />
                  )}
                </Pressable>

                <Pressable
                  onPress={handleAddMinute}
                  accessibilityRole="button"
                  accessibilityLabel="Add 1 minute to timer"
                  style={({ pressed }) => [
                    styles.addMinButton,
                    { backgroundColor: pillIdleBg, opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <Caption tone={primaryTextTone} weight="semibold" tabular>
                    +1m
                  </Caption>
                </Pressable>
              </View>
            </View>
          </View>

          {/* Hands-free friendly action bar: Back, Look, Rescue, Next/Done */}
          <View style={styles.actionRow}>
            {!isFirstStep ? (
              <IconCircleButton
                size={SIZES.glassControl}
                variant={hasPhoto ? 'glass' : 'solid'}
                onPress={handlePrevStep}
                accessibilityLabel="Previous step"
                icon={<ChevronLeft size={24} color={BRAND_COLORS.white} strokeWidth={2} />}
              />
            ) : null}

            <IconCircleButton
              size={SIZES.glassControl}
              variant={hasPhoto ? 'glass' : 'solid'}
              onPress={() => { setDiscard(false); setOverview(true); }}
              accessibilityLabel="All steps and cooking options"
              icon={<ListOrdered size={22} color={BRAND_COLORS.white} strokeWidth={1.85} />}
            />

            <IconCircleButton
              size={SIZES.glassControl}
              variant={hasPhoto ? 'glass' : 'solid'}
              onPress={() => setRescueOpen(true)}
              accessibilityLabel="Rescue a cooking problem"
              icon={<LifeBuoy size={22} color={BRAND_COLORS.white} strokeWidth={1.85} />}
            />

            <PrimaryButton
              label={isLastStep ? 'Done' : 'Next'}
              variant={hasPhoto ? 'photo' : 'main'}
              onPress={handleNextOrDone}
              accessibilityLabel={
                isLastStep ? 'Finish cooking and share how it went' : 'Next step'
              }
            />
          </View>
        </View>
      </SafeAreaView>

      <Modal visible={overview} transparent animationType="slide" onRequestClose={() => setOverview(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { maxHeight: '85%' }]}>
            <View style={styles.modalHeader}>
              <Heading tone="onPhoto">All steps</Heading>
              <IconCircleButton size={44} variant="glass" onPress={() => setOverview(false)}
                accessibilityLabel="Close steps" icon={<X color="white" size={20} />} />
            </View>
            <ScrollView>
              {steps.map((step, index) => (
                <Pressable key={step.id} accessibilityRole="button" accessibilityState={{ selected: index === safeStepIdx }}
                  onPress={() => { goToStep(index); setOverview(false); }}
                  style={{ paddingVertical: 14, gap: 6 }}>
                  <Caption tone={index === safeStepIdx ? 'butter' : 'onPhotoDim'} weight="semibold">
                    Step {index + 1}{index === safeStepIdx ? ' · You’re here' : ''}
                  </Caption>
                  <Body tone="onPhoto">{step.text}</Body>
                </Pressable>
              ))}
            </ScrollView>
            <Pressable accessibilityRole="button" style={{ paddingVertical: 12 }} onPress={() => {
              if (!discard) return setDiscard(true);
              finished.current = true;
              endSession(dish.id);
              setOverview(false);
              handleClose();
            }}>
              <Body tone="butter">{discard ? 'Tap again to discard progress and timers' : 'Discard this cook'}</Body>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Rescue Sheet */}
      <Modal
        visible={rescueOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setRescueOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Title tone="onPhoto" accessibilityRole="header">
                Quick rescue
              </Title>
              <IconCircleButton
                size={SIZES.minTouchTarget}
                variant="glass"
                onPress={() => setRescueOpen(false)}
                accessibilityLabel="Close rescue sheet"
                icon={<X size={20} color={BRAND_COLORS.white} strokeWidth={2} />}
              />
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.rescuePills}
            >
              {RESCUE_FIXES.map((fix) => {
                const selected = fix.id === selectedRescue.id;
                return (
                  <Pressable
                    key={fix.id}
                    onPress={() => setSelectedRescueId(fix.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    style={[
                      styles.rescuePill,
                      {
                        backgroundColor: selected
                          ? BRAND_COLORS.butter
                          : 'rgba(255,255,255,0.12)',
                      },
                    ]}
                  >
                    <Caption
                      weight="semibold"
                      style={{
                        color: selected ? BRAND_COLORS.black : BRAND_COLORS.white,
                      }}
                    >
                      {fix.problem}
                    </Caption>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={styles.rescueBody}>
              <Heading tone="onPhoto">{selectedRescue.problem}</Heading>
              <Body tone="onPhotoDim">{selectedRescue.fix}</Body>
            </View>

            <View style={styles.modalFooter}>
              <PrimaryButton
                label="Back to cooking"
                variant="photo"
                onPress={() => setRescueOpen(false)}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: BRAND_COLORS.butter,
  },
  safeArea: {
    flex: 1,
    alignSelf: 'center',
    width: '100%',
    maxWidth: 640,
    justifyContent: 'space-between',
  },
  topScroll: {
    flex: 1,
  },
  topSection: {
    paddingTop: SPACING.sm,
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.md,
    paddingBottom: SPACING.lg,
  },
  topHeaderLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  guidanceText: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 30,
    lineHeight: 34,
    letterSpacing: -0.9,
    textAlign: 'left',
  },
  altWrap: {
    marginTop: 2,
  },
  altButton: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  whyToggle: {
    minHeight: SIZES.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    alignSelf: 'flex-start',
  },
  prepList: {
    gap: 2,
    paddingBottom: SPACING.xs,
  },
  prepRow: {
    minHeight: SIZES.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm + 2,
  },
  prepCheck: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  prepLabel: {
    flex: 1,
  },
  prepLabelChecked: {
    textDecorationLine: 'line-through',
  },
  timerStrip: {
    gap: SPACING.sm,
    alignItems: 'center',
    paddingVertical: SPACING.xs,
  },
  timerPill: {
    minHeight: SIZES.minTouchTarget,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  addTimerPill: {
    minHeight: SIZES.minTouchTarget,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  bottomSection: {
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.lg,
    gap: SPACING.lg,
  },
  timerBlock: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.sm,
  },
  timerDigits: {
    letterSpacing: -3,
  },
  progressTrack: {
    height: 4,
    borderRadius: RADII.pill,
    overflow: 'hidden',
    width: '100%',
  },
  progressFill: {
    height: '100%',
    borderRadius: RADII.pill,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  meanwhileText: {
    flex: 1,
  },
  inlineControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  controlButton: {
    width: SIZES.minTouchTarget,
    height: SIZES.minTouchTarget,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addMinButton: {
    minWidth: SIZES.minTouchTarget,
    height: SIZES.minTouchTarget,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionRow: {
    paddingHorizontal: SPACING.controlMargin,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: BRAND_COLORS.black,
    borderTopLeftRadius: RADII.photoLarge,
    borderTopRightRadius: RADII.photoLarge,
    paddingHorizontal: SPACING.textMargin,
    paddingTop: SPACING.xl,
    paddingBottom: SPACING.xxxl,
    gap: SPACING.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rescuePills: {
    gap: SPACING.sm,
  },
  rescuePill: {
    minHeight: SIZES.minTouchTarget,
    borderRadius: RADII.pill,
    paddingHorizontal: SPACING.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rescueBody: {
    gap: SPACING.sm,
  },
  modalFooter: {
    flexDirection: 'row',
    marginTop: SPACING.sm,
  },
});
