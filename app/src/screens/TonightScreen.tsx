import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { ShoppingBag } from 'lucide-react-native';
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
  Caption,
  DinnerBackdrop,
  Display,
  Plate,
  PrimaryButton,
  SPACING,
} from '@/ui';
import { IngredientReview } from './IngredientReview';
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

const MODE_OPTIONS: Array<{ id: TonightMode; label: string; detail: string }> = [
  { id: 'normal', label: 'No rush', detail: 'Any dinner that works for tonight.' },
  { id: 'quick', label: '20 min or less', detail: 'Quick dinners only.' },
  { id: 'cant_be_bothered', label: "Can't be bothered", detail: 'Half an hour at most, and not much to buy or chop.' },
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
  const suffix = alerts.length > 1 ? ` Plus ${alerts.length - 1} other alert${alerts.length > 2 ? 's' : ''}.` : '';
  return `${names} can't have ${label.toLowerCase()}. This uses ${first.ingredientName}.${suffix}`;
}

function formatList(items: string[]): string {
  if (items.length === 0) return 'you';
  if (items.length === 1) return items[0] ?? 'you';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function startOfWeek(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  copy.setDate(copy.getDate() - copy.getDay());
  return copy;
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function TonightScreen({
  initialViewState = 'ready',
  initialMode = 'normal',
}: TonightScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const {
    people,
    pickTonight,
    connected,
    status,
    refresh,
    dishes,
    cooks,
    sessions,
    getDishById,
    getAllergensForDish,
  } = useButterthumb();

  const [viewState, setViewState] = useState<ScreenViewState>(initialViewState);
  const [mode, setMode] = useState<TonightMode>(initialMode);
  const [timeSheetOpen, setTimeSheetOpen] = useState(false);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [picks, setPicks] = useState<import('@/core').TonightPick[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [skipCount, setSkipCount] = useState(0);
  const [offerReset, setOfferReset] = useState(false);
  const [addedDishId, setAddedDishId] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);

  const drag = useRef(new Animated.Value(0)).current;

  const activePeople = useMemo(() => people.filter((person) => person.isActiveTonight), [people]);

  useEffect(() => {
    if (status.people !== 'ready') {
      setViewState(status.people === 'error' ? 'error' : 'loading');
      return undefined;
    }
    let alive = true;
    setViewState('loading');
    setPicks([]);
    void pickTonight(mode, excluded)
      .then((pick) => {
        if (!alive) return;
        setPicks(pick ? [pick] : []);
        setViewState(pick ? (connected ? 'ready' : 'offline') : 'empty');
      })
      .catch(() => {
        if (alive) setViewState('error');
      });
    return () => {
      alive = false;
    };
  }, [mode, excluded, attempt, pickTonight, connected, status.people]);

  const activePick = picks[0];

  const advanceToNextDish = useCallback(
    (direction: -1 | 1 = -1) => {
      if (!activePick) return;
      triggerLightHaptic();
      setSkipCount((old) => old + 1);
      if (skipCount + 1 >= RESET_OFFER_AFTER_SKIPS) setOfferReset(true);
      const swap = () => setExcluded((old) => [...old, activePick.dish.id]);
      if (Platform.OS === 'web') {
        swap();
        return;
      }
      Animated.timing(drag, {
        toValue: direction * 260,
        duration: 180,
        useNativeDriver: true,
      }).start(() => {
        swap();
        drag.setValue(-direction * 120);
        Animated.spring(drag, {
          toValue: 0,
          speed: 18,
          bounciness: 6,
          useNativeDriver: true,
        }).start();
      });
    },
    [activePick, drag, skipCount],
  );

  const skipToNextSafeDish = advanceToNextDish;

  const handleSelectMode = useCallback((nextMode: TonightMode) => {
    triggerLightHaptic();
    setMode(nextMode);
    setExcluded([]);
    setSkipCount(0);
    setOfferReset(false);
    setTimeSheetOpen(false);
  }, []);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, gesture) =>
          Math.abs(gesture.dx) > 16 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4,
        onPanResponderMove: (_evt, gesture) => {
          drag.setValue(gesture.dx * 0.55);
        },
        onPanResponderRelease: (_evt, gesture) => {
          if (Math.abs(gesture.dx) >= SWIPE_THRESHOLD) {
            advanceToNextDish(gesture.dx < 0 ? 1 : -1);
          } else {
            Animated.spring(drag, {
              toValue: 0,
              speed: 20,
              bounciness: 7,
              useNativeDriver: true,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(drag, {
            toValue: 0,
            speed: 20,
            bounciness: 7,
            useNativeDriver: true,
          }).start();
        },
      }),
    [advanceToNextDish, drag],
  );

  if (viewState === 'loading') {
    return <StateView state="loading" title="Picking tonight's dinner…" />;
  }

  if (viewState === 'error') {
    return (
      <StateView
        state="error"
        title="Could not pick dinner"
        message="Check your connection or try again."
        actionLabel="Try again"
        onAction={() => {
          void refresh();
          setAttempt((old) => old + 1);
        }}
      />
    );
  }

  if (!activePick && mode !== 'normal' && dishes.length > 0) {
    return (
      <StateView
        state="empty"
        title="No dishes fit this time"
        message="Try the full cookbook or add a faster recipe."
        actionLabel="Show all dinners"
        onAction={() => handleSelectMode('normal')}
      />
    );
  }

  if (viewState === 'empty' || !activePick) {
    return (
      <StateView
        state="empty"
        title={activePeople.length ? 'No matching dinner' : 'Who’s eating tonight?'}
        message={
          activePeople.length
            ? 'No remaining recipe matches your table and dinner mode. Try resetting your picks.'
            : 'Choose people at your table so we can check their allergies.'
        }
        actionLabel={activePeople.length ? 'Add a dish' : 'Set up your table'}
        onAction={() => router.push((activePeople.length ? '/add-dish' : '/table') as Href)}
        secondaryLabel="Show tonight's picks"
        onSecondaryAction={() => {
          setExcluded([]);
          setAttempt((old) => old + 1);
        }}
      />
    );
  }

  const { dish, version, allergens, missing } = activePick;
  const hasAllergenAlert = allergens.length > 0;
  const missingAdded = addedDishId === dish.id;
  const isOffline = viewState === 'offline';
  const peopleNames = activePeople.map((person) => (person.name.toLowerCase() === 'you' ? 'you' : person.name));
  const peopleLabel = formatList(peopleNames);
  const timeLabel =
    mode === 'quick'
      ? '20 min or less'
      : mode === 'cant_be_bothered'
        ? `An easy ${Math.max(1, version.minutes)} min`
        : `${Math.max(1, version.minutes)} min`;
  const missingLabel = missing.length === 0
    ? ''
    : `${missing[0]?.replace(/^thumb of\s+/i, '') ?? ''}${missing.length > 1 ? ` and ${missing.length - 1} more` : ''}`;
  const hasResume = sessions.some((entry) => entry.versionId === version.id);
  const resumable = sessions.find((entry) => {
    const candidate = dishes.find((item) => item.id === entry.dishId && item.currentVersionId === entry.versionId);
    return Boolean(candidate);
  });
  const pendingDish = resumable ? dishes.find((item) => item.id === resumable.dishId) : undefined;

  const plateSize = Math.min(320, Math.max(170, height * 0.38), width * 0.8);
  const ingredients = version.ingredients.map((item) => item.name);

  const openDishPage = () => {
    router.push({ pathname: '/dish/[id]', params: { id: dish.id } } as Href);
  };

  const openCookMode = () => {
    router.push({ pathname: '/cook/[id]', params: { id: dish.id, scale: '1' } } as Href);
  };

  const openTable = () => {
    router.push('/table' as Href);
  };

  const weekStart = startOfWeek(new Date());
  const weekDays = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(weekStart);
    day.setDate(weekStart.getDate() + index);
    return day;
  });

  const dragRotate = drag.interpolate({
    inputRange: [-220, 0, 220],
    outputRange: ['-12deg', '0deg', '12deg'],
  });

  return (
    <DinnerBackdrop>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + 68,
            paddingBottom: Math.max(insets.bottom, 12) + 10,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topBlock}>
          <View style={styles.sentenceRow}>
            <Pressable
              onPress={() => setTimeSheetOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={`${timeLabel}. Change how long tonight's dinner should take.`}
              style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}
            >
              <Body weight="semibold" style={styles.sentenceLink}>
                {timeLabel}
              </Body>
            </Pressable>
            <Body tone="secondary" style={styles.sentenceText}> for </Body>
            <Pressable
              onPress={openTable}
              accessibilityRole="button"
              accessibilityLabel="Change who's eating"
              style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}
            >
              <Body weight="semibold" style={styles.sentenceLink}>
                {peopleLabel}
              </Body>
            </Pressable>
          </View>

          {missing.length > 0 ? (
            <Pressable
              onPress={() => setReviewOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={`You need ${missing.join(', ')}. Adds them to your shopping list.`}
              style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}
            >
              <Body tone="secondary" style={styles.sentenceText}>
                You need{' '}
                <Body weight="semibold" style={styles.sentenceLink}>
                  {missingLabel}
                </Body>
              </Body>
            </Pressable>
          ) : (
            <Body tone="secondary" style={styles.sentenceText}>
              You&apos;ve got everything.
            </Body>
          )}

          {isOffline ? (
            <Caption tone="secondary">
              Offline · last saved suggestion. Check current allergies and ingredient labels before cooking.
            </Caption>
          ) : null}

          {hasAllergenAlert ? (
            <View style={styles.allergenWrap}>
              <AllergenBanner
                title="Allergy check"
                message={formatAllergenMessage(allergens)}
                onSwap={skipToNextSafeDish}
                swapLabel="Next safe dish"
              />
            </View>
          ) : null}
        </View>

        <View style={styles.plateStage}>
          {dish.photoUrl ? (
            <Image
              source={dish.photoUrl}
              contentFit="cover"
              blurRadius={70}
              style={[
                styles.glow,
                {
                  width: plateSize * 1.12,
                  height: plateSize * 1.12,
                  borderRadius: plateSize * 0.56,
                  opacity: 0.55,
                },
              ]}
            />
          ) : (
            <View
              pointerEvents="none"
              style={[
                styles.warmGlow,
                {
                  width: plateSize * 0.95,
                  height: plateSize * 0.95,
                  borderRadius: plateSize * 0.48,
                },
              ]}
            />
          )}
          <Animated.View
            {...panResponder.panHandlers}
            style={[
              styles.plateWrap,
              {
                transform: [{ translateX: drag }, { rotate: dragRotate }],
              },
            ]}
          >
            <Pressable
              onPress={openDishPage}
              accessibilityRole="button"
              accessibilityLabel={`Dinner for tonight: ${dish.name}. Open recipe.`}
              style={({ pressed }) => ({ opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] })}
            >
              <Plate
                dishName={dish.name}
                ingredients={ingredients}
                photoSource={dish.photoUrl ?? null}
                size={plateSize}
              />
            </Pressable>
          </Animated.View>
        </View>

        <View style={styles.wordsBlock}>
          <Pressable
            onPress={openDishPage}
            accessibilityRole="button"
            accessibilityLabel={`Open ${dish.name} recipe`}
            style={({ pressed }) => ({ opacity: pressed ? 0.82 : 1 })}
          >
            <Display
              accessibilityRole="header"
              style={[
                styles.dishTitle,
                {
                  fontSize: dish.name.length > 13 ? 46 : 60,
                  lineHeight: dish.name.length > 13 ? 49 : 63,
                  letterSpacing: -(dish.name.length > 13 ? 46 : 60) * 0.045,
                },
              ]}
            >
              {dish.name}
            </Display>
          </Pressable>
          <Body tone="secondary" style={styles.reasonLine}>
            {dish.description || activePick.reason}
          </Body>

          {resumable && pendingDish ? (
            <Pressable
              onPress={() => {
                if (getAllergensForDish(pendingDish.id).length > 0) {
                  router.push({ pathname: '/dish/[id]', params: { id: pendingDish.id } } as Href);
                } else {
                  router.push({
                    pathname: '/cook/[id]',
                    params: { id: pendingDish.id, scale: String(resumable.scale) },
                  } as Href);
                }
              }}
              accessibilityRole="button"
              accessibilityLabel={`Resume cooking ${pendingDish.name} at step ${resumable.step + 1}`}
              style={({ pressed }) => [styles.resumeLink, { opacity: pressed ? 0.65 : 1 }]}
            >
              <Caption weight="semibold">
                Resume · Step {resumable.step + 1} · {pendingDish.name} →
              </Caption>
            </Pressable>
          ) : null}

          <Pressable
            onPress={() => setReviewOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={
              missingAdded
                ? 'Shopping list updated'
                : `Review ${version.ingredients.length} ingredients`
            }
            style={({ pressed }) => [styles.reviewLink, { opacity: pressed ? 0.65 : 1 }]}
          >
            <ShoppingBag size={17} strokeWidth={1.9} color="rgba(26,27,30,0.82)" />
            <Caption weight="semibold">
              {missingAdded ? 'Shopping list updated' : `Review ${version.ingredients.length} ingredients`}
            </Caption>
          </Pressable>
        </View>

        {offerReset ? (
          <View style={styles.resetBlock}>
            <Body weight="semibold" style={styles.resetPrompt}>
              Quicker, lighter, or something new?
            </Body>
            <View style={styles.resetLinks}>
              <Pressable onPress={() => handleSelectMode('quick')} accessibilityRole="button" style={styles.quietLink}>
                <Body weight="semibold" style={styles.quietLinkText}>Quicker</Body>
              </Pressable>
              <Pressable onPress={() => handleSelectMode('cant_be_bothered')} accessibilityRole="button" style={styles.quietLink}>
                <Body weight="semibold" style={styles.quietLinkText}>Low effort</Body>
              </Pressable>
              <Pressable onPress={() => router.push('/add-dish' as Href)} accessibilityRole="button" style={styles.quietLink}>
                <Body weight="semibold" style={styles.quietLinkText}>Add new</Body>
              </Pressable>
            </View>
          </View>
        ) : null}

        <Pressable
          onPress={() => router.push('/cookbook?view=calendar' as Href)}
          accessibilityRole="button"
          accessibilityLabel="Open your calendar"
          style={({ pressed }) => [styles.week, { opacity: pressed ? 0.78 : 1 }]}
        >
          {weekDays.map((day) => {
            const cook = cooks.find((entry) => sameDay(new Date(entry.cookedAt), day));
            const cookedDish = cook ? (cook.dishId ? getDishById(cook.dishId) : undefined) : undefined;
            const isToday = sameDay(day, new Date());
            return (
              <View key={day.toISOString()} style={styles.dayColumn}>
                <Caption tone="secondary" style={styles.weekdayLetter}>
                  {day.toLocaleDateString('en-GB', { weekday: 'narrow' })}
                </Caption>
                {cookedDish ? (
                  <Plate
                    dishName={cookedDish.name}
                    photoSource={cookedDish.photoUrl ?? null}
                    size={40}
                    shadow={false}
                  />
                ) : (
                  <View style={[styles.dayEmpty, isToday && styles.dayToday]}>
                    <Caption weight={isToday ? 'semibold' : 'regular'}>{day.getDate()}</Caption>
                  </View>
                )}
              </View>
            );
          })}
        </Pressable>

        <View style={styles.ctaWrap}>
          <PrimaryButton
            label={
              hasAllergenAlert
                ? 'Check recipe'
                : hasResume
                  ? 'Resume cooking'
                  : 'Cook it'
            }
            variant="main"
            onPress={hasAllergenAlert ? openDishPage : openCookMode}
          />
        </View>

        <View style={styles.quietLinks}>
          <Pressable onPress={openDishPage} accessibilityRole="button" style={styles.quietLink}>
            <Caption tone="secondary" weight="semibold">Open dish</Caption>
          </Pressable>
          <Pressable
            onPress={() => advanceToNextDish(-1)}
            accessibilityRole="button"
            accessibilityLabel="Swipe alternative: show another dish"
            style={styles.quietLink}
          >
            <Caption tone="secondary" weight="semibold">Something else</Caption>
          </Pressable>
        </View>
      </ScrollView>

      {reviewOpen ? (
        <IngredientReview
          version={version}
          close={(added) => {
            setReviewOpen(false);
            if (added) setAddedDishId(dish.id);
          }}
        />
      ) : null}

      <Modal
        visible={timeSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setTimeSheetOpen(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setTimeSheetOpen(false)}>
          <View style={styles.sheet}>
            <Display style={styles.sheetTitle}>How long tonight?</Display>
            {MODE_OPTIONS.map((option) => {
              const selected = mode === option.id;
              return (
                <Pressable
                  key={option.id}
                  onPress={() => handleSelectMode(option.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={option.label}
                  style={({ pressed }) => [styles.optionRow, { opacity: pressed ? 0.7 : 1 }]}
                >
                  <View style={styles.optionCopy}>
                    <Body weight="semibold">{option.label}</Body>
                    <Caption tone="secondary">{option.detail}</Caption>
                  </View>
                  <Body weight="semibold">{selected ? '✓' : ''}</Body>
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: 24,
    gap: 14,
  },
  topBlock: {
    gap: 4,
  },
  sentenceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    rowGap: 2,
  },
  sentenceText: {
    fontSize: 19,
    lineHeight: 26,
  },
  sentenceLink: {
    fontSize: 19,
    lineHeight: 26,
    textDecorationLine: 'underline',
    textDecorationColor: 'rgba(26,27,30,0.45)',
  },
  allergenWrap: {
    marginTop: 10,
  },
  plateStage: {
    flex: 1,
    minHeight: 200,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
  glow: {
    position: 'absolute',
  },
  warmGlow: {
    position: 'absolute',
    backgroundColor: 'rgba(255, 236, 214, 0.38)',
  },
  plateWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordsBlock: {
    gap: 6,
  },
  dishTitle: {
    fontFamily: 'Geist_600SemiBold',
  },
  reasonLine: {
    fontSize: 18,
    lineHeight: 25,
  },
  resumeLink: {
    minHeight: 44,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  reviewLink: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
  },
  resetBlock: {
    gap: 4,
  },
  resetPrompt: {
    fontSize: 17,
    lineHeight: 22,
  },
  resetLinks: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 20,
  },
  quietLink: {
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: 4,
  },
  quietLinkText: {
    fontSize: 17,
    lineHeight: 22,
  },
  week: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  dayColumn: {
    alignItems: 'center',
    gap: 4,
    flex: 1,
  },
  weekdayLetter: {
    fontFamily: 'Geist_400Regular',
    fontSize: 13,
    lineHeight: 16,
  },
  dayEmpty: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayToday: {
    borderWidth: 2,
    borderColor: '#1A1B1E',
  },
  ctaWrap: {
    paddingHorizontal: 4,
    paddingTop: 2,
  },
  quietLinks: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 19, 24, 0.35)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#F4F3F1',
    borderTopLeftRadius: 38,
    borderTopRightRadius: 38,
    paddingHorizontal: 24,
    paddingTop: 26,
    paddingBottom: 38,
    gap: 6,
  },
  sheetTitle: {
    fontSize: 31,
    lineHeight: 35,
    letterSpacing: -1.4,
    marginBottom: 10,
  },
  optionRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  optionCopy: {
    flex: 1,
    gap: 2,
  },
});
