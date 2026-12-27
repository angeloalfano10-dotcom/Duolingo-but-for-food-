import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { Camera, RotateCcw, X } from 'lucide-react-native';
import { useButterthumb, useDishDetails } from '@/core';
import { useSession } from '@/core/session';
import {
  Body,
  BRAND_COLORS,
  Caption,
  DinnerBackdrop,
  Display,
  IconCircleButton,
  InsightNote,
  Plate,
  PrimaryButton,
  RADII,
  SIZES,
  SPACING,
  ThemeProvider,
  TheStill,
  Title,
  WCAG_AA_TEXT,
} from '@/ui';
import { StatusView } from './cook-look/StatusView';
import type {
  LookAnswer,
  LookFlowStage,
  LookVerdict,
  ScreenDataState,
} from './cook-look/types';

export interface LookScreenProps {
  dishId?: string;
  versionId?: string;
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
  dishId, versionId,
  stepId,
  timerId,
  initialStage = 'camera',
  initialVerdict = 'not_yet',
  state = 'ready',
}: LookScreenProps) {
  const router = useRouter();
  const { dishes, getDishById, getVersion, requestLook, connected } = useButterthumb();
  const { permitLook } = useSession();
  const detailStatus = useDishDetails(dishId ?? dishes[0]?.id);

  const dish = useMemo(() => {
    if (dishId) return getDishById(dishId);
    return dishes[0];
  }, [dishId, dishes, getDishById]);

  const version = useMemo(
    () => (dish ? getVersion(versionId ?? dish.currentVersionId) : undefined),
    [dish, getVersion, versionId]
  );

  const step = useMemo(() => {
    if (!version) return undefined;
    return version.steps.find((s) => s.id === stepId) ?? version.steps[0];
  }, [stepId, version]);

  const [localState, setLocalState] = useState<ScreenDataState>(state);
  const [stage, setStage] = useState<LookFlowStage>('camera');
  const [answer, setAnswer] = useState<LookAnswer | null>(null);
  const requestEpoch = useRef(0);
  const busy = useRef(false);
  useEffect(() => { setLocalState(state); }, [state]);
  useEffect(() => () => { requestEpoch.current++; }, []);

  const hasSafetyItem = useMemo(() => {
    if (!dish || !version) return false;
    const text = [
      dish.name,
      ...version.ingredients.map((i) => i.name),
      ...version.steps.map((s) => s.text),
    ].join(' ');
    return HIGH_RISK_SAFETY_REGEX.test(text);
  }, [dish, version]);

  const safetyGuidance = "A photo cannot determine whether food is safe to eat. Follow the recipe's safety notes and check the centre with a food thermometer.";
  const hasPhoto = Boolean(dish?.photoUrl);

  const handleClose = useCallback(() => {
    requestEpoch.current++;
    if (router.canGoBack()) {
      router.back();
    } else if (dish) {
      router.replace(`/cook/${dish.id}` as Href);
    } else {
      router.replace('/');
    }
  }, [dish, router]);

  if (detailStatus !== 'ready' || localState !== 'ready' || !dish || !version) {
    return (
      <StatusView
        state={detailStatus === 'loading' ? 'loading' : detailStatus === 'error' ? 'error' : !dish || !version ? 'empty' : localState === 'ready' ? 'loading' : localState}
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

  const handleCapture = async (camera: boolean) => {
    if (!connected || !step || busy.current) {
      if (!connected) Alert.alert('Look requires internet', 'Use your recipe and a food thermometer offline.');
      return;
    }
    busy.current = true;
    const epoch = ++requestEpoch.current;
    try {
      const accepted = await new Promise<boolean>(resolve => Alert.alert('Send a photo for a Look check?', 'Your photo will be sent to the recipe analysis service. This only checks appearance, never food safety.', [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Continue', onPress: () => resolve(true) },
      ], { cancelable: false }));
      if (!accepted || epoch !== requestEpoch.current) return;
      if (camera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) { Alert.alert('Camera access needed', 'Choose an existing photo instead.'); return; }
      }
      const result = camera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'] })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] });
      if (result.canceled || epoch !== requestEpoch.current) return;
      const photoUri = result.assets[0]?.uri;
      if (!photoUri) return;
      permitLook();
      setAnswer(null);
      setStage('waiting');
      const resultAnswer = await requestLook({ photoUri, stepId: step.id, versionId: version.id, mutationId: Crypto.randomUUID() });
      if (epoch === requestEpoch.current) { setAnswer(resultAnswer); setStage('answer'); }
    } catch {
      if (epoch === requestEpoch.current) {
        setStage('camera');
        Alert.alert('Could not check the photo', 'Try again when connected. Never rely on a photo for food safety.');
      }
    } finally { busy.current = false; }
  };

  const handlePrimaryAction = () => {
    if (!answer || answer.verdict === 'unclear') {
      if (Platform.OS !== 'web') {
        void Haptics.selectionAsync();
      }
      setStage('camera');
      return;
    }

    if (answer.addSeconds && answer.addSeconds > 0) {
      const query = new URLSearchParams();
      query.set('addSeconds', String(answer.addSeconds));
      query.set('versionId', version.id);
      if (timerId) query.set('timerId', timerId);
      router.replace(`/cook/${dish.id}?${query.toString()}` as Href);
      return;
    }

    handleClose();
  };

  const primaryButtonLabel = (() => {
    if (!answer || answer.verdict === 'unclear') return 'Try another photo';
    if (answer.addSeconds === 120) return 'Add 2 minutes';
    if (answer.addSeconds === 60) return 'Add 1 minute';
    if (answer.addSeconds && answer.addSeconds > 0) {
      return `Add ${Math.round(answer.addSeconds / 60)} min`;
    }
    return 'Back to timer';
  })();

  if (stage === 'camera' || (stage === 'answer' && !answer)) {
    return (
      <DinnerBackdrop>
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <View style={styles.topHeader}>
            <IconCircleButton
              size={SIZES.minTouchTarget}
              variant="glass"
              onPress={handleClose}
              accessibilityLabel="Close camera"
              icon={<X size={20} color={BRAND_COLORS.ink} strokeWidth={2} />}
            />
            <Caption
              tone="secondary"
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
              onPress={() => handleCapture(true)}
              accessibilityRole="button"
              accessibilityLabel="Check the pan"
              style={({ pressed }) => [
                styles.shutterOuter,
                {
                  borderColor: BRAND_COLORS.ink,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <View
                style={[
                  styles.shutterInner,
                  { backgroundColor: BRAND_COLORS.ink },
                ]}
              />
            </Pressable>

            <Pressable
              onPress={() => handleCapture(false)}
              accessibilityRole="button"
              accessibilityLabel="Choose an existing photo"
              style={styles.secondaryLink}
            >
              <Caption tone="secondary">
                Choose a photo
              </Caption>
            </Pressable>
          </View>
        </SafeAreaView>
      </DinnerBackdrop>
    );
  }

  if (stage === 'waiting') {
    return (
      <DinnerBackdrop>
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <View style={styles.topHeader}>
            <IconCircleButton
              size={SIZES.minTouchTarget}
              variant="glass"
              onPress={handleClose}
              accessibilityLabel="Cancel look"
              icon={<X size={20} color={BRAND_COLORS.ink} strokeWidth={2} />}
            />
          </View>

          <View style={styles.waitingCenter}>
            <ActivityIndicator
              size="large"
              color={BRAND_COLORS.ink}
            />
            <Title
              tone="primary"
              align="center"
              accessibilityRole="header"
            >
              Taking a quick look
            </Title>
            <Body
              tone="secondary"
              align="center"
              style={styles.waitingBody}
            >
              Checking colour and texture only. You're the call on when it's ready to eat.
            </Body>
          </View>

          <View style={styles.footer}>
            <Pressable
              onPress={() => { requestEpoch.current++; setStage('camera'); }}
              accessibilityRole="button"
              accessibilityLabel="Cancel and return to camera"
              style={styles.secondaryLink}
            >
              <Body tone="secondary">Cancel</Body>
            </Pressable>
          </View>
        </SafeAreaView>
      </DinnerBackdrop>
    );
  }

  if (!answer) return null;
  const textTone = 'onPhoto';
  const dimTone = 'onPhotoDim';
  const subtleColor = BRAND_COLORS.dim;

  return (
    <ThemeProvider initialMode="dark">
    <StatusBar style="light" />
    <View style={styles.root}>
      {hasPhoto ? (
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
      ) : (
        <View style={styles.answerPlateBackdrop}>
          <Plate
            dishName={dish.name}
            ingredients={version.ingredients.map((item) => item.name)}
            size={260}
          />
        </View>
      )}

      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.topHeader}>
          <IconCircleButton
            size={SIZES.minTouchTarget}
            variant="glass"
            onPress={handleClose}
            accessibilityLabel="Close look answer"
            icon={<X size={20} color={BRAND_COLORS.white} strokeWidth={2} />}
          />

          <IconCircleButton
            size={SIZES.minTouchTarget}
            variant="glass"
            onPress={() => { requestEpoch.current++; setStage('camera'); }}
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
              tone="butter"
            />

          </View>

          <View style={styles.primaryActionWrap}>
            <PrimaryButton
              label={primaryButtonLabel}
              variant="photo"
              onPress={handlePrimaryAction}
              accessibilityLabel={primaryButtonLabel}
            />
          </View>
        </View>
      </SafeAreaView>
    </View>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: BRAND_COLORS.dusk,
  },
  answerPlateBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 160,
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
    backgroundColor: 'rgba(26, 27, 30, 0.86)',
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
