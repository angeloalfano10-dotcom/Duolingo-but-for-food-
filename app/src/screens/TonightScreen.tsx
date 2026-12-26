import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { Moon, RefreshCw, Sun, Users } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
  useDinnerTheme,
} from '@/ui';
import {
  getDishBundle,
  PREVIEW_PEOPLE,
  TONIGHT_PICKS,
} from './tonight-dish/sampleData';
import { StateView } from './tonight-dish/StateView';
import type { ScreenViewState, TonightMode } from './tonight-dish/types';

export interface TonightScreenProps {
  /** Optional override for QA/previewing loading, empty, error, or offline states */
  initialViewState?: ScreenViewState;
  /** Optional override for testing the easier mode directly */
  initialMode?: TonightMode;
}

const SWIPE_THRESHOLD = 64;
const EASIER_OFFER_AFTER_SWIPES = 3;

function triggerLightHaptic() {
  if (Platform.OS !== 'web') {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }
}

export function TonightScreen({
  initialViewState = 'ready',
  initialMode = 'normal',
}: TonightScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, isDark, reduceMotion, reduceTransparency, toggleMode, setFoodPreset } =
    useDinnerTheme();

  const [viewState, setViewState] = useState<ScreenViewState>(initialViewState);
  const [mode, setMode] = useState<TonightMode>(initialMode);
  const [pickIndex, setPickIndex] = useState(0);
  const [swipeCount, setSwipeCount] = useState(0);
  const [offerEasier, setOfferEasier] = useState(false);

  const translateX = useRef(new Animated.Value(0)).current;
  const contentOpacity = useRef(new Animated.Value(1)).current;

  const picks = TONIGHT_PICKS[mode];
  const activePick = picks[pickIndex % Math.max(picks.length, 1)];
  const activeBundle = useMemo(
    () => (activePick ? getDishBundle(activePick.dishId) : undefined),
    [activePick]
  );

  const advanceToNextDish = useCallback(
    (direction: -1 | 1 = -1) => {
      triggerLightHaptic();

      const nextCount = swipeCount + 1;
      setSwipeCount(nextCount);

      if (mode !== 'cant_be_bothered' && nextCount >= EASIER_OFFER_AFTER_SWIPES) {
        setOfferEasier(true);
      }

      const swapPick = () => {
        const nextIndex = (pickIndex + 1) % Math.max(picks.length, 1);
        setPickIndex(nextIndex);
        const upcoming = picks[nextIndex];
        const nextBundle = upcoming ? getDishBundle(upcoming.dishId) : undefined;
        if (nextBundle) {
          setFoodPreset(nextBundle.visual.presetId);
        }
      };

      if (reduceMotion) {
        Animated.sequence([
          Animated.timing(contentOpacity, {
            toValue: 0.25,
            duration: 90,
            useNativeDriver: true,
          }),
          Animated.timing(contentOpacity, {
            toValue: 1,
            duration: 140,
            useNativeDriver: true,
          }),
        ]).start();
        swapPick();
        return;
      }

      Animated.timing(translateX, {
        toValue: direction * 80,
        duration: 120,
        useNativeDriver: true,
      }).start(() => {
        swapPick();
        translateX.setValue(direction * -56);
        Animated.spring(translateX, {
          toValue: 0,
          speed: 22,
          bounciness: 5,
          useNativeDriver: true,
        }).start();
      });
    },
    [contentOpacity, mode, pickIndex, picks, reduceMotion, setFoodPreset, swipeCount, translateX]
  );

  const handleTryEasier = useCallback(() => {
    triggerLightHaptic();
    setMode('cant_be_bothered');
    setPickIndex(0);
    setOfferEasier(false);
    const easierPick = TONIGHT_PICKS.cant_be_bothered[0];
    const easierBundle = easierPick ? getDishBundle(easierPick.dishId) : undefined;
    if (easierBundle) {
      setFoodPreset(easierBundle.visual.presetId);
    }
  }, [setFoodPreset]);

  const handleBackToNormal = useCallback(() => {
    triggerLightHaptic();
    setMode('normal');
    setPickIndex(0);
    setSwipeCount(0);
    setOfferEasier(false);
    const firstPick = TONIGHT_PICKS.normal[0];
    const firstBundle = firstPick ? getDishBundle(firstPick.dishId) : undefined;
    if (firstBundle) {
      setFoodPreset(firstBundle.visual.presetId);
    }
  }, [setFoodPreset]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, gesture) =>
          Math.abs(gesture.dx) > 16 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4,
        onPanResponderMove: (_evt, gesture) => {
          if (!reduceMotion) {
            translateX.setValue(gesture.dx * 0.45);
          }
        },
        onPanResponderRelease: (_evt, gesture) => {
          if (Math.abs(gesture.dx) >= SWIPE_THRESHOLD) {
            advanceToNextDish(gesture.dx < 0 ? -1 : 1);
          } else if (!reduceMotion) {
            Animated.spring(translateX, {
              toValue: 0,
              speed: 24,
              bounciness: 4,
              useNativeDriver: true,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          if (!reduceMotion) {
            Animated.spring(translateX, {
              toValue: 0,
              speed: 24,
              bounciness: 4,
              useNativeDriver: true,
            }).start();
          }
        },
      }),
    [advanceToNextDish, reduceMotion, translateX]
  );

  if (viewState === 'loading') {
    return <StateView state="loading" title="Picking tonight’s dinner…" />;
  }

  if (viewState === 'empty' || !activePick || !activeBundle) {
    return (
      <StateView
        state="empty"
        title="Nothing in your cookbook yet"
        message="Add a dish you like and we’ll suggest it for tonight."
        actionLabel="Add a dish"
        onAction={() => router.push('/add-dish')}
        secondaryLabel="Show sample tonight"
        onSecondaryAction={() => setViewState('ready')}
      />
    );
  }

  if (viewState === 'error') {
    return (
      <StateView
        state="error"
        title="Couldn’t pick dinner"
        message="Something went wrong loading tonight. Give it another go."
        actionLabel="Try again"
        onAction={() => setViewState('ready')}
      />
    );
  }

  const hasPhoto = Boolean(activeBundle.dish.photoUrl);
  const isOffline = viewState === 'offline';
  const peopleCount = PREVIEW_PEOPLE.length;

  const titleTone = hasPhoto ? 'onPhoto' : 'onButter';
  const bodyTone = hasPhoto ? 'onPhotoDim' : 'onButter';
  const linkTone = hasPhoto ? 'onPhotoDim' : 'onButter';
  const topControlIconColor = hasPhoto ? BRAND_COLORS.white : BRAND_COLORS.black;

  const openDishPage = () => {
    router.push({ pathname: '/dish/[id]', params: { id: activeBundle.dish.id } } as Href);
  };

  const openCookMode = () => {
    router.push({ pathname: '/cook/[id]', params: { id: activeBundle.dish.id } } as Href);
  };

  const openTable = () => {
    router.push('/table' as Href);
  };

  const topTableControl = (
    <Pressable
      onPress={openTable}
      accessibilityRole="button"
      accessibilityLabel={`Who's in tonight, ${peopleCount} people`}
      style={({ pressed }) => [
        styles.tablePillOuter,
        {
          borderColor: hasPhoto ? 'rgba(255,255,255,0.22)' : 'rgba(23,22,20,0.16)',
          opacity: pressed ? 0.76 : 1,
        },
      ]}
    >
      {hasPhoto && !reduceTransparency ? (
        <BlurView
          intensity={38}
          tint="dark"
          style={[styles.tablePillInner, { backgroundColor: 'rgba(23,22,20,0.36)' }]}
        >
          <Users size={16} strokeWidth={1.9} color={topControlIconColor} />
          <Caption tone="onPhoto" weight="semibold" allowFontScaling={false}>
            {`${peopleCount} in`}
          </Caption>
        </BlurView>
      ) : (
        <View
          style={[
            styles.tablePillInner,
            {
              backgroundColor: hasPhoto ? colors.glassFallback : 'rgba(23,22,20,0.08)',
            },
          ]}
        >
          <Users size={16} strokeWidth={1.9} color={topControlIconColor} />
          <Caption
            tone={hasPhoto ? 'onPhoto' : 'onButter'}
            weight="semibold"
            allowFontScaling={false}
          >
            {`${peopleCount} in`}
          </Caption>
        </View>
      )}
    </Pressable>
  );

  const screenContent = (
    <Animated.View
      style={[
        styles.overlayRoot,
        {
          opacity: contentOpacity,
          transform: [{ translateX }],
        },
      ]}
      {...panResponder.panHandlers}
    >
      {/* Floating minimal controls at top edge */}
      <View style={[styles.topBar, { paddingTop: insets.top + SPACING.sm }]}>
        {topTableControl}

        <View style={styles.topRightActions}>
          <IconCircleButton
            size={44}
            variant="glass"
            accessibilityLabel="Show another dish"
            onPress={() => advanceToNextDish(-1)}
            icon={<RefreshCw size={18} strokeWidth={1.9} color={topControlIconColor} />}
            style={
              !hasPhoto
                ? {
                    backgroundColor: 'rgba(23,22,20,0.08)',
                    borderColor: 'rgba(23,22,20,0.16)',
                  }
                : undefined
            }
          />
          <IconCircleButton
            size={44}
            variant="glass"
            accessibilityLabel={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            onPress={toggleMode}
            icon={
              isDark ? (
                <Sun size={18} strokeWidth={1.9} color={topControlIconColor} />
              ) : (
                <Moon size={18} strokeWidth={1.9} color={topControlIconColor} />
              )
            }
            style={
              !hasPhoto
                ? {
                    backgroundColor: 'rgba(23,22,20,0.08)',
                    borderColor: 'rgba(23,22,20,0.16)',
                  }
                : undefined
            }
          />
        </View>
      </View>

      {/* Words sit low, near the thumb, above the floating glass tab bar */}
      <View
        style={[
          styles.bottomBlock,
          { paddingBottom: Math.max(insets.bottom, 12) + SIZES.glassControl + SPACING.xl },
        ]}
      >
        {isOffline ? (
          <Caption tone={bodyTone} style={styles.statusLine}>
            You&apos;re offline. Showing your saved dishes.
          </Caption>
        ) : null}

        {mode === 'cant_be_bothered' ? (
          <Caption tone={bodyTone} weight="semibold" style={styles.modeNote}>
            Something easier
          </Caption>
        ) : null}

        <Pressable
          onPress={openDishPage}
          accessibilityRole="button"
          accessibilityLabel={`Open ${activeBundle.dish.name} recipe`}
          style={({ pressed }) => ({ opacity: pressed ? 0.82 : 1 })}
        >
          <Display
            tone={titleTone}
            style={styles.displayTitle}
            accessibilityRole="header"
          >
            {activeBundle.dish.name}
          </Display>
        </Pressable>

        <Body tone={bodyTone} style={styles.reasonLine}>
          {activePick.reason}
        </Body>

        {offerEasier ? (
          <Pressable
            onPress={handleTryEasier}
            accessibilityRole="button"
            accessibilityLabel="Try something easier tonight"
            style={({ pressed }) => [styles.easierPrompt, { opacity: pressed ? 0.72 : 1 }]}
          >
            <Body
              tone={hasPhoto ? 'butter' : 'onButter'}
              weight="semibold"
              style={styles.easierText}
            >
              Not feeling these? Want something easier?
            </Body>
          </Pressable>
        ) : null}

        {/* Single 60pt main button per screen */}
        <View style={styles.ctaRow}>
          <PrimaryButton
            label="Let's cook"
            variant={hasPhoto ? 'photo' : 'main'}
            onPress={openCookMode}
          />
        </View>

        {/* Quiet tap alternatives below the button (no boxes, no dividers) */}
        <View style={styles.quietLinks}>
          <Pressable
            onPress={openDishPage}
            accessibilityRole="button"
            accessibilityLabel={`See ${activeBundle.dish.name} recipe`}
            style={({ pressed }) => [styles.quietLink, { opacity: pressed ? 0.65 : 1 }]}
          >
            <Caption tone={linkTone} weight="semibold">
              See the recipe
            </Caption>
          </Pressable>

          <Pressable
            onPress={mode === 'cant_be_bothered' ? handleBackToNormal : () => advanceToNextDish(-1)}
            accessibilityRole="button"
            accessibilityLabel={
              mode === 'cant_be_bothered'
                ? 'Back to usual dinner ideas'
                : 'Swipe alternative: show another dish'
            }
            style={({ pressed }) => [styles.quietLink, { opacity: pressed ? 0.65 : 1 }]}
          >
            <Caption tone={linkTone} weight="semibold">
              {mode === 'cant_be_bothered' ? 'Usual ideas' : 'Something else'}
            </Caption>
          </Pressable>
        </View>
      </View>
    </Animated.View>
  );

  if (!hasPhoto) {
    return (
      <DinnerBackdrop noPhoto>
        {screenContent}
      </DinnerBackdrop>
    );
  }

  return (
    <View style={styles.fullRoot}>
      <TheStill
        variant="full"
        source={activeBundle.dish.photoUrl}
        dishName={activeBundle.dish.name}
        dominantHex={activeBundle.visual.dominantHex}
        focalPoint={activeBundle.visual.photoFocalPoint}
        topScrim
        bottomScrim
        style={styles.fullStill}
      >
        {screenContent}
      </TheStill>
    </View>
  );
}

const styles = StyleSheet.create({
  fullRoot: {
    flex: 1,
    backgroundColor: BRAND_COLORS.black,
  },
  fullStill: {
    flex: 1,
    height: '100%',
    borderRadius: 0,
  },
  overlayRoot: {
    flex: 1,
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.controlMargin,
  },
  topRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  tablePillOuter: {
    minHeight: SIZES.minTouchTarget,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  tablePillInner: {
    minHeight: SIZES.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs + 2,
    paddingHorizontal: SPACING.lg,
  },
  bottomBlock: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.sm + 2,
  },
  statusLine: {
    marginBottom: SPACING.xs,
  },
  modeNote: {
    letterSpacing: -0.1,
  },
  displayTitle: {
    fontSize: 46,
    lineHeight: 49,
    letterSpacing: -1.38,
  },
  reasonLine: {
    marginTop: 2,
    marginBottom: SPACING.xs,
  },
  easierPrompt: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
    paddingVertical: SPACING.xs,
  },
  easierText: {
    fontSize: 17,
    lineHeight: 22,
  },
  ctaRow: {
    flexDirection: 'row',
    marginTop: SPACING.sm,
    marginHorizontal: SPACING.controlMargin - SPACING.textMargin,
  },
  quietLinks: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  quietLink: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
    paddingVertical: SPACING.xs,
  },
});
