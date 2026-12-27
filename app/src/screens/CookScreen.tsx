import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as RNText,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Haptics from 'expo-haptics';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  LifeBuoy,
  ListOrdered,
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
  useDishDetails,
  type Appliance,
  type Ingredient,
} from '@/core';
import {
  Body,
  Caption,
  DuskBackground,
  FONT_FAMILY,
  Heading,
  InsightNote,
  Plate,
  PrimaryButton,
  SIZES,
  SPACING,
  ThemeProvider,
  Title,
} from '@/ui';
import {
  computeTimerProgress,
  formatTimerDisplay,
  formatVoiceOverTime,
} from './cook-look/formatTime';
import {
  clearCookSession,
  cookSessionKey,
  loadCookSession,
  saveCookSession,
  type SavedCookSession,
} from './cook-look/cookSession';
import { StatusView } from './cook-look/StatusView';
import type { CookTimer, ScreenDataState } from './cook-look/types';
import { useCookTimers } from './cook-look/useCookTimers';
import { useSession } from '@/core/session';

export interface CookScreenProps {
  dishId?: string;
  versionId?: string;
  /** Optional seconds to add immediately when returning from Look rescue flow */
  incomingAddSeconds?: number;
  incomingTimerId?: string;
  /** Optional forced state for previewing loading / empty / error / offline */
  state?: ScreenDataState;
  /** Optional scale multiplier passed from DishScreen */
  scale?: number;
}

const WHITE = '#FFFFFF';
const GLOW = '#FFC5A0';
const DIM = 'rgba(255,255,255,0.72)';
const CARD = 'rgba(255,255,255,0.12)';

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

function DuskIconButton({
  icon,
  onPress,
  accessibilityLabel,
  size = 52,
}: {
  icon: React.ReactNode;
  onPress: () => void;
  accessibilityLabel: string;
  size?: number;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        styles.iconButton,
        { width: size, height: size, borderRadius: size / 2, opacity: pressed ? 0.7 : 1, transform: pressed ? [{ scale: 0.95 }] : [] },
      ]}
    >
      {icon}
    </Pressable>
  );
}

export function CookScreen(props: CookScreenProps) {
  const router = useRouter();
  const session = useSession();
  const { dishes, getDishById, getVersion, loadDish } = useButterthumb();
  const id = props.dishId ?? dishes[0]?.id;
  const detailStatus = useDishDetails(id);
  const dish = getDishById(id);
  const versionId = props.versionId ?? dish?.currentVersionId;
  const version = getVersion(versionId);
  const sessionKey = dish && version
    ? cookSessionKey(session.data.user.actorId, session.data.household.id, dish.id)
    : null;
  const [restored, setRestored] = useState<{ versionId: string; session: SavedCookSession | null } | null>(null);

  useEffect(() => {
    if (!sessionKey || !version) return undefined;
    let alive = true;
    void loadCookSession(sessionKey, version.id).then((saved) => {
      if (alive) setRestored({ versionId: version.id, session: saved });
    });
    return () => { alive = false; };
  }, [sessionKey, version?.id]);

  const loadingRestored = Boolean(dish && version && sessionKey) && restored?.versionId !== version?.id;
  if (detailStatus !== 'ready' || !version || !dish || !sessionKey || loadingRestored) {
    const viewState = detailStatus === 'error'
      ? 'error'
      : detailStatus === 'loading' || loadingRestored || !id
        ? 'loading'
        : 'empty';
    return (
      <StatusView
        state={viewState}
        dominantHex="#5E3A1E"
        context="cook"
        onBack={() => router.back()}
        onRetry={() => { if (id) void loadDish(id).catch(() => undefined); }}
      />
    );
  }

  return (
    <ReadyCookScreen
      {...props}
      dishId={dish.id}
      versionId={version.id}
      sessionKey={sessionKey}
      restoredSession={restored?.session ?? null}
      key={version.id}
    />
  );
}

function ReadyCookScreen({
  dishId,
  versionId,
  incomingAddSeconds,
  incomingTimerId,
  state = 'ready',
  scale: requestedScale,
  sessionKey,
  restoredSession = null,
}: CookScreenProps & { sessionKey: string; restoredSession?: SavedCookSession | null }) {
  const router = useRouter();
  const {
    dishes,
    kitchenProfile,
    getDishById,
    getVersion,
    getCooksForDish,
    sessions,
    saveSession,
    endSession,
    logCook,
  } = useButterthumb();

  const dish = useMemo(() => (dishId ? getDishById(dishId) : dishes[0]), [dishId, dishes, getDishById]);
  const version = useMemo(
    () => (dish ? getVersion(versionId ?? dish.currentVersionId) : undefined),
    [dish, getVersion, versionId],
  );

  const [saved] = useState(() => sessions.find((entry) =>
    entry.dishId === dish?.id && entry.versionId === version?.id &&
    (requestedScale === undefined || requestedScale === entry.scale),
  ));
  const scale = requestedScale ?? saved?.scale ?? 1;
  const finished = useRef(false);

  useFocusEffect(useCallback(() => {
    if (Platform.OS === 'web') return undefined;
    const tag = 'butterthumb-cook';
    const active = activateKeepAwakeAsync(tag);
    void active.catch(() => undefined);
    return () => { void active.then(() => deactivateKeepAwake(tag)).catch(() => undefined); };
  }, []));

  const initialTimers = useMemo<CookTimer[]>(() => {
    if (!version) return [];
    const timedSteps = version.steps.filter(
      (step) => typeof step.timerSeconds === 'number' && step.timerSeconds > 0,
    );
    if (timedSteps.length === 0) {
      return [{
        id: 'timer-main',
        label: 'Kitchen',
        durationSeconds: Math.max(60, version.minutes * 60),
        remainingMs: Math.max(60, version.minutes * 60) * 1000,
        endAt: null,
        status: 'paused',
      }];
    }
    return timedSteps.map((step) => {
      const secs = step.timerSeconds ?? 300;
      return {
        id: `timer-${step.id}`,
        label: `Step ${version.steps.findIndex((item) => item.id === step.id) + 1}`,
        durationSeconds: secs,
        remainingMs: secs * 1000,
        endAt: null,
        status: 'idle' as const,
        stepId: step.id,
      };
    });
  }, [version]);

  const [stepIndex, setStepIndex] = useState(restoredSession?.stepIndex ?? saved?.step ?? 0);
  const [localState, setLocalState] = useState<ScreenDataState>(state);
  const [usingAltByStep, setUsingAltByStep] = useState<Record<string, Appliance | null>>(
    restoredSession?.usingAltByStep ?? saved?.methods ?? {},
  );
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [discardArmed, setDiscardArmed] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const [prepOpen, setPrepOpen] = useState(false);
  const [checkedIngredientIds, setCheckedIngredientIds] = useState<Record<string, boolean>>(
    restoredSession?.checkedIngredientIds ?? saved?.checked ?? {},
  );
  const [rescueOpen, setRescueOpen] = useState(false);
  const [selectedRescueId, setSelectedRescueId] = useState<string>(RESCUE_FIXES[0]?.id ?? 'salty');
  const [finishing, setFinishing] = useState(false);
  const finishingRef = useRef(false);
  const appliedIncomingRef = useRef<number | null>(null);

  useEffect(() => { setLocalState(state); }, [state]);

  const handleTimerComplete = useCallback(() => {
    if (Platform.OS !== 'web') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
  }, []);

  const {
    timers,
    activeTimer,
    activeTimerId,
    setActiveTimerId,
    togglePause,
    addSeconds,
    addTimer,
  } = useCookTimers({
    dishId: dish?.id ?? 'unknown',
    dishName: dish?.name ?? 'Dinner',
    initialTimers: restoredSession?.timers.length
      ? restoredSession.timers
      : saved?.timers?.length
        ? saved.timers
        : initialTimers,
    initialActiveTimerId: restoredSession?.activeTimerId ?? saved?.activeTimerId,
    onTimerComplete: handleTimerComplete,
  });

  const liveTimersRef = useRef(timers);
  liveTimersRef.current = timers;
  const timersSignature = timers
    .map((timer) => `${timer.id}|${timer.status}|${timer.endAt ?? ''}|${timer.durationSeconds}|${timer.stepId ?? ''}`)
    .join(',');

  useEffect(() => {
    if (!dish || !version || localState !== 'ready' || finishingRef.current) return;
    void saveCookSession(sessionKey, {
      versionId: version.id,
      stepIndex,
      checkedIngredientIds,
      usingAltByStep,
      timers: liveTimersRef.current.map((timer) => ({
        id: timer.id,
        label: timer.label,
        durationSeconds: timer.durationSeconds,
        remainingMs: Math.max(0, Math.round(timer.liveRemainingMs)),
        endAt: timer.endAt,
        status: timer.status,
        ...(timer.stepId ? { stepId: timer.stepId } : {}),
      })),
      activeTimerId,
    });
  }, [dish?.id, version?.id, localState, sessionKey, stepIndex, checkedIngredientIds, usingAltByStep, timersSignature, activeTimerId]);

  useEffect(() => {
    if (!dish || !version || localState !== 'ready' || finished.current) return;
    saveSession({
      dishId: dish.id,
      versionId: version.id,
      step: stepIndex,
      scale,
      checked: checkedIngredientIds,
      methods: usingAltByStep,
      timers: liveTimersRef.current.map((timer) => ({
        id: timer.id,
        label: timer.label,
        durationSeconds: timer.durationSeconds,
        remainingMs: Math.max(0, Math.round(timer.liveRemainingMs)),
        endAt: timer.endAt,
        status: timer.status,
        ...(timer.stepId ? { stepId: timer.stepId } : {}),
      })),
      activeTimerId,
    });
  }, [dish?.id, version?.id, localState, stepIndex, scale, checkedIngredientIds, usingAltByStep, timersSignature, activeTimerId, saveSession]);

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
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [router]);

  if (localState !== 'ready' || !dish || !version) {
    return (
      <StatusView
        state={!dish || !version ? 'empty' : localState === 'ready' ? 'loading' : localState}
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

  const ownedAltEntry = currentStep?.applianceAlt
    ? (Object.entries(currentStep.applianceAlt).find(([appKey]) =>
        kitchenProfile.appliances.includes(appKey as Appliance),
      ) as [Appliance, { text: string; timerSeconds?: number }] | undefined)
    : undefined;
  const activeAltAppliance = currentStep ? usingAltByStep[currentStep.id] ?? null : null;
  const activeAltData = activeAltAppliance && currentStep?.applianceAlt
    ? currentStep.applianceAlt[activeAltAppliance]
    : undefined;
  const displayedStepText = activeAltData?.text ?? currentStep?.text ?? dish.name;

  const stepMentionedIngredients = version.ingredients.filter((ingredient) => {
    const words = displayedStepText.toLowerCase().match(/[a-z]+/g) ?? [];
    return ingredient.name.toLowerCase().split(/[^a-z]+/).some((token) =>
      token.length >= 3 &&
      !['the', 'and', 'with', 'fresh', 'large', 'small', 'ground'].includes(token) &&
      words.some((word) => word === token || word === token + 's' || token === word + 's'),
    );
  });

  const remainingSeconds = activeTimer?.liveRemainingSeconds ?? 0;
  const progress = activeTimer
    ? computeTimerProgress(activeTimer.durationSeconds, activeTimer.liveRemainingMs)
    : 0;
  const isRunning = activeTimer?.status === 'running';
  const isDone = activeTimer?.status === 'done';

  const goToStep = (index: number) => {
    const next = Math.max(0, Math.min(steps.length - 1, index));
    setWhyOpen(false);
    setPrepOpen(false);
    setStepIndex(next);
    const timer = timers.find((entry) => entry.stepId === steps[next]?.id);
    if (timer) setActiveTimerId(timer.id);
  };

  const handlePrevStep = () => {
    if (isFirstStep) return;
    if (Platform.OS !== 'web') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    goToStep(safeStepIdx - 1);
  };

  const handleNextOrDone = () => {
    if (isLastStep) {
      if (finishingRef.current) return;
      finishingRef.current = true;
      finished.current = true;
      setFinishing(true);
      void (async () => {
        try {
          const cook = await logCook(dish.id, undefined, undefined, undefined, version.id);
          await clearCookSession(sessionKey);
          endSession(dish.id);
          router.push({
            pathname: '/after-dinner/[cookId]',
            params: { cookId: cook.id, dishId: dish.id, versionId: version.id },
          } as Href);
        } catch {
          finishingRef.current = false;
          finished.current = false;
          setFinishing(false);
          Alert.alert('Could not log this cook', 'Your progress is saved. Check your connection and try again.');
        }
      })();
      return;
    }
    if (Platform.OS !== 'web') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    goToStep(safeStepIdx + 1);
  };

  const handleOpenLook = () => {
    const query = new URLSearchParams();
    if (currentStep?.id) query.set('stepId', currentStep.id);
    query.set('versionId', version.id);
    if (activeTimer?.id) query.set('timerId', activeTimer.id);
    const qs = query.toString();
    router.push(`/look/${dish.id}${qs ? `?${qs}` : ''}` as Href);
  };

  const handleToggleApplianceAlt = () => {
    if (!currentStep || !ownedAltEntry) return;
    if (Platform.OS !== 'web') void Haptics.selectionAsync();
    const [appliance] = ownedAltEntry;
    setUsingAltByStep((prev) => ({
      ...prev,
      [currentStep.id]: prev[currentStep.id] === appliance ? null : appliance,
    }));
  };

  const handleTogglePause = () => {
    if (!activeTimer) return;
    if (Platform.OS !== 'web') void Haptics.selectionAsync();
    togglePause(activeTimer.id);
  };

  const handleAddMinute = () => {
    if (!activeTimer) return;
    if (Platform.OS !== 'web') void Haptics.selectionAsync();
    addSeconds(activeTimer.id, 60);
  };

  const handleAddConcurrentTimer = () => {
    if (Platform.OS !== 'web') void Haptics.selectionAsync();
    addTimer(`Timer ${timers.length + 1}`, 5 * 60, currentStep?.id);
  };

  const handleTogglePrepItem = (ingredientId: string) => {
    if (Platform.OS !== 'web') void Haptics.selectionAsync();
    setCheckedIngredientIds((prev) => ({ ...prev, [ingredientId]: !prev[ingredientId] }));
  };

  const formatScaledForPrep = (ingredient: Ingredient): string => {
    const qty = scaleQuantity(ingredient.quantity, scale, ingredient.unit);
    const converted = convertIngredientToSystem(
      { ...ingredient, quantity: qty },
      kitchenProfile.defaultUnitSystem,
    );
    return formatAmount(converted.quantity, converted.unit);
  };

  const checkedCount = version.ingredients.filter((ingredient) => checkedIngredientIds[ingredient.id]).length;
  const selectedRescue = RESCUE_FIXES.find((item) => item.id === selectedRescueId) ?? RESCUE_FIXES[0]!;
  const lastTimeNote = isFirstStep ? getCooksForDish(dish.id)[0]?.feedback : undefined;
  const timerStatusLabel =
    isDone ? 'Time’s up' : isRunning ? 'Pause timer' : activeTimer?.status === 'idle' ? 'Start timer' : 'Resume timer';

  const handleDiscard = () => {
    if (!discardArmed) {
      setDiscardArmed(true);
      return;
    }
    finished.current = true;
    endSession(dish.id);
    void clearCookSession(sessionKey);
    setOverviewOpen(false);
    handleClose();
  };

  const scaledIngredientsLabel = stepMentionedIngredients
    .map((ingredient) => {
      const amount = formatScaledForPrep(ingredient);
      return amount ? `${amount} ${ingredient.name.toLowerCase()}` : ingredient.name.toLowerCase();
    })
    .join(' · ');

  return (
    <ThemeProvider initialMode="dark">
    <DuskBackground>
      <StatusBar style="light" />
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.headerRow}>
          <Pressable
            onPress={handleClose}
            accessibilityRole="button"
            accessibilityLabel="Stop cooking"
            style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}
          >
            <Plate
              dishName={dish.name}
              ingredients={version.ingredients.map((item) => item.name)}
              photoSource={dish.photoUrl ?? null}
              size={46}
              shadow={false}
            />
          </Pressable>
          <View style={styles.headerCopy}>
            <RNText style={styles.headerName} numberOfLines={1}>{dish.name}</RNText>
            <RNText style={styles.headerStep}>{`Step ${safeStepIdx + 1} of ${steps.length}`}</RNText>
          </View>
          <View style={styles.headerActions}>
            <DuskIconButton
              size={44}
              onPress={() => { setDiscardArmed(false); setOverviewOpen(true); }}
              accessibilityLabel="All steps and cooking options"
              icon={<ListOrdered size={21} color={WHITE} strokeWidth={1.9} />}
            />
            <DuskIconButton
              size={44}
              onPress={handleOpenLook}
              accessibilityLabel="Take a look with the camera"
              icon={<Camera size={21} color={WHITE} strokeWidth={1.9} />}
            />
          </View>
        </View>

        <ScrollView
          style={styles.topScroll}
          contentContainerStyle={styles.topSection}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.progressRow}>
            {steps.map((step, index) => (
              <Pressable
                key={step.id}
                onPress={() => goToStep(index)}
                accessibilityRole="button"
                accessibilityLabel={`Go to step ${index + 1}`}
                accessibilityState={{ selected: index === safeStepIdx }}
                style={styles.progressHit}
              >
                <View
                  style={[
                    styles.progressSegment,
                    { backgroundColor: index <= safeStepIdx ? WHITE : 'rgba(255,255,255,0.22)' },
                  ]}
                />
              </Pressable>
            ))}
          </View>

          {lastTimeNote ? (
            <InsightNote label="Last time" text={lastTimeNote} tone="butter" />
          ) : null}

          <RNText allowFontScaling accessibilityRole="header" style={styles.guidanceText}>
            {displayedStepText}
          </RNText>

          {stepMentionedIngredients.length > 0 ? (
            <RNText style={styles.recipeTotals}>{`Recipe totals · ${scaledIngredientsLabel}`}</RNText>
          ) : null}

          {ownedAltEntry ? (
            <View style={styles.altWrap}>
              <InsightNote
                label={
                  activeAltAppliance
                    ? `Using your ${APPLIANCE_LABELS[activeAltAppliance]}`
                    : `You own a ${APPLIANCE_LABELS[ownedAltEntry[0]]}`
                }
                tone="butter"
              >
                <Pressable
                  onPress={handleToggleApplianceAlt}
                  accessibilityRole="button"
                  accessibilityLabel={
                    activeAltAppliance
                      ? 'Switch back to main method'
                      : `Use ${APPLIANCE_LABELS[ownedAltEntry[0]]} instead`
                  }
                  style={({ pressed }) => [styles.altButton, { opacity: pressed ? 0.65 : 1 }]}
                >
                  <RNText style={styles.altButtonText}>
                    {activeAltAppliance
                      ? 'Back to main method'
                      : `Use ${APPLIANCE_LABELS[ownedAltEntry[0]]} instead`}
                  </RNText>
                </Pressable>
              </InsightNote>
            </View>
          ) : null}

          {currentStep?.lookFor ? (
            <RNText style={styles.secondaryText}>{`Look for: ${currentStep.lookFor}`}</RNText>
          ) : null}

          {currentStep?.safetyNote ? (
            <InsightNote label="Food safety" text={currentStep.safetyNote} tone="butter" />
          ) : null}

          <View>
            <Pressable
              onPress={() => setPrepOpen((open) => !open)}
              accessibilityRole="button"
              accessibilityState={{ expanded: prepOpen }}
              accessibilityLabel={`Ingredients checklist, ${checkedCount} of ${version.ingredients.length} ready`}
              style={styles.toggleRow}
            >
              <RNText style={styles.toggleLabel}>
                {`Ingredients (${checkedCount}/${version.ingredients.length}) · Serves ${Math.max(1, Math.round(version.servings * scale))}`}
              </RNText>
              {prepOpen ? (
                <ChevronUp size={16} strokeWidth={2} color={WHITE} />
              ) : (
                <ChevronDown size={16} strokeWidth={2} color={WHITE} />
              )}
            </Pressable>

            {prepOpen ? (
              <View style={styles.prepList}>
                {version.ingredients.map((ingredient) => {
                  const checked = Boolean(checkedIngredientIds[ingredient.id]);
                  const amount = formatScaledForPrep(ingredient);
                  return (
                    <Pressable
                      key={ingredient.id}
                      onPress={() => handleTogglePrepItem(ingredient.id)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                      accessibilityLabel={`${ingredient.name}${amount ? `, ${amount}` : ''}`}
                      style={({ pressed }) => [
                        styles.prepRow,
                        { opacity: pressed ? 0.72 : checked ? 0.56 : 1 },
                      ]}
                    >
                      <View
                        style={[
                          styles.prepCheck,
                          {
                            borderColor: checked ? WHITE : 'rgba(255,255,255,0.55)',
                            backgroundColor: checked ? WHITE : 'transparent',
                          },
                        ]}
                      >
                        {checked ? <Check size={13} strokeWidth={2.6} color="#22242D" /> : null}
                      </View>
                      <RNText style={[styles.prepName, checked && styles.prepNameChecked]}>
                        {ingredient.name}
                      </RNText>
                      {amount ? <RNText style={styles.prepAmount}>{amount}</RNText> : null}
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
                style={styles.toggleRow}
              >
                <RNText style={styles.toggleLabel}>{whyOpen ? 'Hide why' : 'Why this works'}</RNText>
                {whyOpen ? (
                  <ChevronUp size={16} strokeWidth={2} color={WHITE} />
                ) : (
                  <ChevronDown size={16} strokeWidth={2} color={WHITE} />
                )}
              </Pressable>
              {whyOpen ? <InsightNote text={currentStep.why} tone="butter" /> : null}
            </View>
          ) : null}

          {steps[safeStepIdx + 1] && !prepOpen ? (
            <View style={styles.upNext}>
              <RNText style={styles.upNextLabel}>Up next</RNText>
              <RNText style={styles.upNextText} numberOfLines={2}>{steps[safeStepIdx + 1]?.text}</RNText>
            </View>
          ) : null}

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
                        backgroundColor: selected ? 'rgba(255,255,255,0.22)' : CARD,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.statusDot,
                        {
                          backgroundColor: timer.status === 'running' || timer.status === 'done' ? GLOW : 'transparent',
                          borderColor: 'rgba(255,255,255,0.55)',
                          borderWidth: timer.status === 'running' || timer.status === 'done' ? 0 : 1.5,
                        },
                      ]}
                    />
                    <RNText style={[styles.timerPillText, selected && styles.timerPillTextSelected]}>
                      {`${timer.label} ${formatTimerDisplay(timer.liveRemainingSeconds)}`}
                    </RNText>
                  </Pressable>
                );
              })}
              <Pressable
                onPress={handleAddConcurrentTimer}
                accessibilityRole="button"
                accessibilityLabel="Add a 5 minute timer"
                style={({ pressed }) => [styles.timerPill, { backgroundColor: CARD, opacity: pressed ? 0.78 : 1 }]}
              >
                <Plus size={16} color={WHITE} strokeWidth={2} />
                <RNText style={styles.timerPillText}>5 min</RNText>
              </Pressable>
            </ScrollView>
          ) : null}
        </ScrollView>

        <View style={styles.bottomSection}>
          <View style={styles.timerBlock}>
            <RNText style={styles.timerLabel}>
              {activeTimer?.label ?? 'Timer'} · {timerStatusLabel}
            </RNText>
            <Pressable
              onPress={handleTogglePause}
              accessibilityRole="button"
              accessibilityLabel={
                isDone
                  ? `${activeTimer?.label ?? 'Timer'} finished`
                  : `${activeTimer?.label ?? 'Timer'}, ${formatVoiceOverTime(remainingSeconds)}`
              }
            >
              <RNText style={styles.timerDigits} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>
                {formatTimerDisplay(remainingSeconds)}
              </RNText>
            </Pressable>

            <View
              style={styles.progressTrack}
              accessibilityRole="progressbar"
              accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
            >
              <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
            </View>

            <View style={styles.metaRow}>
              <RNText style={styles.meanwhileText} numberOfLines={2}>
                {isDone
                  ? 'Time’s up. Give it a look.'
                  : activeAltData
                    ? `${APPLIANCE_LABELS[activeAltAppliance!]} mode`
                    : isRunning
                      ? 'Pause timer'
                      : activeTimer?.status === 'paused'
                        ? 'Resume timer'
                        : 'Start timer'}
              </RNText>

              <View style={styles.inlineControls}>
                <Pressable
                  onPress={handleTogglePause}
                  accessibilityRole="button"
                  accessibilityLabel={
                    isRunning
                      ? 'Pause timer'
                      : isDone
                        ? 'Restart timer'
                        : activeTimer?.status === 'idle'
                          ? 'Start timer'
                          : 'Resume timer'
                  }
                  style={({ pressed }) => [styles.controlButton, { opacity: pressed ? 0.72 : 1 }]}
                >
                  {isRunning ? (
                    <Pause size={18} color={WHITE} strokeWidth={2} />
                  ) : (
                    <Play size={18} color={WHITE} strokeWidth={2} />
                  )}
                </Pressable>

                <Pressable
                  onPress={handleAddMinute}
                  accessibilityRole="button"
                  accessibilityLabel="Add 1 minute to timer"
                  style={({ pressed }) => [styles.addMinButton, { opacity: pressed ? 0.72 : 1 }]}
                >
                  <RNText style={styles.addMinText}>+1m</RNText>
                </Pressable>
              </View>
            </View>
          </View>

          <View style={styles.actionRow}>
            {!isFirstStep ? (
              <DuskIconButton
                onPress={handlePrevStep}
                accessibilityLabel="Previous step"
                icon={<ChevronLeft size={24} color={WHITE} strokeWidth={2} />}
              />
            ) : null}

            <DuskIconButton
              onPress={() => setRescueOpen(true)}
              accessibilityLabel="Rescue a cooking problem"
              icon={<LifeBuoy size={22} color={WHITE} strokeWidth={1.85} />}
            />

            <PrimaryButton
              label={isLastStep ? 'Done' : 'Next'}
              variant="photo"
              loading={isLastStep && finishing}
              onPress={handleNextOrDone}
              accessibilityLabel={isLastStep ? 'Finish cooking and share how it went' : 'Next step'}
            />
          </View>
        </View>
      </SafeAreaView>

      <Modal
        visible={overviewOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setOverviewOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.sheet, { maxHeight: '82%' }]}>
            <ThemeProvider initialMode="light">
              <View style={styles.sheetHeader}>
                <Title>All steps</Title>
                <Pressable
                  onPress={() => setOverviewOpen(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Close steps"
                  style={styles.sheetClose}
                >
                  <X size={19} color="#1A1B1E" strokeWidth={2} />
                </Pressable>
              </View>
              <ScrollView>
                {steps.map((step, index) => (
                  <Pressable
                    key={step.id}
                    onPress={() => { goToStep(index); setOverviewOpen(false); }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: index === safeStepIdx }}
                    style={styles.overviewRow}
                  >
                    <Caption tone="secondary" weight="semibold">
                      Step {index + 1}{index === safeStepIdx ? ' · You’re here' : ''}
                    </Caption>
                    <Body>{step.text}</Body>
                  </Pressable>
                ))}
              </ScrollView>
              <Pressable onPress={handleDiscard} accessibilityRole="button" style={styles.discardButton}>
                <Body tone="hot" weight="semibold">
                  {discardArmed ? 'Tap again to discard progress and timers' : 'Discard this cook'}
                </Body>
              </Pressable>
            </ThemeProvider>
          </View>
        </View>
      </Modal>

      <Modal
        visible={rescueOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setRescueOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.sheet}>
            <ThemeProvider initialMode="light">
            <View style={styles.sheetHeader}>
              <Title accessibilityRole="header" style={styles.sheetTitle}>Quick rescue</Title>
              <Pressable
                onPress={() => setRescueOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Close rescue sheet"
                style={styles.sheetClose}
              >
                <X size={20} color="#1A1B1E" strokeWidth={2} />
              </Pressable>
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
                      { backgroundColor: selected ? '#1A1B1E' : 'rgba(26,27,30,0.07)' },
                    ]}
                  >
                    <Caption weight="semibold" style={{ color: selected ? '#F4F3F1' : '#1A1B1E' }}>
                      {fix.problem}
                    </Caption>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={styles.rescueBody}>
              <Heading>{selectedRescue.problem}</Heading>
              <Body tone="secondary">{selectedRescue.fix}</Body>
            </View>

            <View style={styles.sheetFooter}>
              <PrimaryButton
                label="Back to cooking"
                variant="main"
                onPress={() => setRescueOpen(false)}
              />
            </View>
            </ThemeProvider>
          </View>
        </View>
      </Modal>
    </DuskBackground>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    alignSelf: 'center',
    width: '100%',
    maxWidth: 640,
    justifyContent: 'space-between',
  },
  iconButton: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: CARD,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 22,
    paddingTop: 6,
  },
  headerCopy: {
    flex: 1,
    gap: 1,
  },
  headerName: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: -0.4,
    color: WHITE,
  },
  headerStep: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 16,
    lineHeight: 20,
    color: DIM,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  topScroll: {
    flex: 1,
  },
  topSection: {
    paddingTop: 14,
    paddingHorizontal: 24,
    gap: 14,
    paddingBottom: 20,
  },
  progressRow: {
    flexDirection: 'row',
    gap: 4,
  },
  progressHit: {
    flex: 1,
    paddingVertical: 10,
  },
  progressSegment: {
    height: 4,
    borderRadius: 2,
  },
  guidanceText: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 27,
    lineHeight: 33,
    letterSpacing: -1.05,
    color: WHITE,
  },
  recipeTotals: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 15,
    lineHeight: 21,
    color: DIM,
  },
  secondaryText: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 16,
    lineHeight: 22,
    color: DIM,
  },
  altWrap: {
    marginTop: 2,
  },
  altButton: {
    minHeight: 44,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  altButtonText: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 16,
    lineHeight: 21,
    color: GLOW,
  },
  toggleRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
  },
  toggleLabel: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 16,
    lineHeight: 21,
    color: WHITE,
  },
  prepList: {
    gap: 2,
    paddingBottom: 4,
  },
  prepRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  prepCheck: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  prepName: {
    flex: 1,
    fontFamily: FONT_FAMILY.regular,
    fontSize: 17,
    lineHeight: 22,
    color: WHITE,
  },
  prepNameChecked: {
    textDecorationLine: 'line-through',
  },
  prepAmount: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 15,
    lineHeight: 20,
    color: DIM,
    fontVariant: ['tabular-nums'],
  },
  upNext: {
    gap: 3,
    paddingVertical: 4,
  },
  upNextLabel: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 15,
    lineHeight: 20,
    color: DIM,
  },
  upNextText: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 17,
    lineHeight: 23,
    color: DIM,
  },
  timerStrip: {
    gap: 8,
    alignItems: 'center',
    paddingVertical: 4,
  },
  timerPill: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  timerPillText: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 15,
    lineHeight: 20,
    color: WHITE,
    fontVariant: ['tabular-nums'],
  },
  timerPillTextSelected: {
    fontFamily: FONT_FAMILY.semibold,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  bottomSection: {
    paddingTop: 8,
    paddingBottom: 12,
    gap: 16,
  },
  timerBlock: {
    paddingHorizontal: 24,
    gap: 6,
  },
  timerLabel: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 15,
    lineHeight: 20,
    color: DIM,
  },
  timerDigits: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 62,
    lineHeight: 68,
    letterSpacing: -2.6,
    color: WHITE,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    width: '100%',
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: WHITE,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  meanwhileText: {
    flex: 1,
    fontFamily: FONT_FAMILY.regular,
    fontSize: 17,
    lineHeight: 23,
    color: DIM,
  },
  inlineControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  controlButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: CARD,
  },
  addMinButton: {
    minWidth: 52,
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: CARD,
  },
  addMinText: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 15,
    lineHeight: 20,
    color: WHITE,
    fontVariant: ['tabular-nums'],
  },
  actionRow: {
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(8, 9, 13, 0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#F4F3F1',
    borderTopLeftRadius: 38,
    borderTopRightRadius: 38,
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 32,
    gap: 16,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  sheetTitle: {
    fontSize: 31,
    lineHeight: 35,
    letterSpacing: -1.4,
  },
  sheetClose: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(26,27,30,0.07)',
  },
  overviewRow: {
    paddingVertical: 12,
    gap: 4,
  },
  discardButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingTop: 6,
  },
  rescuePills: {
    gap: 8,
  },
  rescuePill: {
    minHeight: 44,
    borderRadius: 16,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rescueBody: {
    gap: 6,
  },
  sheetFooter: {
    flexDirection: 'row',
    marginTop: 4,
  },
});
