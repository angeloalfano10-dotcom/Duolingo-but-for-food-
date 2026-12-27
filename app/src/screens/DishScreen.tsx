import React, { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  History,
  ShoppingBag,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ALLERGEN_LABELS,
  convertIngredientToSystem,
  formatAmount,
  getScaleWarning,
  scaleQuantity,
  useButterthumb,
  type AllergenAlert,
  type Id,
  type Ingredient,
  type UnitSystem,
  type Version,
} from '@/core';
import {
  AllergenBanner,
  Body,
  BRAND_COLORS,
  Caption,
  DinnerBackdrop,
  DishlistPill,
  Display,
  Heading,
  IconCircleButton,
  InsightNote,
  ListRow,
  PrimaryButton,
  ScalingStepper,
  SIZES,
  SPACING,
  TheStill,
  useDinnerTheme,
} from '@/ui';
import { StateView } from './tonight-dish/StateView';
import type { ScreenViewState } from './tonight-dish/types';

export interface DishScreenProps {
  dishId?: Id;
  initialViewState?: ScreenViewState;
}

function formatShortDate(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function formatAllergenMessage(alerts: AllergenAlert[]): string {
  const first = alerts[0];
  if (!first) return '';
  const names = first.personNames.join(' and ');
  const label = ALLERGEN_LABELS[first.allergen as keyof typeof ALLERGEN_LABELS] ?? first.allergen;
  const suffix =
    alerts.length > 1
      ? ` Also contains ${alerts.slice(1).map((a) => a.ingredientName).join(', ')}.`
      : '';
  return `${names} has a ${label.toLowerCase()} allergy. This uses ${first.ingredientName}.${suffix}`;
}

function formatScaledIngredient(
  ingredient: Ingredient,
  scaleFactor: number,
  unitSystem: UnitSystem
): { amount: string; scaled: Ingredient } {
  const scaledQty = scaleQuantity(ingredient.quantity, scaleFactor, ingredient.unit);
  const scaled: Ingredient = { ...ingredient, quantity: scaledQty };
  const converted = convertIngredientToSystem(scaled, unitSystem);
  return {
    amount: formatAmount(converted.quantity, converted.unit),
    scaled: converted,
  };
}

function formatPreviousAmount(
  current: Ingredient,
  previous: Version | undefined,
  scaleFactor: number,
  unitSystem: UnitSystem
): string | undefined {
  if (!previous) return undefined;
  const prevIng = previous.ingredients.find((item) => item.id === current.id);
  if (!prevIng) return undefined;
  if (prevIng.quantity === current.quantity && prevIng.unit === current.unit) {
    return undefined;
  }
  const { amount: currAmt } = formatScaledIngredient(current, scaleFactor, unitSystem);
  const { amount: prevAmt } = formatScaledIngredient(prevIng, scaleFactor, unitSystem);
  if (prevAmt && prevAmt !== currAmt) return prevAmt;
  return undefined;
}

export function DishScreen({
  dishId,
  initialViewState = 'ready',
}: DishScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useDinnerTheme();
  const {
    dishes,
    dishlists,
    sessions,
    kitchenProfile,
    getDishById,
    getVersionsForDish,
    getCooksForDish,
    getAllergensForDish,
    toggleDishInDishlist,
    addIngredientsToList,
    updateKitchenProfile,
    deleteDish,
  } = useButterthumb();

  const [viewState, setViewState] = useState<ScreenViewState>(initialViewState);
  const [scale, setScale] = useState<number>(() => sessions.find(s => s.dishId === dishId && s.versionId === getDishById(dishId)?.currentVersionId)?.scale ?? 1);
  const [unitSystem, setUnitSystem] = useState<UnitSystem>(kitchenProfile.defaultUnitSystem);
  const [expandedWhySteps, setExpandedWhySteps] = useState<Record<string, boolean>>({});
  const [listAdded, setListAdded] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const dish = useMemo(() => {
    if (dishId) return getDishById(dishId);
    return dishes[0];
  }, [dishId, dishes, getDishById]);

  const versions = useMemo(
    () => (dish ? getVersionsForDish(dish.id) : []),
    [dish, getVersionsForDish]
  );

  const current = useMemo(() => {
    if (!dish) return undefined;
    return versions.find((v) => v.id === dish.currentVersionId) ?? versions[0];
  }, [dish, versions]);

  const previous = useMemo(() => {
    if (!current) return undefined;
    const idx = versions.findIndex((v) => v.id === current.id);
    return idx >= 0 ? versions[idx + 1] : undefined;
  }, [current, versions]);

  const cooks = useMemo(
    () => (dish ? getCooksForDish(dish.id) : []),
    [dish, getCooksForDish]
  );

  const allergens = useMemo(
    () => (dish ? getAllergensForDish(dish.id) : []),
    [dish, getAllergensForDish]
  );

  const scaleWarning = useMemo(
    () => (dish ? getScaleWarning(scale, dish) : null),
    [dish, scale]
  );

  if (viewState === 'loading') {
    return <StateView state="loading" title="Opening recipe…" />;
  }

  if (viewState === 'empty' || !dish || !current) {
    return (
      <StateView
        state="empty"
        title="Couldn't find that dish"
        message="It might have been removed from your cookbook."
        actionLabel="Back to Tonight"
        onAction={() => router.replace('/')}
      />
    );
  }

  if (viewState === 'error') {
    return (
      <StateView
        state="error"
        title="Couldn't load the recipe"
        message="Give it another go in a moment."
        actionLabel="Try again"
        onAction={() => setViewState('ready')}
        secondaryLabel="Go back"
        onSecondaryAction={() => router.back()}
      />
    );
  }

  const hasPhoto = Boolean(dish.photoUrl);
  const isOffline = viewState === 'offline';
  const isButterScreen = !hasPhoto;
  const textTone = isButterScreen ? 'onButter' : 'primary';
  const dimTone = isButterScreen ? 'onButter' : 'secondary';
  const controlIconColor = isButterScreen ? BRAND_COLORS.black : BRAND_COLORS.white;
  const scaledServings = Math.max(1, Math.round(current.servings * scale));

  const lastMadeLabel = formatShortDate(dish.lastMadeAt);
  const versionSummary =
    dish.timesMade > 0
      ? `Version ${current.number} · evolved from ${dish.timesMade} ${dish.timesMade === 1 ? 'cook' : 'cooks'}${lastMadeLabel ? ` · last ${lastMadeLabel}` : ''}`
      : `Version ${current.number} · ready for your first cook`;

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  const openCook = () => {
    router.push({
      pathname: '/cook/[id]',
      params: { id: dish.id, scale: String(scale) },
    } as Href);
  };

  const openHistory = () => {
    router.push({ pathname: '/dish/[id]/history', params: { id: dish.id } } as Href);
  };

  const openAttempts = () => {
    router.push({ pathname: '/attempts/[dishId]', params: { dishId: dish.id } } as Href);
  };

  const openQuickLog = () => {
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    const cookId = `cook-${dish.id}-${Date.now()}`;
    router.push(
      `/after-dinner/${cookId}?dishId=${encodeURIComponent(dish.id)}` as Href
    );
  };

  const handleConfirmRemove = () => {
    if (Platform.OS !== 'web') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    }
    deleteDish(dish.id);
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  const handleChangeUnitSystem = (next: UnitSystem) => {
    setUnitSystem(next);
    updateKitchenProfile({ defaultUnitSystem: next });
  };

  const handleAddToList = () => {
    if (Platform.OS !== 'web') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
    addIngredientsToList(dish.id, scale);
    setListAdded(true);
    setTimeout(() => setListAdded(false), 2600);
  };

  const toggleWhy = (stepId: string) => {
    setExpandedWhySteps((prev) => ({ ...prev, [stepId]: !prev[stepId] }));
  };

  return (
    <DinnerBackdrop
      photoSource={dish.photoUrl}
      noPhoto={isButterScreen}
    >
      <View style={styles.root}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={{
            paddingBottom: Math.max(insets.bottom, 16) + SIZES.mainButtonHeight + SPACING.xxxl,
          }}
          showsVerticalScrollIndicator={false}
        >
          {hasPhoto ? (
            <View style={styles.heroWrap}>
              <TheStill
                variant="full"
                source={dish.photoUrl}
                dishName={dish.name}
                topScrim
                style={styles.heroStill}
              />
              <LinearGradient
                pointerEvents="none"
                colors={['rgba(23,22,20,0)', 'rgba(23,22,20,0.72)', 'rgba(23,22,20,0.94)']}
                locations={[0.42, 0.82, 1]}
                style={StyleSheet.absoluteFill}
              />
            </View>
          ) : (
            <View style={{ height: insets.top + SPACING.huge + SPACING.lg }} />
          )}

          <View style={styles.content}>
            {isOffline ? (
              <Caption tone={dimTone}>
                You're offline. Showing your saved version.
              </Caption>
            ) : null}

            {/* Prominent Table Allergen Banner */}
            {allergens.length > 0 ? (
              <AllergenBanner
                title="Allergy heads up"
                message={formatAllergenMessage(allergens)}
                onSwap={() => router.push('/table' as Href)}
                swapLabel="Edit table"
              />
            ) : null}

            <View style={styles.headerBlock}>
              <Display tone={textTone} style={styles.title} accessibilityRole="header">
                {dish.name}
              </Display>
              {dish.description ? (
                <Body tone={dimTone}>{dish.description}</Body>
              ) : null}
              <Caption tone={dimTone} weight="semibold">
                {`${versionSummary} · ${current.minutes} min`}
              </Caption>
              {current.reason && current.number > 1 ? (
                <Body tone={dimTone} style={styles.reasonLine}>
                  {current.reason}
                </Body>
              ) : null}
            </View>

            {/* Dishlists — live tap toggle pills */}
            <View style={styles.sectionBlock}>
              <Caption tone={dimTone} weight="semibold">
                Dishlists
              </Caption>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.dishlistRow}
              >
                {dishlists.map((list) => {
                  const selected = dish.dishlistIds.includes(list.id);
                  return (
                    <DishlistPill
                      key={list.id}
                      label={list.name}
                      selected={selected}
                      onPress={() => toggleDishInDishlist(dish.id, list.id)}
                      style={
                        isButterScreen && !selected
                          ? {
                              backgroundColor: 'rgba(23,22,20,0.08)',
                              borderColor: 'rgba(23,22,20,0.16)',
                            }
                          : undefined
                      }
                    />
                  );
                })}
              </ScrollView>
            </View>

            {/* Live portion scaling + unit conversion */}
            <View style={styles.sectionBlock}>
              <ScalingStepper
                servings={scaledServings}
                onChangeServings={next => setScale(next / Math.max(1, current.servings))}
                scale={scale}
                onChangeScale={(nextScale) => setScale(nextScale)}
                unitSystem={unitSystem}
                onChangeUnitSystem={handleChangeUnitSystem}
              />

              {scaleWarning ? (
                <InsightNote
                  label="Scaling note"
                  text={scaleWarning}
                  tone={isButterScreen ? 'subtle' : 'butter'}
                />
              ) : null}
            </View>

            {/* Ingredients with butter diffs and scaled amounts */}
            <View style={styles.sectionBlock}>
              <View style={styles.ingredientsHeader}>
                <Heading tone={textTone}>Ingredients</Heading>
                <Pressable
                  disabled={listAdded}
                  onPress={handleAddToList}
                  accessibilityRole="button"
                  accessibilityLabel={
                    listAdded
                      ? 'Ingredients added to Shopping list'
                      : 'Add scaled ingredients to Shopping list'
                  }
                  style={({ pressed }) => [
                    styles.addListBtn,
                    { opacity: pressed ? 0.68 : 1 },
                  ]}
                >
                  {listAdded ? (
                    <Check size={16} strokeWidth={2.2} color={controlIconColor} />
                  ) : (
                    <ShoppingBag size={16} strokeWidth={1.9} color={controlIconColor} />
                  )}
                  <Caption tone={textTone} weight="semibold">
                    {listAdded ? 'Added to list' : 'Add to list'}
                  </Caption>
                </Pressable>
              </View>

              <View style={styles.ingredientsList}>
                {current.ingredients.map((ingredient) => {
                  const { amount } = formatScaledIngredient(ingredient, scale, unitSystem);
                  const previousAmount = formatPreviousAmount(
                    ingredient,
                    previous,
                    scale,
                    unitSystem
                  );
                  return (
                    <ListRow
                      key={ingredient.id}
                      variant="ingredient"
                      label={ingredient.name}
                      amount={amount}
                      previousAmount={previousAmount}
                      note={ingredient.estimated ? 'Rough estimate' : undefined}
                      style={styles.ingredientRow}
                    />
                  );
                })}
              </View>
            </View>

            {/* Steps with toggleable contextual "Why" notes */}
            <View style={styles.sectionBlock}>
              <Heading tone={textTone}>Method</Heading>
              <View style={styles.stepsList}>
                {current.steps.map((step, index) => {
                  const whyOpen = Boolean(expandedWhySteps[step.id]);
                  const hasWhy = Boolean(step.why);
                  return (
                    <View key={step.id} style={styles.stepBlock}>
                      <Caption tone={dimTone} weight="semibold">
                        {`Step ${index + 1}${step.timerSeconds ? ` · ${Math.max(1, Math.round(step.timerSeconds / 60))} min` : ''}`}
                      </Caption>
                      <Body tone={textTone}>{step.text}</Body>

                      {step.lookFor ? (
                        <Caption tone={dimTone}>{`Look for: ${step.lookFor}`}</Caption>
                      ) : null}

                      {step.safetyNote ? (
                        <Caption tone={dimTone} weight="semibold">
                          {step.safetyNote}
                        </Caption>
                      ) : null}

                      {hasWhy ? (
                        <Pressable
                          onPress={() => toggleWhy(step.id)}
                          accessibilityRole="button"
                          accessibilityState={{ expanded: whyOpen }}
                          accessibilityLabel={
                            whyOpen ? 'Hide why this step works' : 'Show why this step works'
                          }
                          style={({ pressed }) => [
                            styles.whyToggle,
                            { opacity: pressed ? 0.65 : 1 },
                          ]}
                        >
                          <Caption tone={textTone} weight="semibold">
                            {whyOpen ? 'Hide why' : 'Why this works'}
                          </Caption>
                          {whyOpen ? (
                            <ChevronUp size={16} strokeWidth={2} color={controlIconColor} />
                          ) : (
                            <ChevronDown size={16} strokeWidth={2} color={controlIconColor} />
                          )}
                        </Pressable>
                      ) : null}

                      {hasWhy && whyOpen ? (
                        <InsightNote
                          text={step.why}
                          tone={isButterScreen ? 'subtle' : 'butter'}
                        />
                      ) : null}
                    </View>
                  );
                })}
              </View>
            </View>

            {/* Version History & Past Attempts links */}
            <View style={styles.linksBlock}>
              <ListRow
                variant="navigation"
                label="I just made this"
                value="Log it"
                subtitle="Jump straight to feedback without stepping through timers"
                onPress={openQuickLog}
                style={styles.navRow}
              />

              <ListRow
                variant="navigation"
                label="Version history"
                value={`v${current.number}`}
                subtitle={
                  versions.length > 1
                    ? `${versions.length} versions saved — restore any time`
                    : 'First version saved'
                }
                onPress={openHistory}
                style={styles.navRow}
              />

              <ListRow
                variant="navigation"
                label="Past attempts"
                value={cooks.length === 1 ? '1 cook' : `${cooks.length} cooks`}
                subtitle="Compare versions, dates, and feedback side by side"
                onPress={openAttempts}
                style={styles.navRow}
              />

              {confirmRemove ? (
                <View style={styles.removeConfirmBlock}>
                  <Body tone={textTone} weight="semibold">
                    {`Remove ${dish.name} from your cookbook?`}
                  </Body>
                  <Caption tone={dimTone}>
                    This clears its saved versions from this device.
                  </Caption>
                  <View style={styles.removeConfirmActions}>
                    <Pressable
                      onPress={() => setConfirmRemove(false)}
                      accessibilityRole="button"
                      accessibilityLabel="Cancel removing dish"
                      style={({ pressed }) => [
                        styles.removeActionBtn,
                        { opacity: pressed ? 0.65 : 1 },
                      ]}
                    >
                      <Caption tone={dimTone} weight="semibold">
                        Keep it
                      </Caption>
                    </Pressable>
                    <Pressable
                      onPress={handleConfirmRemove}
                      accessibilityRole="button"
                      accessibilityLabel={`Confirm remove ${dish.name}`}
                      style={({ pressed }) => [
                        styles.removeActionBtn,
                        { opacity: pressed ? 0.65 : 1 },
                      ]}
                    >
                      <Caption
                        weight="semibold"
                        style={{ color: isButterScreen ? '#7A1C19' : '#FF8A80' }}
                      >
                        Remove dish
                      </Caption>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <Pressable
                  onPress={() => setConfirmRemove(true)}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${dish.name} from cookbook`}
                  style={({ pressed }) => [
                    styles.removeTrigger,
                    { opacity: pressed ? 0.65 : 1 },
                  ]}
                >
                  <Caption tone={dimTone} weight="semibold">
                    Remove dish
                  </Caption>
                </Pressable>
              )}
            </View>
          </View>
        </ScrollView>

        {/* Floating top controls */}
        <View style={[styles.topBar, { paddingTop: insets.top + SPACING.sm }]}>
          <IconCircleButton
            size={44}
            variant="glass"
            accessibilityLabel="Go back"
            onPress={handleBack}
            icon={<ChevronLeft size={22} strokeWidth={2} color={controlIconColor} />}
            style={
              isButterScreen
                ? {
                    backgroundColor: 'rgba(23,22,20,0.08)',
                    borderColor: 'rgba(23,22,20,0.16)',
                  }
                : undefined
            }
          />

          <Pressable
            onPress={openHistory}
            accessibilityRole="button"
            accessibilityLabel="Open version history"
            style={({ pressed }) => [
              styles.historyPill,
              {
                backgroundColor: isButterScreen
                  ? 'rgba(23,22,20,0.08)'
                  : isDark
                    ? 'rgba(23,22,20,0.42)'
                    : 'rgba(255,255,255,0.58)',
                borderColor: isButterScreen ? 'rgba(23,22,20,0.16)' : colors.glassBorder,
                opacity: pressed ? 0.72 : 1,
              },
            ]}
          >
            <History size={16} strokeWidth={1.9} color={controlIconColor} />
            <Caption
              tone={isButterScreen ? 'onButter' : 'onPhoto'}
              weight="semibold"
              allowFontScaling={false}
            >
              {`v${current.number}`}
            </Caption>
          </Pressable>
        </View>

        {/* Pinned single 60pt main button */}
        <View
          style={[
            styles.bottomBar,
            { paddingBottom: Math.max(insets.bottom, 14) + SPACING.xs },
          ]}
        >
          <PrimaryButton
            label={sessions.some(s => s.versionId === current.id && s.scale === scale) ? 'Resume cooking' : 'Start cooking'}
            variant={isButterScreen ? 'main' : 'photo'}
            onPress={openCook}
          />
        </View>
      </View>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  heroWrap: {
    height: 340,
    width: '100%',
    position: 'relative',
  },
  heroStill: {
    height: '100%',
    borderRadius: 0,
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: SPACING.controlMargin,
    right: SPACING.controlMargin,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  historyPill: {
    minHeight: SIZES.minTouchTarget,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs + 2,
    paddingHorizontal: SPACING.lg,
  },
  content: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.xxl,
  },
  headerBlock: {
    gap: SPACING.xs + 2,
  },
  title: {
    fontSize: 44,
    lineHeight: 47,
    letterSpacing: -1.32,
  },
  reasonLine: {
    fontSize: 17,
    lineHeight: 24,
  },
  sectionBlock: {
    gap: SPACING.md,
  },
  dishlistRow: {
    gap: SPACING.sm,
    paddingVertical: 2,
  },
  ingredientsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  addListBtn: {
    minHeight: SIZES.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs + 2,
    paddingHorizontal: SPACING.xs,
  },
  ingredientsList: {
    gap: 2,
  },
  ingredientRow: {
    paddingVertical: SPACING.sm,
    minHeight: SIZES.minTouchTarget,
  },
  stepsList: {
    gap: SPACING.xl,
  },
  stepBlock: {
    gap: SPACING.xs + 2,
  },
  whyToggle: {
    minHeight: SIZES.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    alignSelf: 'flex-start',
  },
  linksBlock: {
    gap: SPACING.xs,
  },
  navRow: {
    minHeight: SIZES.minTouchTarget + 8,
  },
  removeTrigger: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    marginTop: SPACING.xs,
  },
  removeConfirmBlock: {
    gap: SPACING.xs,
    paddingVertical: SPACING.sm,
  },
  removeConfirmActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xl,
  },
  removeActionBtn: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
  },
  bottomBar: {
    position: 'absolute',
    left: SPACING.controlMargin,
    right: SPACING.controlMargin,
    bottom: 0,
    flexDirection: 'row',
  },
});
