import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Camera, RotateCcw, X } from 'lucide-react-native';
import {
  Body,
  BRAND_COLORS,
  Caption,
  DinnerBackdrop,
  Display,
  IconCircleButton,
  PrimaryButton,
  RADII,
  SIZES,
  SPACING,
  TheStill,
  Title,
  WCAG_AA_TEXT,
} from '@/ui';
import {
  LOOK_VERDICT_OPTIONS,
  resolveCookSession,
  resolveLookAnswer,
} from './cook-look/previewData';
import { StatusView } from './cook-look/StatusView';
import type {
  LookAnswer,
  LookFlowStage,
  LookVerdict,
  ScreenDataState,
} from './cook-look/types';

export interface LookScreenProps {
  dishId?: string;
  stepId?: string;
  timerId?: string;
  /** Optional starting stage for preview/deep-link */
  initialStage?: LookFlowStage;
  /** Optional starting verdict for preview/deep-link */
  initialVerdict?: LookVerdict;
  /** Optional forced data state for loading / empty / error / offline */
  state?: ScreenDataState;
}

export function LookScreen({
  dishId,
  stepId,
  timerId,
  initialStage = 'answer',
  initialVerdict = 'not_yet',
  state = 'ready',
}: LookScreenProps) {
  const router = useRouter();
  const session = resolveCookSession(dishId);
  const step =
    session.version.steps.find((s) => s.id === stepId) ?? session.version.steps[0];

  const [localState, setLocalState] = useState<ScreenDataState>(state);
  const [stage, setStage] = useState<LookFlowStage>(initialStage);
  const [verdict, setVerdict] = useState<LookVerdict>(initialVerdict);
  const waitingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setLocalState(state);
  }, [state]);

  useEffect(() => {
    return () => {
      if (waitingTimerRef.current) {
        clearTimeout(waitingTimerRef.current);
      }
    };
  }, []);

  const answer: LookAnswer = resolveLookAnswer(verdict);
  const hasPhoto = Boolean(session.photoSource);

  const handleClose = useCallback(() => {
    if (waitingTimerRef.current) {
      clearTimeout(waitingTimerRef.current);
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace(`/cook/${session.dish.id}` as never);
    }
  }, [router, session.dish.id]);

  if (localState !== 'ready') {
    return (
      <StatusView
        state={localState}
        dominantHex={session.dominantHex}
        context="look"
        onBack={handleClose}
        onRetry={() => {
          setLocalState('ready');
          setStage('camera');
        }}
      />
    );
  }

  const handleCapture = (previewVerdict: LookVerdict = verdict) => {
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }
    setVerdict(previewVerdict);
    setStage('waiting');

    if (waitingTimerRef.current) {
      clearTimeout(waitingTimerRef.current);
    }
    waitingTimerRef.current = setTimeout(() => {
      setStage('answer');
    }, 900);
  };

  const handlePrimaryAction = () => {
    if (answer.verdict === 'unclear') {
      if (Platform.OS !== 'web') {
        void Haptics.selectionAsync();
      }
      setStage('camera');
      return;
    }

    if (answer.addSeconds && answer.addSeconds > 0) {
      const query = new URLSearchParams();
      query.set('addSeconds', String(answer.addSeconds));
      if (timerId) query.set('timerId', timerId);
      router.replace(`/cook/${session.dish.id}?${query.toString()}` as never);
      return;
    }

    handleClose();
  };

  const primaryButtonLabel = (() => {
    if (answer.verdict === 'unclear') return 'Try another photo';
    if (answer.addSeconds === 120) return 'Add 2 minutes';
    if (answer.addSeconds === 60) return 'Add 1 minute';
    if (answer.addSeconds && answer.addSeconds > 0) {
      return `Add ${Math.round(answer.addSeconds / 60)} min`;
    }
    return 'Back to timer';
  })();

  if (stage === 'camera') {
    return (
      <DinnerBackdrop tintHex={session.dominantHex}>
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <View style={styles.topHeader}>
            <IconCircleButton
              size={SIZES.minTouchTarget}
              variant="glass"
              onPress={handleClose}
              accessibilityLabel="Close camera"
              icon={<X size={20} color={BRAND_COLORS.white} strokeWidth={2} />}
            />
            <Caption tone="onPhotoDim" style={styles.headerCaption}>
              {session.dish.name}
            </Caption>
          </View>

          <View style={styles.cameraFrame}>
            <View style={styles.viewfinderFallback}>
              <Camera size={36} color={BRAND_COLORS.dim} strokeWidth={1.6} />
              <Body tone="onPhoto" align="center" style={styles.cameraCopy}>
                Point at the pan in good light.
              </Body>
              <Caption tone="onPhotoDim" align="center" style={styles.cameraHint}>
                {step?.lookFor ?? session.lookCheckPrompt}
              </Caption>
            </View>
          </View>

          <View style={styles.cameraFooter}>
            <Pressable
              onPress={() => handleCapture('not_yet')}
              accessibilityRole="button"
              accessibilityLabel="Take a photo of your food"
              style={({ pressed }) => [
                styles.shutterOuter,
                { opacity: pressed ? 0.8 : 1 },
              ]}
            >
              <View style={styles.shutterInner} />
            </Pressable>

            <Pressable
              onPress={() => handleCapture('unclear')}
              accessibilityRole="button"
              accessibilityLabel="Preview blurry photo retry state"
              style={styles.secondaryLink}
            >
              <Caption tone="onPhotoDim">Test blurry retry</Caption>
            </Pressable>
          </View>
        </SafeAreaView>
      </DinnerBackdrop>
    );
  }

  if (stage === 'waiting') {
    return (
      <DinnerBackdrop tintHex={session.dominantHex} photoSource={session.photoSource}>
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <View style={styles.topHeader}>
            <IconCircleButton
              size={SIZES.minTouchTarget}
              variant="glass"
              onPress={handleClose}
              accessibilityLabel="Cancel look"
              icon={<X size={20} color={BRAND_COLORS.white} strokeWidth={2} />}
            />
          </View>

          <View style={styles.waitingCenter}>
            <ActivityIndicator size="large" color={BRAND_COLORS.white} />
            <Title tone="onPhoto" align="center" accessibilityRole="header">
              Taking a quick look
            </Title>
            <Body tone="onPhotoDim" align="center" style={styles.waitingBody}>
              Checking colour and texture only. You're the call on when it's ready to eat.
            </Body>
          </View>

          <View style={styles.footer}>
            <Pressable
              onPress={() => setStage('camera')}
              accessibilityRole="button"
              accessibilityLabel="Cancel and return to camera"
              style={styles.secondaryLink}
            >
              <Body tone="onPhotoDim">Cancel</Body>
            </Pressable>
          </View>
        </SafeAreaView>
      </DinnerBackdrop>
    );
  }

  // Answer stage — matches design/screens/look.png
  const textTone = hasPhoto ? 'onPhoto' : 'onButter';
  const dimTone = hasPhoto ? 'onPhotoDim' : 'onButter';
  const subtleColor = hasPhoto ? BRAND_COLORS.dim : 'rgba(23, 22, 20, 0.72)';

  return (
    <View style={styles.root}>
      <TheStill
        variant="full"
        source={session.photoSource}
        dishName={session.dish.name}
        dominantHex={session.dominantHex}
        cleanupTone
        topScrim
        bottomScrim
        minTextContrast={WCAG_AA_TEXT}
        accessibilityLabel={`${session.dish.name} photo check`}
        style={StyleSheet.absoluteFill}
      />

      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.topHeader}>
          <IconCircleButton
            size={SIZES.minTouchTarget}
            variant={hasPhoto ? 'glass' : 'solid'}
            onPress={handleClose}
            accessibilityLabel="Close look answer"
            icon={<X size={20} color={BRAND_COLORS.white} strokeWidth={2} />}
          />

          <IconCircleButton
            size={SIZES.minTouchTarget}
            variant={hasPhoto ? 'glass' : 'solid'}
            onPress={() => setStage('camera')}
            accessibilityLabel="Take another photo"
            icon={<RotateCcw size={18} color={BRAND_COLORS.white} strokeWidth={2} />}
          />
        </View>

        <View style={styles.answerBottom}>
          <View style={styles.answerTextBlock}>
            <Display tone={textTone} accessibilityRole="header">
              {answer.headline}
            </Display>
            <Body tone={dimTone} style={styles.detailText}>
              {answer.detail}
            </Body>

            {/* Quick preview switcher for QA verification of all 4 LookAnswer verdicts */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.verdictStrip}
              accessibilityLabel="Look verdict states"
            >
              {LOOK_VERDICT_OPTIONS.map((option) => {
                const selected = option.value === verdict;
                return (
                  <Pressable
                    key={option.value}
                    onPress={() => setVerdict(option.value)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`Show ${option.label} state`}
                    style={[
                      styles.verdictPill,
                      {
                        backgroundColor: selected
                          ? hasPhoto
                            ? 'rgba(255, 255, 255, 0.24)'
                            : 'rgba(23, 22, 20, 0.14)'
                          : 'transparent',
                        borderColor: selected ? 'transparent' : subtleColor,
                        borderWidth: selected ? 0 : StyleSheet.hairlineWidth,
                      },
                    ]}
                  >
                    <Caption
                      tone={textTone}
                      weight={selected ? 'semibold' : 'regular'}
                    >
                      {option.label}
                    </Caption>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.primaryActionWrap}>
            <PrimaryButton
              label={primaryButtonLabel}
              variant={hasPhoto ? 'photo' : 'main'}
              onPress={handlePrimaryAction}
              accessibilityLabel={primaryButtonLabel}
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
  topHeader: {
    paddingHorizontal: SPACING.controlMargin,
    paddingTop: SPACING.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerCaption: {
    flex: 1,
    textAlign: 'right',
    paddingLeft: SPACING.md,
  },
  cameraFrame: {
    flex: 1,
    paddingHorizontal: SPACING.controlMargin,
    justifyContent: 'center',
    alignItems: 'center',
  },
  viewfinderFallback: {
    width: '100%',
    aspectRatio: 3 / 4,
    maxHeight: 460,
    borderRadius: RADII.photoLarge,
    backgroundColor: 'rgba(23, 22, 20, 0.42)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.xxl,
    gap: SPACING.md,
  },
  cameraCopy: {
    maxWidth: 260,
  },
  cameraHint: {
    maxWidth: 260,
  },
  cameraFooter: {
    paddingHorizontal: SPACING.controlMargin,
    paddingBottom: SPACING.xl,
    alignItems: 'center',
    gap: SPACING.md,
  },
  shutterOuter: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 3,
    borderColor: BRAND_COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: BRAND_COLORS.white,
  },
  waitingCenter: {
    paddingHorizontal: SPACING.textMargin,
    alignItems: 'center',
    gap: SPACING.md,
  },
  waitingBody: {
    maxWidth: 300,
  },
  footer: {
    paddingHorizontal: SPACING.controlMargin,
    paddingBottom: SPACING.lg,
    alignItems: 'center',
  },
  secondaryLink: {
    minHeight: SIZES.minTouchTarget,
    minWidth: SIZES.minTouchTarget,
    paddingHorizontal: SPACING.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  answerBottom: {
    paddingBottom: SPACING.lg,
    gap: SPACING.xl,
  },
  answerTextBlock: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.md,
  },
  detailText: {
    maxWidth: 320,
  },
  verdictStrip: {
    gap: SPACING.sm,
    paddingTop: SPACING.xs,
  },
  verdictPill: {
    minHeight: SIZES.minTouchTarget,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryActionWrap: {
    paddingHorizontal: SPACING.controlMargin,
    flexDirection: 'row',
    alignItems: 'center',
  },
});
