import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as RNText,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Camera, Pause, Play, Plus, X } from 'lucide-react-native';
import {
  Body,
  BRAND_COLORS,
  Caption,
  FONT_FAMILY,
  IconCircleButton,
  PrimaryButton,
  RADII,
  SIZES,
  SPACING,
  TheStill,
  Timer,
  WCAG_AA_LARGE,
} from '@/ui';
import {
  computeTimerProgress,
  formatTimerDisplay,
  formatVoiceOverTime,
} from './cook-look/formatTime';
import { resolveCookSession } from './cook-look/previewData';
import { StatusView } from './cook-look/StatusView';
import type { ScreenDataState } from './cook-look/types';
import { useCookTimers } from './cook-look/useCookTimers';

export interface CookScreenProps {
  dishId?: string;
  /** Optional seconds to add immediately when returning from Look rescue flow */
  incomingAddSeconds?: number;
  incomingTimerId?: string;
  /** Optional forced state for previewing loading / empty / error / offline */
  state?: ScreenDataState;
}

export function CookScreen({
  dishId,
  incomingAddSeconds,
  incomingTimerId,
  state = 'ready',
}: CookScreenProps) {
  const router = useRouter();
  const session = resolveCookSession(dishId);
  const [stepIndex, setStepIndex] = useState(session.initialStepIndex);
  const [localState, setLocalState] = useState<ScreenDataState>(state);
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
    activeTimer,
    activeTimerId,
    setActiveTimerId,
    togglePause,
    addSeconds,
    addTimer,
  } = useCookTimers({
    dishId: session.dish.id,
    dishName: session.dish.name,
    initialTimers: session.initialTimers,
    onTimerComplete: handleTimerComplete,
  });

  // Apply rescue time sent back from Look screen (S6) once per incoming param.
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

  if (localState !== 'ready') {
    return (
      <StatusView
        state={localState}
        dominantHex={session.dominantHex}
        context="cook"
        onBack={handleClose}
        onRetry={() => setLocalState('ready')}
      />
    );
  }

  const steps = session.version.steps;
  const currentStep = steps[Math.min(stepIndex, steps.length - 1)] ?? steps[0];
  const isLastStep = stepIndex >= steps.length - 1;
  const hasPhoto = Boolean(session.photoSource);

  const primaryTextTone = hasPhoto ? 'onPhoto' : 'onButter';
  const secondaryTextTone = hasPhoto ? 'onPhotoDim' : 'onButter';
  const foregroundColor = hasPhoto ? BRAND_COLORS.white : BRAND_COLORS.black;
  const subtleColor = hasPhoto ? BRAND_COLORS.dim : 'rgba(23, 22, 20, 0.72)';
  const trackColor = hasPhoto
    ? 'rgba(255, 255, 255, 0.28)'
    : 'rgba(23, 22, 20, 0.18)';
  const pillActiveBg = hasPhoto
    ? 'rgba(255, 255, 255, 0.24)'
    : 'rgba(23, 22, 20, 0.14)';
  const pillIdleBg = hasPhoto
    ? 'rgba(23, 22, 20, 0.34)'
    : 'rgba(23, 22, 20, 0.06)';

  const remainingSeconds = activeTimer?.liveRemainingSeconds ?? 0;
  const progress = activeTimer
    ? computeTimerProgress(activeTimer.durationSeconds, activeTimer.liveRemainingMs)
    : 0;
  const isRunning = activeTimer?.status === 'running';
  const isDone = activeTimer?.status === 'done';

  const handleOpenLook = () => {
    const query = new URLSearchParams();
    if (currentStep?.id) query.set('stepId', currentStep.id);
    if (activeTimer?.id) query.set('timerId', activeTimer.id);
    const qs = query.toString();
    router.push(`/look/${session.dish.id}${qs ? `?${qs}` : ''}` as never);
  };

  const handleNextOrDone = () => {
    if (isLastStep) {
      router.push(`/after-dinner/${session.cookId}` as never);
      return;
    }
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    setStepIndex((prev) => Math.min(steps.length - 1, prev + 1));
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

  return (
    <View style={styles.root}>
      {/* Full-bleed fully lit photo (no heavy blur or effects per BRAND.md v4.2) */}
      <TheStill
        variant="full"
        source={session.photoSource}
        dishName={session.dish.name}
        dominantHex={session.dominantHex}
        cleanupTone={false}
        topScrim
        bottomScrim
        minTextContrast={WCAG_AA_LARGE}
        accessibilityLabel={`${session.dish.name}, cooking step ${stepIndex + 1} of ${steps.length}`}
        style={StyleSheet.absoluteFill}
      />

      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        {/* Top guidance line readable at 2 metres + quiet close button */}
        <View style={styles.topSection}>
          <View style={styles.topRow}>
            <RNText
              allowFontScaling
              accessibilityRole="header"
              style={[
                styles.guidanceText,
                { color: foregroundColor },
              ]}
            >
              {currentStep?.text ?? session.dish.name}
            </RNText>

            <IconCircleButton
              size={SIZES.minTouchTarget}
              variant={hasPhoto ? 'glass' : 'solid'}
              onPress={handleClose}
              accessibilityLabel="Close cook mode"
              icon={
                <X
                  size={20}
                  color={hasPhoto ? BRAND_COLORS.white : BRAND_COLORS.white}
                  strokeWidth={2}
                />
              }
            />
          </View>

          {/* Compact switchable strip for multiple concurrent timers */}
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
                              ? BRAND_COLORS.butter
                              : timer.status === 'done'
                                ? foregroundColor
                                : 'transparent',
                          borderColor:
                            timer.status === 'running' || timer.status === 'done'
                              ? 'transparent'
                              : subtleColor,
                          borderWidth: timer.status === 'running' || timer.status === 'done' ? 0 : 1.5,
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
                  {
                    backgroundColor: pillIdleBg,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}
              >
                <Plus size={16} color={foregroundColor} strokeWidth={2} />
                <Caption tone={primaryTextTone}>5 min</Caption>
              </Pressable>
            </ScrollView>
          ) : null}
        </View>

        {/* Bottom zone: giant timer, thin progress line, controls, meanwhile line, action row */}
        <View style={styles.bottomSection}>
          <View style={styles.timerBlock}>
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
              style={styles.timerDigits}
            >
              {formatTimerDisplay(remainingSeconds)}
            </Timer>

            {/* Thin progress bar per BRAND.md */}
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
                    backgroundColor: isDone ? BRAND_COLORS.butter : foregroundColor,
                    width: `${Math.round(progress * 100)}%`,
                  },
                ]}
              />
            </View>

            {/* Meanwhile line + quiet inline timer controls */}
            <View style={styles.metaRow}>
              <Body tone={secondaryTextTone} style={styles.meanwhileText}>
                {isDone
                  ? 'Time is up. Give it a look.'
                  : (currentStep?.meanwhile ?? 'Keep an eye on the colour.')}
              </Body>

              <View style={styles.inlineControls}>
                <Pressable
                  onPress={handleTogglePause}
                  accessibilityRole="button"
                  accessibilityLabel={
                    isRunning ? 'Pause timer' : isDone ? 'Restart timer' : 'Resume timer'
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

          {/* Signature bottom row: 62pt glass camera button + 60pt white main button */}
          <View style={styles.actionRow}>
            <IconCircleButton
              size={SIZES.glassControl}
              variant={hasPhoto ? 'glass' : 'solid'}
              onPress={handleOpenLook}
              accessibilityLabel="Take a look with the camera"
              icon={
                <Camera
                  size={24}
                  color={BRAND_COLORS.white}
                  strokeWidth={1.85}
                />
              }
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
    justifyContent: 'space-between',
  },
  topSection: {
    paddingTop: SPACING.md,
    gap: SPACING.md,
  },
  topRow: {
    paddingHorizontal: SPACING.textMargin,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  guidanceText: {
    flex: 1,
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 32,
    lineHeight: 36,
    letterSpacing: -0.96,
    textAlign: 'left',
  },
  timerStrip: {
    paddingHorizontal: SPACING.controlMargin,
    gap: SPACING.sm,
    alignItems: 'center',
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
    paddingBottom: SPACING.lg,
    gap: SPACING.xl,
  },
  timerBlock: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.md,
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
    gap: SPACING.md,
  },
});
