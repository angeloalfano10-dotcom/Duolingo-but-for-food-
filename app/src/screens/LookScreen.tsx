import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, type Href } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Camera, RotateCcw, X } from 'lucide-react-native';
import { useButterthumb } from '@/core';
import {
  Body,
  BRAND_COLORS,
  Caption,
  DinnerBackdrop,
  Display,
  IconCircleButton,
  InsightNote,
  PrimaryButton,
  RADII,
  SIZES,
  SPACING,
  TheStill,
  Title,
  WCAG_AA_TEXT,
} from '@/ui';
import { LOOK_VERDICT_OPTIONS, resolveLookAnswer } from './cook-look/previewData';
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

const HIGH_RISK_SAFETY_REGEX =
  /\b(chicken|pork|beef|lamb|turkey|duck|fish|salmon|cod|prawn|shrimp|egg|leftover|reheat|rice|meat)\b/i;

export function LookScreen({
  dishId,
  stepId,
  timerId,
  initialStage = 'answer',
  initialVerdict = 'not_yet',
  state = 'ready',
}: LookScreenProps) {
  const router = useRouter();
  const { dishes, getDishById, getVersion } = useButterthumb();

  const dish = useMemo(() => {
    if (dishId) return getDishById(dishId);
    return dishes[0];
  }, [dishId, dishes, getDishById]);

  const version = useMemo(
    () => (dish ? getVersion(dish.currentVersionId) : undefined),
    [dish, getVersion]
  );

  const step = useMemo(() => {
    if (!version) return undefined;
    return version.steps.find((s) => s.id === stepId) ?? version.steps[0];
  }, [stepId, version]);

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

  const hasSafetyItem = useMemo(() => {
    if (!dish || !version) return false;
    const text = [
      dish.name,
      ...version.ingredients.map((i) => i.name),
      ...version.steps.map((s) => s.text),
    ].join(' ');
    return HIGH_RISK_SAFETY_REGEX.test(text);
  }, [dish, version]);

  const safetyGuidance = useMemo(() => {
    if (!dish) return "A photo can't tell you if food is safe to eat. Check the centre with a thermometer.";
    const lower = dish.name.toLowerCase();
    if (lower.includes('chicken') || lower.includes('poultry')) {
      return "Photos can't judge meat safety. Check the thickest part with a thermometer: 75°C (165°F) with clear juices.";
    }
    if (lower.includes('prawn') || lower.includes('salmon') || lower.includes('fish')) {
      return "Photos can't judge seafood safety. Fish flakes easily at 63°C (145°F); prawns turn opaque pink all the way through.";
    }
    return "Photos only check colour and texture — never meat, fish, eggs, or leftovers for safety. Use a thermometer when in doubt.";
  }, [dish]);

  const answer: LookAnswer = resolveLookAnswer(verdict);
  const hasPhoto = Boolean(dish?.photoUrl);

  const handleClose = useCallback(() => {
    if (waitingTimerRef.current) {
      clearTimeout(waitingTimerRef.current);
    }
    if (router.canGoBack()) {
      router.back();
    } else if (dish) {
      router.replace(`/cook/${dish.id}` as Href);
    } else {
      router.replace('/');
    }
  }, [dish, router]);

  if (localState !== 'ready' || !dish || !version) {
    return (
      <StatusView
        state={!dish || !version ? 'empty' : localState === 'ready' ? 'loading' : localState}
        dominantHex="#5E3A1E"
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
    }, 850);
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
      router.replace(`/cook/${dish.id}?${query.toString()}` as Href);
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
      <DinnerBackdrop noPhoto={!hasPhoto}>
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <View style={styles.topHeader}>
            <IconCircleButton
              size={SIZES.minTouchTarget}
              variant={hasPhoto ? 'glass' : 'solid'}
              onPress={handleClose}
              accessibilityLabel="Close camera"
              icon={<X size={20} color={BRAND_COLORS.white} strokeWidth={2} />}
            />
            <Caption
              tone={hasPhoto ? 'onPhotoDim' : 'onButter'}
              weight="semibold"
              style={styles.headerCaption}
            >
              {dish.name}
            </Caption>
          </View>

          <View style={styles.cameraFrame}>
            <View style={styles.viewfinderFallback}>
              <Camera size={36} color={BRAND_COLORS.dim} strokeWidth={1.6} />
              <Body tone="onPhoto" align="center" style={styles.cameraCopy}>
                Point at the pan in good light.
              </Body>
              <Caption tone="onPhotoDim" align="center" style={styles.cameraHint}>
                {step?.lookFor ?? 'Checking colour, browning, and sauce texture only.'}
              </Caption>
            </View>
          </View>

          <View style={styles.cameraFooter}>
            <Pressable
              onPress={() => handleCapture('not_yet')}
              accessibilityRole="button"
              accessibilityLabel="Check the pan"
              style={({ pressed }) => [
                styles.shutterOuter,
                {
                  borderColor: hasPhoto ? BRAND_COLORS.white : BRAND_COLORS.black,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <View
                style={[
                  styles.shutterInner,
                  { backgroundColor: hasPhoto ? BRAND_COLORS.white : BRAND_COLORS.black },
                ]}
              />
            </Pressable>

            <Pressable
              onPress={() => handleCapture('unclear')}
              accessibilityRole="button"
              accessibilityLabel="Preview blurry photo retry state"
              style={styles.secondaryLink}
            >
              <Caption tone={hasPhoto ? 'onPhotoDim' : 'onButter'}>
                Test blurry retry
              </Caption>
            </Pressable>
          </View>
        </SafeAreaView>
      </DinnerBackdrop>
    );
  }

  if (stage === 'waiting') {
    return (
      <DinnerBackdrop photoSource={dish.photoUrl} noPhoto={!hasPhoto}>
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <View style={styles.topHeader}>
            <IconCircleButton
              size={SIZES.minTouchTarget}
              variant={hasPhoto ? 'glass' : 'solid'}
              onPress={handleClose}
              accessibilityLabel="Cancel look"
              icon={<X size={20} color={BRAND_COLORS.white} strokeWidth={2} />}
            />
          </View>

          <View style={styles.waitingCenter}>
            <ActivityIndicator
              size="large"
              color={hasPhoto ? BRAND_COLORS.white : BRAND_COLORS.black}
            />
            <Title
              tone={hasPhoto ? 'onPhoto' : 'onButter'}
              align="center"
              accessibilityRole="header"
            >
              Taking a quick look
            </Title>
            <Body
              tone={hasPhoto ? 'onPhotoDim' : 'onButter'}
              align="center"
              style={styles.waitingBody}
            >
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
              <Body tone={hasPhoto ? 'onPhotoDim' : 'onButter'}>Cancel</Body>
            </Pressable>
          </View>
        </SafeAreaView>
      </DinnerBackdrop>
    );
  }

  const textTone = hasPhoto ? 'onPhoto' : 'onButter';
  const dimTone = hasPhoto ? 'onPhotoDim' : 'onButter';
  const subtleColor = hasPhoto ? BRAND_COLORS.dim : 'rgba(23, 22, 20, 0.72)';

  return (
    <View style={styles.root}>
      <TheStill
        variant="full"
        source={dish.photoUrl}
        dishName={dish.name}
        cleanupTone
        topScrim
        bottomScrim
        minTextContrast={WCAG_AA_TEXT}
        accessibilityLabel={`${dish.name} photo check`}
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

            {/* Hard food safety rule — always prominent */}
            <InsightNote
              label={hasSafetyItem ? 'Food safety rule' : 'Honest check'}
              text={safetyGuidance}
              tone={hasPhoto ? 'butter' : 'subtle'}
            />

            {/* Switcher to inspect all 4 LookAnswer verdicts */}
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
    maxHeight: 420,
    borderRadius: RADII.photoLarge,
    backgroundColor: 'rgba(23, 22, 20, 0.86)',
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
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: {
    width: 60,
    height: 60,
    borderRadius: 30,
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
    gap: SPACING.lg,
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
