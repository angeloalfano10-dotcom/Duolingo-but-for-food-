import React, { useMemo, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useRouter, type Href } from 'expo-router';
import * as Haptics from 'expo-haptics';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  History,
  Pencil,
  ShoppingBag,
  Utensils,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ALLERGEN_LABELS,
  convertIngredientToSystem,
  formatAmount,
  getScaleWarning,
  scaleQuantity,
  useButterthumb,
  useDishDetails,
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
  Plate,
  PrimaryButton,
  ScalingStepper,
  SIZES,
  SPACING,
  useDinnerTheme,
} from '@/ui';
import { StateView } from './tonight-dish/StateView';
import type { ScreenViewState } from './tonight-dish/types';

export interface DishScreenProps {
  dishId?: Id;
  initialViewState?: ScreenViewState;
}

function formatAllergenMessage(alerts: AllergenAlert[]): string {
  const first = alerts[0];
  if (!first) return '';
  const names = first.personNames.join(' and ');
  const label = ALLERGEN_LABELS[first.allergen as keyof typeof ALLERGEN_LABELS] ?? first.allergen;
  const suffix =
    alerts.length > 1
      ? ` Also contains ${alerts.slice(1).map((item) => item.ingredientName).join(', ')}.`
      : '';
  return `${names} has a ${label.toLowerCase()} allergy. This uses ${first.ingredientName}.${suffix}`;
}

function formatScaledIngredient(
  ingredient: Ingredient,
  scaleFactor: number,
  unitSystem: UnitSystem,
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
  unitSystem: UnitSystem,
): string | undefined {
  if (!previous) return undefined;
  const prevIng = previous.ingredients.find((item) => item.id === current.id);
  if (!prevIng) return undefined;
  if (prevIng.quantity === current.quantity && prevIng.unit === current.unit) return undefined;
  const { amount: currAmt } = formatScaledIngredient(current, scaleFactor, unitSystem);
  const { amount: prevAmt } = formatScaledIngredient(prevIng, scaleFactor, unitSystem);
  if (prevAmt && prevAmt !== currAmt) return prevAmt;
  return undefined;
}

/**
 * Recipe page restored from 1.2: a large circular plate on the table, tight title,
 * plain ingredient rows and numbered steps — carrying every release feature.
 */
export function DishScreen({
  dishId,
  initialViewState = 'ready',
}: DishScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { colors } = useDinnerTheme();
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
  } = useButterthumb();

  const [viewState, setViewState] = useState<ScreenViewState>(initialViewState);
  const [scale, setScale] = useState<number>(
    () => sessions.find((entry) => entry.dishId === dishId && entry.versionId === getDishById(dishId)?.currentVersionId)?.scale ?? 1,
  );
  const [unitSystem, setUnitSystem] = useState<UnitSystem>(kitchenProfile.defaultUnitSystem);
  const [expandedWhySteps, setExpandedWhySteps] = useState<Record<string, boolean>>({});
  const [listAdded, setListAdded] = useState(false);
  const detailStatus = useDishDetails(dishId ?? dishes[0]?.id);

  const dish = useMemo(() => {
    if (dishId) return getDishById(dishId);
    return dishes[0];
  }, [dishId, dishes, getDishById]);

  const versions = useMemo(
    () => (dish ? getVersionsForDish(dish.id) : []),
    [dish, getVersionsForDish],
  );

  const current = useMemo(() => {
    if (!dish) return undefined;
    return versions.find((version) => version.id === dish.currentVersionId) ?? versions[0];
  }, [dish, versions]);

  const previous = useMemo(() => {
    if (!current) return undefined;
    const index = versions.findIndex((version) => version.id === current.id);
    return index >= 0 ? versions[index + 1] : undefined;
  }, [current, versions]);

  const cooks = useMemo(
    () => (dish ? getCooksForDish(dish.id) : []),
    [dish, getCooksForDish],
  );

  const allergens = useMemo(
    () => (dish ? getAllergensForDish(dish.id) : []),
    [dish, getAllergensForDish],
  );

  const scaleWarning = useMemo(
    () => (dish ? getScaleWarning(scale, dish) : null),
    [dish, scale],
  );

  if (viewState === 'loading' || detailStatus === 'loading') {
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

  const isOffline = viewState === 'offline';
  const scaledServings = Math.max(1, Math.round(current.servings * scale));
  const versionSummary =
    dish.timesMade > 0
      ? `Made ${dish.timesMade} ${dish.timesMade === 1 ? 'time' : 'times'}`
      : 'Not made yet';
  const plateSize = Math.min(300, Math.max(210, width - 64));
  const hasResume = sessions.some((entry) => entry.versionId === current.id && Math.abs(entry.scale - scale) < 0.001);

  const handleBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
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

  const openEdit = () => {
    router.push({ pathname: '/dish/[id]/edit', params: { id: dish.id } } as Href);
  };

  const openQuickLog = () => {
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    const cookId = `cook-${dish.id}-${Date.now()}`;
    router.push(`/after-dinner/${cookId}?dishId=${encodeURIComponent(dish.id)}` as Href);
  };

  const handleChangeUnitSystem = (next: UnitSystem) => {
    setUnitSystem(next);
    updateKitchenProfile({ defaultUnitSystem: next });
  };

  const handleAddToList = async () => {
    try {
      await addIngredientsToList(dish.id, scale);
    } catch (error) {
      Alert.alert(
        'Could not add ingredients',
        error instanceof Error && error.message ? error.message : 'Connect to the internet and try again.',
      );
      return;
    }
    if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setListAdded(true);
    setTimeout(() => setListAdded(false), 2600);
  };

  const toggleWhy = (stepId: string) => {
    setExpandedWhySteps((prev) => ({ ...prev, [stepId]: !prev[stepId] }));
  };

  return (
    <DinnerBackdrop>
      <View style={styles.root}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={{
            paddingTop: insets.top + 64,
            paddingBottom: Math.max(insets.bottom, 16) + SIZES.mainButtonHeight + 34,
          }}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.plateStage}>
            <Plate
              dishName={dish.name}
              ingredients={current.ingredients.map((item) => item.name)}
              photoSource={dish.photoUrl ?? null}
              size={plateSize}
            />
          </View>

          <View style={styles.content}>
            {isOffline ? (
              <Caption tone="secondary">
                You&apos;re offline. Showing your saved version.
              </Caption>
            ) : null}

            {allergens.length > 0 ? (
              <AllergenBanner
                title={formatAllergenMessage(allergens)}
                message="Tap to change who's eating."
                onSwap={() => router.push('/table' as Href)}
                swapLabel="Edit table"
              />
            ) : null}

            <View style={styles.headerBlock}>
              <Display style={styles.title} accessibilityRole="header">
                {dish.name}
              </Display>
              {dish.description ? (
                <Body tone="secondary">{dish.description}</Body>
              ) : null}
              <Body tone="secondary" style={styles.metaLine}>
                {`${current.minutes} min, ${versionSummary.toLowerCase()}, for ${scaledServings}. Version ${current.number}.`}
              </Body>
              {current.reason && current.number > 1 ? (
                <Body tone="secondary" style={styles.reasonLine}>
                  {current.reason}
                </Body>
              ) : null}
            </View>

            {dishlists.length > 0 ? (
              <View style={styles.sectionBlock}>
                <Caption tone="secondary" weight="semibold">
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
                        onPress={() => {
                          void toggleDishInDishlist(dish.id, list.id).catch(() =>
                            Alert.alert('Could not update Dishlist', 'Connect to the internet and try again.'),
                          );
                        }}
                      />
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}

            <View style={styles.sectionBlock}>
              <ScalingStepper
                servings={scaledServings}
                onChangeServings={(next) => setScale(next / Math.max(1, current.servings))}
                scale={scale}
                onChangeScale={(nextScale) => setScale(nextScale)}
                unitSystem={unitSystem}
                onChangeUnitSystem={handleChangeUnitSystem}
              />
              {scaleWarning ? (
                <InsightNote label="Scaling note" text={scaleWarning} tone="butter" />
              ) : null}
            </View>

            <View style={styles.sectionBlock}>
              <View style={styles.ingredientsHeader}>
                <Heading style={styles.sectionHeading}>Ingredients</Heading>
                <Pressable
                  disabled={listAdded}
                  onPress={handleAddToList}
                  accessibilityRole="button"
                  accessibilityLabel={
                    listAdded
                      ? 'Ingredients added to Shopping list'
                      : 'Add scaled ingredients to Shopping list'
                  }
                  style={({ pressed }) => [styles.addListBtn, { opacity: pressed ? 0.65 : 1 }]}
                >
                  {listAdded ? (
                    <Check size={17} strokeWidth={2.2} color={colors.textPrimary} />
                  ) : (
                    <ShoppingBag size={17} strokeWidth={1.9} color={colors.textPrimary} />
                  )}
                  <Caption weight="semibold" tone="primary" style={styles.addListLabel}>
                    {listAdded ? 'Added to list' : 'Add to list'}
                  </Caption>
                </Pressable>
              </View>

              <View style={styles.ingredientsList}>
                {current.ingredients.map((ingredient) => {
                  const { amount } = formatScaledIngredient(ingredient, scale, unitSystem);
                  const previousAmount = formatPreviousAmount(ingredient, previous, scale, unitSystem);
                  return (
                    <ListRow
                      key={ingredient.id}
                      variant="ingredient"
                      label={ingredient.name}
                      amount={amount}
                      previousAmount={previousAmount}
                      note={ingredient.estimated ? 'Estimate' : undefined}
                      style={styles.ingredientRow}
                    />
                  );
                })}
              </View>
            </View>

            <View style={styles.sectionBlock}>
              <Heading style={styles.sectionHeading}>How to make it</Heading>
              <View style={styles.stepsList}>
                {current.steps.map((step, index) => {
                  const whyOpen = Boolean(expandedWhySteps[step.id]);
                  const hasWhy = Boolean(step.why);
                  return (
                    <View key={step.id} style={styles.stepBlock}>
                      <Body weight="semibold" style={styles.stepNumber}>
                        {index + 1}
                      </Body>
                      <View style={styles.stepCopy}>
                        <Body>
                          {step.text}
                          {step.timerSeconds ? (
                            <Body weight="semibold">{`  ${Math.max(1, Math.round(step.timerSeconds / 60))} min`}</Body>
                          ) : null}
                        </Body>
                        {step.lookFor ? (
                          <Caption tone="secondary">{`Look for: ${step.lookFor}`}</Caption>
                        ) : null}
                        {step.safetyNote ? (
                          <Caption tone="alarm" weight="semibold">
                            {step.safetyNote}
                          </Caption>
                        ) : null}
                        {hasWhy ? (
                          <Pressable
                            onPress={() => toggleWhy(step.id)}
                            accessibilityRole="button"
                            accessibilityState={{ expanded: whyOpen }}
                            accessibilityLabel={whyOpen ? 'Hide why this step works' : 'Show why this step works'}
                            style={({ pressed }) => [styles.whyToggle, { opacity: pressed ? 0.65 : 1 }]}
                          >
                            <Caption weight="semibold" tone="hot">
                              {whyOpen ? 'Hide why' : 'Why this works'}
                            </Caption>
                            {whyOpen ? (
                              <ChevronUp size={16} strokeWidth={2} color={colors.textPrimary} />
                            ) : (
                              <ChevronDown size={16} strokeWidth={2} color={colors.textPrimary} />
                            )}
                          </Pressable>
                        ) : null}
                        {hasWhy && whyOpen ? (
                          <InsightNote text={step.why} tone="butter" />
                        ) : null}
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>

            <View style={styles.linksBlock}>
              {!dish.deletedAt ? (
                <ListRow
                  variant="navigation"
                  label="Edit recipe"
                  subtitle="Adjust amounts, method or food-safety notes"
                  leftIcon={<Pencil size={21} strokeWidth={1.8} color={colors.textPrimary} />}
                  onPress={openEdit}
                />
              ) : null}
              <ListRow
                variant="navigation"
                label="I just made this"
                subtitle="Feedback without stepping through timers"
                leftIcon={<Utensils size={21} strokeWidth={1.8} color={colors.textPrimary} />}
                onPress={openQuickLog}
              />
              <ListRow
                variant="navigation"
                label="Version history"
                subtitle={
                  versions.length > 1
                    ? `${versions.length} versions saved — restore any time`
                    : 'First version saved'
                }
                value={`v${current.number}`}
                leftIcon={<History size={21} strokeWidth={1.8} color={colors.textPrimary} />}
                onPress={openHistory}
              />
              <ListRow
                variant="navigation"
                label="Past attempts"
                subtitle="Compare versions, dates, and feedback side by side"
                value={cooks.length === 1 ? '1 cook' : `${cooks.length} cooks`}
                leftIcon={<CheckCircle2 size={21} strokeWidth={1.8} color={colors.textPrimary} />}
                onPress={openAttempts}
              />
            </View>
          </View>
        </ScrollView>

        <View style={[styles.topBar, { paddingTop: insets.top + 4 }]}>
          <IconCircleButton
            size={44}
            variant="glass"
            accessibilityLabel="Go back"
            onPress={handleBack}
            icon={<ChevronLeft size={22} strokeWidth={2} color={colors.textPrimary} />}
          />
          <Pressable
            onPress={openHistory}
            accessibilityRole="button"
            accessibilityLabel="Open version history"
            style={({ pressed }) => [styles.historyPill, { opacity: pressed ? 0.72 : 1 }]}
          >
            <History size={17} strokeWidth={1.9} color={colors.textPrimary} />
            <Caption tone="primary" weight="semibold" allowFontScaling={false}>
              {`v${current.number}`}
            </Caption>
          </Pressable>
        </View>

        <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
          <PrimaryButton
            label={hasResume ? 'Carry on cooking' : 'Start cooking'}
            variant="main"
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
  plateStage: {
    alignItems: 'center',
    paddingTop: 14,
    paddingBottom: 22,
  },
  content: {
    paddingHorizontal: 24,
    gap: 18,
  },
  headerBlock: {
    gap: 8,
  },
  title: {
    fontSize: 43,
    lineHeight: 46,
    letterSpacing: -1.93,
  },
  metaLine: {
    fontSize: 17,
    lineHeight: 23,
  },
  reasonLine: {
    fontSize: 17,
    lineHeight: 24,
  },
  sectionBlock: {
    gap: 10,
  },
  sectionHeading: {
    fontSize: 27,
  },
  dishlistRow: {
    gap: 8,
    paddingVertical: 2,
  },
  ingredientsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  addListBtn: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  addListLabel: {
    fontSize: 17,
    lineHeight: 22,
  },
  ingredientsList: {
    gap: 0,
  },
  ingredientRow: {
    width: '100%',
  },
  stepsList: {
    gap: 12,
  },
  stepBlock: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  stepNumber: {
    width: 18,
    fontSize: 18,
    lineHeight: 24,
  },
  stepCopy: {
    flex: 1,
    gap: 4,
  },
  whyToggle: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
  },
  linksBlock: {
    paddingTop: 6,
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 20,
    right: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  historyPill: {
    minHeight: 44,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingTop: 8,
    flexDirection: 'row',
    backgroundColor: 'transparent',
  },
});
