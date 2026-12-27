import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Animated,
  useWindowDimensions,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { IngredientReview } from './IngredientReview';
import { DinnerDial } from './DinnerDial';
import { Moon, RefreshCw, ShoppingBag, Sun, Users } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ALLERGEN_LABELS,
  useButterthumb,
  type AllergenAlert,
  type TonightMode,
} from '@/core';
import {
  AllergenBanner,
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
import { StateView } from './tonight-dish/StateView';
import type { ScreenViewState } from './tonight-dish/types';

export interface TonightScreenProps {
  /** Optional override for QA/previewing loading, empty, error, or offline states */
  initialViewState?: ScreenViewState;
  /** Optional override for testing the easier mode directly */
  initialMode?: TonightMode;
}

const SWIPE_THRESHOLD = 64;
const RESET_OFFER_AFTER_SKIPS = 3;

const MODE_OPTIONS: Array<{ id: TonightMode; label: string; maxMinutes?: number }> = [
  { id: 'normal', label: 'Tonight' },
  { id: 'quick', label: '20 min or less', maxMinutes: 20 },
  { id: 'cant_be_bothered', label: 'Low effort', maxMinutes: 22 },
];

function triggerLightHaptic() {
  if (Platform.OS !== 'web') {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }
}

function formatAllergenMessage(alerts: AllergenAlert[]): string {
  const first = alerts[0];
  if (!first) return '';
  const names = first.personNames.join(' and ');
  const label = ALLERGEN_LABELS[first.allergen as keyof typeof ALLERGEN_LABELS] ?? first.allergen;
  const suffix =
    alerts.length > 1
      ? ` Plus ${alerts.length - 1} other alert${alerts.length > 2 ? 's' : ''}.`
      : '';
  return `${names} can't have ${label.toLowerCase()}. This uses ${first.ingredientName}.${suffix}`;
}

function formatMadeLine(timesMade: number, versionNumber: number): string {
  const made =
    timesMade === 0
      ? 'Not made yet'
      : timesMade === 1
        ? 'Made once'
        : `Made ${timesMade} times`;
  return `${made} · v${versionNumber}`;
}

export function TonightScreen({
  initialViewState = 'ready',
  initialMode = 'normal',
}: TonightScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isDark, reduceMotion, reduceTransparency, toggleMode } = useDinnerTheme();
  const { people, getTonightPicks, sessions, dishes, getAllergensForDish } = useButterthumb();
  const { height, width } = useWindowDimensions();
  const [review, setReview] = useState(false);
  const resume = sessions.find(s => dishes.some(d => d.id === s.dishId && d.currentVersionId === s.versionId));
  const pending = dishes.find(d => d.id === resume?.dishId);

  const [viewState, setViewState] = useState<ScreenViewState>(initialViewState);
  const [mode, setMode] = useState<TonightMode>(initialMode);
  const [pickIndex, setPickIndex] = useState(0);
  const [skipCount, setSkipCount] = useState(0);
  const [offerReset, setOfferReset] = useState(false);
  const [addedDishId, setAddedDishId] = useState<string | null>(null);

  const translateX = useRef(new Animated.Value(0)).current;
  const contentOpacity = useRef(new Animated.Value(1)).current;

  const activePeople = useMemo(
    () => people.filter((p) => p.isActiveTonight),
    [people]
  );

  const picks = useMemo(() => {
    const selectedMode = MODE_OPTIONS.find((opt) => opt.id === mode);
    return getTonightPicks({
      mode,
      maxMinutes: selectedMode?.maxMinutes,
    });
  }, [getTonightPicks, mode]);

  const safeIndex = picks.length > 0 ? pickIndex % picks.length : 0;
  const activePick = picks[safeIndex];

  const animateSwap = useCallback(
    (direction: -1 | 1, swapFn: () => void) => {
      if (reduceMotion) {
        Animated.sequence([
          Animated.timing(contentOpacity, {
            toValue: 0.3,
            duration: 90,
            useNativeDriver: true,
          }),
          Animated.timing(contentOpacity, {
            toValue: 1,
            duration: 130,
            useNativeDriver: true,
          }),
        ]).start();
        swapFn();
        return;
      }

      Animated.timing(translateX, {
        toValue: direction * 76,
        duration: 115,
        useNativeDriver: true,
      }).start(() => {
        swapFn();
        translateX.setValue(direction * -52);
        Animated.spring(translateX, {
          toValue: 0,
          speed: 22,
          bounciness: 5,
          useNativeDriver: true,
        }).start();
      });
    },
    [contentOpacity, reduceMotion, translateX]
  );

  const advanceToNextDish = useCallback(
    (direction: -1 | 1 = -1) => {
      if (picks.length <= 1) return;
      triggerLightHaptic();

      const nextSkip = skipCount + 1;
      setSkipCount(nextSkip);
      if (nextSkip >= RESET_OFFER_AFTER_SKIPS) {
        setOfferReset(true);
      }

      animateSwap(direction, () => {
        setPickIndex((prev) => (prev + 1) % Math.max(picks.length, 1));
      });
    },
    [animateSwap, picks.length, skipCount]
  );

  const skipToNextSafeDish = useCallback(() => {
    if (picks.length === 0) return;
    triggerLightHaptic();
    const safeOffset = picks.findIndex(
      (candidate, idx) => idx > safeIndex && candidate.allergens.length === 0
    );
    const wrappedSafe =
      safeOffset >= 0
        ? safeOffset
        : picks.findIndex((candidate) => candidate.allergens.length === 0);

    if (wrappedSafe >= 0) {
      animateSwap(-1, () => {
        setPickIndex(wrappedSafe);
      });
    } else {
      advanceToNextDish(-1);
    }
  }, [advanceToNextDish, animateSwap, picks, safeIndex]);

  const handleSelectMode = useCallback((nextMode: TonightMode) => {
    triggerLightHaptic();
    setMode(nextMode);
    setPickIndex(0);
    setSkipCount(0);
    setOfferReset(false);
  }, []);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, gesture) =>
          Math.abs(gesture.dx) > 16 &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4,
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
    return <StateView state="loading" title="Picking tonight's dinner…" />;
  }

  if (!activePick && mode !== 'normal' && dishes.length) {
    return <StateView state="empty" title="No dishes fit this time"
      message="Try the full cookbook or add a faster recipe."
      actionLabel="Show all dinners" onAction={() => handleSelectMode('normal')} />;
  }

  if (viewState === 'empty' || !activePick) {
    return (
      <StateView
        state="empty"
        title="Nothing in your cookbook yet"
        message="Add a dish you like and we'll suggest it for tonight."
        actionLabel="Add a dish"
        onAction={() => router.push('/add-dish' as Href)}
        secondaryLabel="Show tonight's picks"
        onSecondaryAction={() => setViewState('ready')}
      />
    );
  }

  if (viewState === 'error') {
    return (
      <StateView
        state="error"
        title="Couldn't pick dinner"
        message="Something went wrong loading tonight. Give it another go."
        actionLabel="Try again"
        onAction={() => setViewState('ready')}
      />
    );
  }

  const { dish, version, allergens, reason } = activePick;
  const hasPhoto = Boolean(dish.photoUrl);
  const isOffline = viewState === 'offline';
  const peopleCount = activePeople.length;
  const hasAllergenAlert = allergens.length > 0;
  const hasSafeAlternative = picks.some((p) => p.allergens.length === 0);
  const missingAdded = addedDishId === dish.id;

  const titleTone = hasPhoto ? 'onPhoto' : 'onButter';
  const bodyTone = hasPhoto ? 'onPhotoDim' : 'onButter';
  const linkTone = hasPhoto ? 'onPhotoDim' : 'onButter';
  const topControlIconColor = hasPhoto ? BRAND_COLORS.white : BRAND_COLORS.black;

  const tableLabel =
    peopleCount === 0
      ? 'Table'
      : peopleCount === 1
        ? `${activePeople[0]?.name ?? '1'} in`
        : `${peopleCount} in`;

  const openDishPage = () => {
    router.push({ pathname: '/dish/[id]', params: { id: dish.id } } as Href);
  };

  const openCookMode = () => {
    router.push({ pathname: '/cook/[id]', params: { id: dish.id } } as Href);
  };

  const openTable = () => {
    router.push('/table' as Href);
  };

  const topTableControl = (
    <Pressable
      onPress={openTable}
      accessibilityRole="button"
      accessibilityLabel={`Who's in tonight: ${peopleCount} ${peopleCount === 1 ? 'person' : 'people'}. Opens Table.`}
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
            {tableLabel}
          </Caption>
        </BlurView>
      ) : (
        <View
          style={[
            styles.tablePillInner,
            {
              backgroundColor: hasPhoto ? 'rgba(23,22,20,0.68)' : 'rgba(23,22,20,0.08)',
            },
          ]}
        >
          <Users size={16} strokeWidth={1.9} color={topControlIconColor} />
          <Caption
            tone={hasPhoto ? 'onPhoto' : 'onButter'}
            weight="semibold"
            allowFontScaling={false}
          >
            {tableLabel}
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
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, justifyContent: 'space-between', maxWidth: 560, alignSelf: 'center', width: '100%' }}>
      {/* Floating minimal controls at top edge */}
      <View style={[styles.topSection, { paddingTop: insets.top + SPACING.sm }]}>
        <View style={styles.topBar}>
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

        {resume && pending && (
          <Pressable accessibilityRole="button" style={{ paddingHorizontal: SPACING.textMargin, paddingVertical: 10 }}
            onPress={() => router.push({ pathname: getAllergensForDish(pending.id).length ? '/dish/[id]' : '/cook/[id]', params: { id: pending.id } } as Href)}>
            <Caption tone={titleTone} weight="semibold">Resume · Step {resume.step + 1} · {pending.name} →</Caption>
          </Pressable>
        )}
        {/* Prominent Allergen Alert when top pick conflicts with someone at the Table */}
        {hasAllergenAlert ? (
          <View style={styles.bannerWrap}>
            <AllergenBanner
              title="Allergy check"
              message={formatAllergenMessage(allergens)}
              onSwap={hasSafeAlternative ? skipToNextSafeDish : undefined}
              swapLabel="Next safe dish"
            />
          </View>
        ) : null}
      </View>

      {!hasPhoto && !hasAllergenAlert && height > 665 && (
        <DinnerDial minutes={version.minutes} size={Math.min(width * .69, 278, Math.max(116, height - 565 - (resume ? 55 : 0) - (offerReset ? 75 : 0)))} />
      )}
      {/* Words sit low, near the thumb, above the floating glass tab bar */}
      <View
        style={[
          styles.bottomBlock,
          { paddingBottom: Math.max(insets.bottom, 12) + SIZES.glassControl + SPACING.xl },
        ]}
      >
        {isOffline ? (
          <Caption tone={bodyTone} style={styles.statusLine}>
            You're offline. Showing your saved dishes.
          </Caption>
        ) : null}

        {/* Real history line */}
        <Caption tone={bodyTone} weight="semibold" style={styles.metaLine}>
          {hasPhoto || height <= 665 || hasAllergenAlert ? `${version.minutes} min · ` : ''}Serves {version.servings} · {formatMadeLine(dish.timesMade, version.number)}
        </Caption>

        <Pressable
          onPress={openDishPage}
          accessibilityRole="button"
          accessibilityLabel={`Open ${dish.name} recipe`}
          style={({ pressed }) => ({ opacity: pressed ? 0.82 : 1 })}
        >
          <Display
            tone={titleTone}
            style={styles.displayTitle}
            accessibilityRole="header"
          >
            {dish.name}
          </Display>
        </Pressable>

        <Body tone={bodyTone} style={styles.reasonLine}>
          {dish.description || reason}
        </Body>

        <Pressable accessibilityRole="button" onPress={() => setReview(true)} style={styles.missingAction}>
          <ShoppingBag size={17} color={topControlIconColor} />
          <Caption tone={titleTone} weight="semibold">
            {missingAdded ? 'Shopping list updated' : `Review ${version.ingredients.length} ingredients`}
          </Caption>
        </Pressable>
        {review && <IngredientReview version={version} close={added => {
          setReview(false);
          setAddedDishId(added ? dish.id : null);
        }} />}

        {/* Reset prompt after 3 skips */}
        {offerReset ? (
          <View style={styles.resetBlock}>
            <Body tone={titleTone} weight="semibold" style={styles.resetPrompt}>
              Quicker, lighter, or something new?
            </Body>
            <View style={styles.resetLinks}>
              <Pressable
                onPress={() => handleSelectMode('quick')}
                accessibilityRole="button"
                accessibilityLabel="Show quicker dishes under 20 minutes"
                style={({ pressed }) => [styles.quietLink, { opacity: pressed ? 0.65 : 1 }]}
              >
                <Caption tone={titleTone} weight="semibold">
                  Quicker
                </Caption>
              </Pressable>
              <Pressable
                onPress={() => handleSelectMode('cant_be_bothered')}
                accessibilityRole="button"
                accessibilityLabel="Show low-effort dishes"
                style={({ pressed }) => [styles.quietLink, { opacity: pressed ? 0.65 : 1 }]}
              >
                <Caption tone={titleTone} weight="semibold">
                  Low effort
                </Caption>
              </Pressable>
              <Pressable
                onPress={() => router.push('/add-dish' as Href)}
                accessibilityRole="button"
                accessibilityLabel="Add a new dish"
                style={({ pressed }) => [styles.quietLink, { opacity: pressed ? 0.65 : 1 }]}
              >
                <Caption tone={titleTone} weight="semibold">
                  Add new
                </Caption>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Mood / constraint pills near the thumb */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.modePills}
          accessibilityRole="tablist"
          accessibilityLabel="Dinner mood"
        >
          {MODE_OPTIONS.map((option) => {
            const selected = mode === option.id;
            const bg = selected
              ? hasPhoto
                ? BRAND_COLORS.butter
                : BRAND_COLORS.black
              : hasPhoto
                ? 'rgba(23,22,20,0.42)'
                : 'rgba(23,22,20,0.08)';
            const textColor = selected
              ? hasPhoto
                ? BRAND_COLORS.black
                : BRAND_COLORS.white
              : hasPhoto
                ? BRAND_COLORS.white
                : BRAND_COLORS.black;

            return (
              <Pressable
                key={option.id}
                onPress={() => handleSelectMode(option.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={option.label}
                style={({ pressed }) => [
                  styles.modePill,
                  { backgroundColor: bg, opacity: pressed ? 0.78 : 1 },
                ]}
              >
                <Caption
                  weight={selected ? 'semibold' : 'regular'}
                  style={{ color: textColor }}
                >
                  {option.label}
                </Caption>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Single 60pt main button per screen */}
        <View style={styles.ctaRow}>
          <PrimaryButton
            label={hasAllergenAlert ? 'Check recipe' : sessions.some(s => s.versionId === version.id) ? 'Resume cooking' : 'Cook it'}
            variant={hasPhoto ? 'photo' : 'main'}
            onPress={hasAllergenAlert ? openDishPage : openCookMode}
          />
        </View>

        {/* Quiet tap alternatives below the button (no boxes, no dividers) */}
        <View style={styles.quietLinks}>
          <Pressable
            onPress={openDishPage}
            accessibilityRole="button"
            accessibilityLabel={`Open ${dish.name} recipe`}
            style={({ pressed }) => [styles.quietLink, { opacity: pressed ? 0.65 : 1 }]}
          >
            <Caption tone={linkTone} weight="semibold">
              Open dish
            </Caption>
          </Pressable>

          <Pressable
            onPress={() => advanceToNextDish(-1)}
            accessibilityRole="button"
            accessibilityLabel="Swipe alternative: show another dish"
            style={({ pressed }) => [styles.quietLink, { opacity: pressed ? 0.65 : 1 }]}
          >
            <Caption tone={linkTone} weight="semibold">
              {`Something else (${safeIndex + 1}/${picks.length})`}
            </Caption>
          </Pressable>
        </View>
      </View>
      </ScrollView>
    </Animated.View>
  );

  if (!hasPhoto) {
    return <DinnerBackdrop noPhoto>{screenContent}</DinnerBackdrop>;
  }

  return (
    <View style={styles.fullRoot}>
      <TheStill
        variant="full"
        source={dish.photoUrl}
        dishName={dish.name}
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
  topSection: {
    gap: SPACING.md,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.controlMargin,
  },
  bannerWrap: {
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
    gap: SPACING.sm,
  },
  statusLine: {
    marginBottom: SPACING.xs,
  },
  metaLine: {
    letterSpacing: -0.1,
  },
  displayTitle: {
    fontSize: 42,
    lineHeight: 44,
    letterSpacing: -1.38,
  },
  reasonLine: {
    marginTop: 2,
  },
  missingAction: {
    minHeight: SIZES.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    alignSelf: 'flex-start',
  },
  resetBlock: {
    gap: 2,
    marginTop: SPACING.xs,
  },
  resetPrompt: {
    fontSize: 17,
    lineHeight: 22,
  },
  resetLinks: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xl,
  },
  modePills: {
    gap: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  modePill: {
    minHeight: SIZES.minTouchTarget,
    borderRadius: RADII.pill,
    paddingHorizontal: SPACING.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaRow: {
    flexDirection: 'row',
    marginTop: SPACING.xs,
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
