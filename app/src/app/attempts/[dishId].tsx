import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatAmount, useButterthumb, useDishDetails } from '@/core';
import {
  Body,
  BRAND_COLORS,
  Caption,
  DinnerBackdrop,
  Display,
  FONT_FAMILY,
  Heading,
  IconCircleButton,
  PrimaryButton,
  SIZES,
  SPACING,
  TheStill,
  useDinnerTheme,
} from '@/ui';
import { StateView } from '@/screens/tonight-dish/StateView';

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function formatMinutes(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  return `${mins} min`;
}

export default function AttemptsComparisonRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useDinnerTheme();
  const { dishId } = useLocalSearchParams<{ dishId?: string }>();
  const resolvedDishId = Array.isArray(dishId) ? dishId[0] : dishId;

  const {
    dishes,
    people,
    getDishById,
    getVersionsForDish,
    getCooksForDish,
  } = useButterthumb();

  const detailStatus = useDishDetails(resolvedDishId ?? dishes[0]?.id);
  const dish = useMemo(() => {
    if (resolvedDishId) return getDishById(resolvedDishId);
    return dishes[0];
  }, [dishes, getDishById, resolvedDishId]);

  const versions = useMemo(
    () => (dish ? getVersionsForDish(dish.id) : []),
    [dish, getVersionsForDish]
  );

  const cooks = useMemo(
    () => (dish ? getCooksForDish(dish.id) : []),
    [dish, getCooksForDish]
  );

  const [leftIdx, setLeftIdx] = useState(Math.max(0, versions.length - 1));
  const [rightIdx, setRightIdx] = useState(0);

  if (detailStatus === "loading") return <StateView state="loading" title="Loading attempts…" />;
  if (!dish || versions.length === 0) {
    return (
      <StateView
        state="empty"
        title="No attempts yet"
        message="Cook this once and we'll keep every tweak."
        actionLabel="Back to cookbook"
        onAction={() => router.back()}
      />
    );
  }

  const isButterScreen = !dish.photoUrl;
  const textTone = isButterScreen ? 'onButter' : 'primary';
  const dimTone = isButterScreen ? 'onButter' : 'secondary';
  const controlIconColor = isButterScreen ? BRAND_COLORS.black : BRAND_COLORS.white;

  const safeLeftIdx = leftIdx % versions.length;
  const safeRightIdx = rightIdx % versions.length;
  const leftVersion = versions[safeLeftIdx] ?? versions[versions.length - 1]!;
  const rightVersion = versions[safeRightIdx] ?? versions[0]!;
  const hasMultipleVersions = versions.length > 1;
  const minutesChanged = leftVersion.minutes !== rightVersion.minutes;

  const formatEaters = (eaterIds: string[]): string => {
    if (eaterIds.length === 0) return 'Just you';
    return eaterIds
      .map((id) => people.find((p) => p.id === id)?.name ?? 'Guest')
      .join(', ');
  };

  const versionNumberForId = (versionId?: string): string => {
    if (!versionId) return '';
    const v = versions.find((item) => item.id === versionId);
    return v ? `v${v.number}` : '';
  };

  return (
    <DinnerBackdrop photoSource={dish.photoUrl} noPhoto={isButterScreen}>
      <View
        style={[
          styles.safeContainer,
          {
            paddingTop: insets.top + SPACING.sm,
            paddingBottom: Math.max(insets.bottom, SPACING.lg) + SPACING.md,
          },
        ]}
      >
        {/* Top bar */}
        <View style={styles.topRow}>
          <IconCircleButton
            size={46}
            variant="glass"
            accessibilityLabel="Go back"
            onPress={() => router.back()}
            icon={<ArrowLeft size={20} strokeWidth={1.9} color={controlIconColor} />}
            style={
              isButterScreen
                ? {
                    backgroundColor: 'rgba(23,22,20,0.08)',
                    borderColor: 'rgba(23,22,20,0.16)',
                  }
                : undefined
            }
          />
          <Caption tone={dimTone} weight="semibold">
            {dish.timesMade} {dish.timesMade === 1 ? 'cook' : 'cooks'}
          </Caption>
        </View>

        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.headerBlock}>
            <TheStill
              variant="circle"
              source={dish.photoUrl}
              dishName={dish.name}
              style={styles.dishPhoto}
            />
            <Display tone={textTone}>{dish.name}</Display>
            <Body tone={dimTone}>
              {hasMultipleVersions
                ? 'Past cooks and version diffs side by side. Nothing old is ever overwritten.'
                : 'One version saved so far. Leave feedback after dinner to start v2.'}
            </Body>
          </View>

          {/* Real logged cooks */}
          <View style={styles.section}>
            <Heading tone={textTone}>Logged cooks</Heading>
            {cooks.length === 0 ? (
              <Body tone={dimTone}>
                No logged cooks yet. Hit Leave feedback after dinner to record one.
              </Body>
            ) : (
              cooks.map((cook) => {
                const verTag = versionNumberForId(cook.versionId);
                return (
                  <View key={cook.id} style={styles.cookRow}>
                    <View style={styles.cookMetaRow}>
                      <Caption tone={textTone} weight="semibold">
                        {`${formatShortDate(cook.cookedAt)}${verTag ? ` · ${verTag}` : ''}`}
                      </Caption>
                      <Caption tone={dimTone}>{formatEaters(cook.eaterIds)}</Caption>
                    </View>
                    {cook.feedback ? (
                      <Body tone={dimTone}>{`"${cook.feedback}"`}</Body>
                    ) : (
                      <Caption tone={dimTone}>No note left for this cook.</Caption>
                    )}
                  </View>
                );
              })
            )}
          </View>

          {hasMultipleVersions ? (
            <>
              {/* Version selectors */}
              <View style={styles.section}>
                <Heading tone={textTone}>Compare versions</Heading>
                <View style={styles.columnsRow}>
                  <View style={styles.col}>
                    <Pressable
                      onPress={() => setLeftIdx((i) => (i + 1) % versions.length)}
                      accessibilityRole="button"
                      accessibilityLabel={`Left version: v${leftVersion.number}. Tap to switch.`}
                      style={styles.versionHeaderBtn}
                    >
                      <Heading tone={textTone}>v{leftVersion.number}</Heading>
                      <Caption tone={dimTone}>
                        {formatShortDate(leftVersion.createdAt)}
                      </Caption>
                    </Pressable>
                    <Caption tone={dimTone}>
                      {leftVersion.minutes} min · Serves {leftVersion.servings}
                    </Caption>
                    {leftVersion.reason ? (
                      <Caption tone={dimTone}>{leftVersion.reason}</Caption>
                    ) : null}
                  </View>

                  <View style={styles.col}>
                    <Pressable
                      onPress={() => setRightIdx((i) => (i + 1) % versions.length)}
                      accessibilityRole="button"
                      accessibilityLabel={`Right version: v${rightVersion.number}. Tap to switch.`}
                      style={styles.versionHeaderBtn}
                    >
                      <Heading tone={isButterScreen ? 'onButter' : 'butter'}>
                        v{rightVersion.number}
                      </Heading>
                      <Caption tone={dimTone}>
                        {formatShortDate(rightVersion.createdAt)}
                      </Caption>
                    </Pressable>
                    <Caption
                      tone={
                        minutesChanged
                          ? isButterScreen
                            ? 'onButter'
                            : 'butter'
                          : dimTone
                      }
                      weight={minutesChanged ? 'semibold' : 'regular'}
                    >
                      {rightVersion.minutes} min · Serves {rightVersion.servings}
                    </Caption>
                    {rightVersion.reason ? (
                      <Caption tone={dimTone}>{rightVersion.reason}</Caption>
                    ) : null}
                  </View>
                </View>
              </View>

              {/* Ingredients diff */}
              <View style={styles.section}>
                <Heading tone={textTone}>Ingredients</Heading>
                {rightVersion.ingredients.map((rightIng) => {
                  const leftIng = leftVersion.ingredients.find((i) => i.id === rightIng.id);
                  const changed =
                    !leftIng ||
                    leftIng.quantity !== rightIng.quantity ||
                    leftIng.unit !== rightIng.unit;

                  return (
                    <View key={rightIng.id} style={styles.compareBlock}>
                      <Caption tone={dimTone}>{rightIng.name}</Caption>
                      <View style={styles.columnsRow}>
                        <View style={styles.col}>
                          <Text
                            allowFontScaling
                            style={[
                              styles.amountText,
                              {
                                color: isButterScreen
                                  ? changed
                                    ? 'rgba(23,22,20,0.58)'
                                    : BRAND_COLORS.black
                                  : changed
                                    ? colors.previousAmount
                                    : colors.textPrimary,
                                textDecorationLine: changed ? 'line-through' : 'none',
                              },
                            ]}
                          >
                            {leftIng ? formatAmount(leftIng.quantity, leftIng.unit) : '—'}
                          </Text>
                        </View>
                        <View style={styles.col}>
                          <Text
                            allowFontScaling
                            style={[
                              styles.amountText,
                              {
                                color: isButterScreen
                                  ? BRAND_COLORS.black
                                  : changed
                                    ? colors.changedAmount
                                    : colors.textPrimary,
                                fontFamily: changed ? FONT_FAMILY.semibold : FONT_FAMILY.regular,
                              },
                            ]}
                          >
                            {formatAmount(rightIng.quantity, rightIng.unit)}
                          </Text>
                        </View>
                      </View>
                    </View>
                  );
                })}
              </View>

              {/* Timing / step diff */}
              <View style={styles.section}>
                <Heading tone={textTone}>Steps and timing</Heading>
                {rightVersion.steps.map((rightStep, index) => {
                  const leftStep = leftVersion.steps.find((s) => s.id === rightStep.id);
                  const timerChanged = leftStep?.timerSeconds !== rightStep.timerSeconds;
                  const textChanged = leftStep?.text !== rightStep.text;

                  return (
                    <View key={rightStep.id} style={styles.compareBlock}>
                      <Caption tone={dimTone}>Step {index + 1}</Caption>
                      <View style={styles.columnsRow}>
                        <View style={styles.col}>
                          <Caption tone={textChanged ? dimTone : textTone}>
                            {leftStep?.text ?? '—'}
                          </Caption>
                          {leftStep?.timerSeconds ? (
                            <Caption
                              tone={dimTone}
                              style={timerChanged ? styles.strike : undefined}
                            >
                              {formatMinutes(leftStep.timerSeconds)}
                            </Caption>
                          ) : null}
                        </View>
                        <View style={styles.col}>
                          <Caption
                            tone={
                              textChanged
                                ? isButterScreen
                                  ? 'onButter'
                                  : 'butter'
                                : textTone
                            }
                          >
                            {rightStep.text}
                          </Caption>
                          {rightStep.timerSeconds ? (
                            <Caption
                              tone={
                                timerChanged
                                  ? isButterScreen
                                    ? 'onButter'
                                    : 'butter'
                                  : dimTone
                              }
                              weight={timerChanged ? 'semibold' : 'regular'}
                            >
                              {formatMinutes(rightStep.timerSeconds)}
                            </Caption>
                          ) : null}
                        </View>
                      </View>
                    </View>
                  );
                })}
              </View>
            </>
          ) : null}
        </ScrollView>

        <View style={styles.footer}>
          <PrimaryButton
            label="Leave feedback"
            variant={isButterScreen ? 'main' : 'photo'}
            onPress={() =>
              router.push(
                `/after-dinner/cook-${dish.id}-${Date.now()}?dishId=${encodeURIComponent(dish.id)}` as Href
              )
            }
          />
        </View>
      </View>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  safeContainer: {
    flex: 1,
    justifyContent: 'space-between',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.controlMargin,
    minHeight: SIZES.minTouchTarget,
  },
  scrollContent: {
    paddingHorizontal: SPACING.textMargin,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xxxl,
    gap: SPACING.xxl,
  },
  headerBlock: {
    gap: SPACING.sm,
  },
  dishPhoto: {
    width: 84,
    height: 84,
    borderRadius: 42,
    marginBottom: SPACING.xs,
  },
  section: {
    gap: SPACING.md,
  },
  cookRow: {
    gap: 2,
    paddingVertical: SPACING.xs,
  },
  cookMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  columnsRow: {
    flexDirection: 'row',
    gap: SPACING.lg,
  },
  col: {
    flex: 1,
    gap: 2,
  },
  versionHeaderBtn: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
  },
  compareBlock: {
    gap: 4,
  },
  amountText: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 24,
    fontVariant: ['tabular-nums'],
  },
  strike: {
    textDecorationLine: 'line-through',
  },
  footer: {
    flexDirection: 'row',
    paddingHorizontal: SPACING.controlMargin,
    paddingTop: SPACING.sm,
  },
});
