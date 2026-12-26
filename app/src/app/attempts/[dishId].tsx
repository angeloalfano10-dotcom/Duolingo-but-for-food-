import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Body,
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
import {
  formatAmount,
  formatMinutes,
  formatShortDate,
  getDishById,
  getVersionsForDish,
  StateView,
  type ScreenLoadState,
} from '@/screens/next-book';

/**
 * S8 Attempts side-by-side comparison route (`/attempts/[dishId]`).
 * Compares two versions/cook attempts side by side and highlights what changed in butter.
 * Zero cards, divider lines, badges, or boxes around text.
 */
export default function AttemptsComparisonRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useDinnerTheme();
  const { dishId } = useLocalSearchParams<{ dishId?: string }>();
  const resolvedDishId = (Array.isArray(dishId) ? dishId[0] : dishId) ?? 'dish-roast-chicken';

  const dish = useMemo(() => getDishById(resolvedDishId), [resolvedDishId]);
  const versions = useMemo(() => getVersionsForDish(dish.id), [dish.id]);

  const [loadState, setLoadState] = useState<ScreenLoadState>('ready');
  const [leftIdx, setLeftIdx] = useState(0);
  const [rightIdx, setRightIdx] = useState(Math.max(0, versions.length - 1));

  const leftVersion = versions[leftIdx] ?? versions[0];
  const rightVersion = versions[rightIdx] ?? versions[versions.length - 1] ?? leftVersion;

  if (loadState === 'loading') {
    return (
      <DinnerBackdrop preset={dish.preset} tintHex={dish.dominantHex}>
        <View style={[styles.flex, { paddingTop: insets.top + SPACING.lg }]}>
          <StateView state="loading" title="Loading attempts…" message="Pulling up both versions." />
        </View>
      </DinnerBackdrop>
    );
  }

  if (loadState === 'error') {
    return (
      <DinnerBackdrop preset={dish.preset} tintHex={dish.dominantHex}>
        <View style={[styles.flex, { paddingTop: insets.top + SPACING.lg }]}>
          <StateView
            state="error"
            title="Couldn’t load attempts"
            message="Try again in a moment."
            actionLabel="Try again"
            onAction={() => setLoadState('ready')}
          />
        </View>
      </DinnerBackdrop>
    );
  }

  if (!leftVersion || !rightVersion) {
    return (
      <DinnerBackdrop preset={dish.preset} tintHex={dish.dominantHex}>
        <View style={[styles.flex, { paddingTop: insets.top + SPACING.lg }]}>
          <StateView
            state="empty"
            title="No attempts yet"
            message="Cook this once and we’ll keep every tweak."
            actionLabel="Back to cookbook"
            onAction={() => router.back()}
          />
        </View>
      </DinnerBackdrop>
    );
  }

  const hasMultipleVersions = versions.length > 1;
  const minutesChanged = leftVersion.minutes !== rightVersion.minutes;

  return (
    <DinnerBackdrop preset={dish.preset} tintHex={dish.dominantHex} photoSource={dish.photoUrl}>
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
            icon={<ArrowLeft size={20} strokeWidth={1.9} color={colors.textPrimary} />}
          />
          <Caption tone="secondary">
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
              dominantHex={dish.dominantHex}
              style={styles.dishPhoto}
            />
            <Display>{dish.name}</Display>
            <Body tone="secondary">
              {hasMultipleVersions
                ? 'Side-by-side tweaks across versions. Nothing old is ever overwritten.'
                : 'One version saved so far. Give feedback after dinner to start v2.'}
            </Body>
          </View>

          {!hasMultipleVersions ? (
            <View style={styles.singleVersion}>
              <Heading>v{leftVersion.number} · {formatShortDate(leftVersion.createdAt)}</Heading>
              <Caption tone="secondary">{leftVersion.minutes} min · Serves {leftVersion.servings}</Caption>
              {leftVersion.ingredients.map((ing) => (
                <View key={ing.id} style={styles.singleIngRow}>
                  <Body>{ing.name}</Body>
                  <Body tone="secondary" tabular>
                    {formatAmount(ing.quantity, ing.unit)}
                  </Body>
                </View>
              ))}
            </View>
          ) : (
            <>
              {/* Version selectors */}
              <View style={styles.columnsRow}>
                <View style={styles.col}>
                  <Pressable
                    onPress={() => setLeftIdx((i) => (i + 1) % versions.length)}
                    accessibilityRole="button"
                    accessibilityLabel={`Left attempt: version ${leftVersion.number}. Tap to switch.`}
                    style={styles.versionHeaderBtn}
                  >
                    <Heading>v{leftVersion.number}</Heading>
                    <Caption tone="secondary">{formatShortDate(leftVersion.createdAt)}</Caption>
                  </Pressable>
                  <Caption tone="secondary">
                    {leftVersion.minutes} min · Serves {leftVersion.servings}
                  </Caption>
                  {leftVersion.reason ? (
                    <Caption tone="secondary">“{leftVersion.reason}”</Caption>
                  ) : null}
                </View>

                <View style={styles.col}>
                  <Pressable
                    onPress={() => setRightIdx((i) => (i + 1) % versions.length)}
                    accessibilityRole="button"
                    accessibilityLabel={`Right attempt: version ${rightVersion.number}. Tap to switch.`}
                    style={styles.versionHeaderBtn}
                  >
                    <Heading tone="butter">v{rightVersion.number}</Heading>
                    <Caption tone="secondary">{formatShortDate(rightVersion.createdAt)}</Caption>
                  </Pressable>
                  <Caption tone={minutesChanged ? 'butter' : 'secondary'}>
                    {rightVersion.minutes} min · Serves {rightVersion.servings}
                  </Caption>
                  {rightVersion.reason ? (
                    <Caption tone="secondary">“{rightVersion.reason}”</Caption>
                  ) : null}
                </View>
              </View>

              {/* Ingredients diff */}
              <View style={styles.section}>
                <Heading>Ingredients</Heading>
                {rightVersion.ingredients.map((rightIng) => {
                  const leftIng = leftVersion.ingredients.find((i) => i.id === rightIng.id);
                  const changed =
                    !leftIng ||
                    leftIng.quantity !== rightIng.quantity ||
                    leftIng.unit !== rightIng.unit;

                  return (
                    <View key={rightIng.id} style={styles.compareBlock}>
                      <Caption tone="secondary">{rightIng.name}</Caption>
                      <View style={styles.columnsRow}>
                        <View style={styles.col}>
                          <Text
                            allowFontScaling
                            style={[
                              styles.amountText,
                              {
                                color: changed ? colors.previousAmount : colors.textPrimary,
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
                                color: changed ? colors.changedAmount : colors.textPrimary,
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
                <Heading>Steps and timing</Heading>
                {rightVersion.steps.map((rightStep, index) => {
                  const leftStep = leftVersion.steps.find((s) => s.id === rightStep.id);
                  const timerChanged = leftStep?.timerSeconds !== rightStep.timerSeconds;
                  const textChanged = leftStep?.text !== rightStep.text;

                  return (
                    <View key={rightStep.id} style={styles.compareBlock}>
                      <Caption tone="secondary">Step {index + 1}</Caption>
                      <View style={styles.columnsRow}>
                        <View style={styles.col}>
                          <Caption tone={textChanged ? 'secondary' : 'primary'}>
                            {leftStep?.text ?? '—'}
                          </Caption>
                          {leftStep?.timerSeconds ? (
                            <Caption
                              tone="secondary"
                              style={timerChanged ? styles.strike : undefined}
                            >
                              {formatMinutes(leftStep.timerSeconds)}
                            </Caption>
                          ) : null}
                        </View>
                        <View style={styles.col}>
                          <Caption tone={textChanged ? 'butter' : 'primary'}>
                            {rightStep.text}
                          </Caption>
                          {rightStep.timerSeconds ? (
                            <Caption
                              tone={timerChanged ? 'butter' : 'secondary'}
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
          )}
        </ScrollView>

        <View style={styles.footer}>
          <PrimaryButton
            label="Leave feedback"
            onPress={() => router.push('/after-dinner/cook-dec-20')}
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
  section: {
    gap: SPACING.md,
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
  singleVersion: {
    gap: SPACING.sm,
  },
  singleIngRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: SIZES.minTouchTarget,
  },
  footer: {
    flexDirection: 'row',
    paddingHorizontal: SPACING.controlMargin,
    paddingTop: SPACING.sm,
  },
});
