import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useRouter, type Href } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as Crypto from 'expo-crypto';
import { ChevronLeft, Plus, Trash2 } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DataError } from '@/data';
import { useButterthumb, useDishDetails, type Id, type Version } from '@/core';
import {
  Body,
  BRAND_COLORS,
  Caption,
  DinnerBackdrop,
  FONT_FAMILY,
  Heading,
  IconCircleButton,
  PrimaryButton,
  RADII,
  SIZES,
  SPACING,
  Title,
  useDinnerTheme,
} from '@/ui';
import { StateView } from './tonight-dish/StateView';

type RecipeUnit = 'g' | 'ml' | 'tsp' | 'tbsp' | 'piece' | 'clove' | 'pinch' | 'to_taste';
const RECIPE_UNITS: RecipeUnit[] = ['g', 'ml', 'tsp', 'tbsp', 'piece', 'clove', 'pinch', 'to_taste'];
const UNIT_LABELS: Record<RecipeUnit, string> = {
  g: 'g', ml: 'ml', tsp: 'tsp', tbsp: 'tbsp', piece: 'piece', clove: 'clove', pinch: 'pinch', to_taste: 'to taste',
};

interface IngredientDraft {
  id: string;
  name: string;
  quantity: string;
  unit: RecipeUnit;
  estimated: boolean;
}

interface StepDraft {
  id: string;
  text: string;
  timerMinutes: string;
  lookFor: string;
  safetyNote: string;
  why: string;
}

export interface EditRecipeScreenProps {
  dishId?: Id;
}

function asRecipeUnit(unit: string): RecipeUnit {
  return (RECIPE_UNITS as string[]).includes(unit) ? (unit as RecipeUnit) : 'piece';
}

function friendlyError(error: unknown, fallback: string): string {
  if (error instanceof DataError) {
    if (error.code === 'conflict') return 'This recipe changed on another device. Close and reopen it to load the latest version.';
    if (error.code === 'forbidden') return error.message || 'You do not have permission to change this recipe.';
    if (error.code === 'invalid_input') return error.message || 'Check the recipe details and try again.';
    if (error.code === 'unavailable' || error.code === 'offline') return 'Connect to the internet and try again.';
    return error.message || fallback;
  }
  return fallback;
}

function newDraftId(prefix: string): string {
  return prefix + Crypto.randomUUID().slice(0, 8);
}

export function EditRecipeScreen({ dishId }: EditRecipeScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useDinnerTheme();
  const { getDishById, getVersionsForDish, saveRecipeEdit, deleteRecipe } = useButterthumb();
  const detailStatus = useDishDetails(dishId);
  const dish = useMemo(() => (dishId ? getDishById(dishId) : undefined), [dishId, getDishById]);
  const current = useMemo(() => {
    if (!dish) return undefined;
    return getVersionsForDish(dish.id).find((version) => version.id === dish.currentVersionId);
  }, [dish, getVersionsForDish]);

  const [initializedVersion, setInitializedVersion] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [servingsText, setServingsText] = useState('');
  const [minutesText, setMinutesText] = useState('');
  const [reason, setReason] = useState('');
  const [ingredients, setIngredients] = useState<IngredientDraft[]>([]);
  const [steps, setSteps] = useState<StepDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!dish || !current || initializedVersion === current.id) return;
    setName(dish.name);
    setServingsText(String(current.servings));
    setMinutesText(String(current.minutes));
    setReason('');
    setIngredients(current.ingredients.map((item) => ({
      id: item.id,
      name: item.name,
      quantity: item.quantity === null ? '' : String(item.quantity),
      unit: asRecipeUnit(item.unit),
      estimated: item.quantity === null ? true : item.estimated,
    })));
    setSteps(current.steps.map((step) => ({
      id: step.id,
      text: step.text,
      timerMinutes: step.timerSeconds ? String(step.timerSeconds / 60) : '',
      lookFor: step.lookFor ?? '',
      safetyNote: step.safetyNote ?? '',
      why: step.why ?? '',
    })));
    setInitializedVersion(current.id);
  }, [current, dish, initializedVersion]);

  const handleBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/cookbook' as Href);
  }, [router]);

  const updateIngredient = useCallback((id: string, patch: Partial<IngredientDraft>) => {
    setIngredients((prev) => prev.map((item) => item.id === id ? { ...item, ...patch } : item));
  }, []);
  const setIngredientQuantity = useCallback((id: string, value: string) => {
    setIngredients((prev) => prev.map((item) => item.id === id ? {
      ...item,
      quantity: item.unit === 'to_taste' ? '' : value,
      estimated: item.unit !== 'to_taste' && value.trim() !== '' ? false : true,
    } : item));
  }, []);
  const cycleUnit = useCallback((id: string) => {
    setIngredients((prev) => prev.map((item) => {
      if (item.id !== id) return item;
      const index = RECIPE_UNITS.indexOf(item.unit);
      const unit = RECIPE_UNITS[(index + 1) % RECIPE_UNITS.length]!;
      return {
        ...item,
        unit,
        quantity: unit === 'to_taste' ? '' : item.quantity,
        estimated: unit === 'to_taste' || item.quantity.trim() === '' ? true : item.estimated,
      };
    }));
  }, []);
  const addIngredient = useCallback(() => {
    setIngredients((prev) => [...prev, { id: newDraftId('ing_'), name: '', quantity: '', unit: 'g', estimated: false }]);
  }, []);
  const removeIngredient = useCallback((id: string) => {
    setIngredients((prev) => prev.filter((item) => item.id !== id));
  }, []);
const updateStep = useCallback((id: string, patch: Partial<StepDraft>) => {
    setSteps((prev) => prev.map((step) => step.id === id ? { ...step, ...patch } : step));
  }, []);
  const addStep = useCallback(() => {
    setSteps((prev) => [...prev, { id: newDraftId('step_'), text: '', timerMinutes: '', lookFor: '', safetyNote: '', why: '' }]);
  }, []);
  const removeStep = useCallback((id: string) => {
    setSteps((prev) => prev.length <= 1 ? prev : prev.filter((step) => step.id !== id));
  }, []);

  const handleSave = useCallback(async () => {
    if (!dish || !current || busy || deleting) return;
    const cleanName = name.trim();
    if (!cleanName) {
      Alert.alert('Recipe name needed', 'Give this recipe a name.');
      return;
    }
    const servings = Number(servingsText.trim());
    if (!Number.isInteger(servings) || servings < 1 || servings > 1000) {
      Alert.alert('Check servings', 'Enter a whole number from 1 to 1000.');
      return;
    }
    const minutes = Number(minutesText.trim());
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
      Alert.alert('Check total time', 'Enter a whole number of minutes from 1 to 1440.');
      return;
    }
    const cleanIngredients: Version['ingredients'] = [];
    for (const item of ingredients) {
      const itemName = item.name.trim();
      if (!itemName) {
        Alert.alert('Check ingredients', 'Every ingredient needs a name.');
        return;
      }
      let quantity: number | null = null;
      let estimated = item.estimated;
      if (item.unit !== 'to_taste' && item.quantity.trim() !== '') {
        const parsed = Number(item.quantity.replace(',', '.'));
        if (!Number.isFinite(parsed) || parsed <= 0) {
          Alert.alert('Check quantities', 'Use a positive number for ' + itemName + '.');
          return;
        }
        quantity = parsed;
        estimated = false;
      } else {
        quantity = null;
        estimated = true;
      }
      cleanIngredients.push({ id: item.id, name: itemName, quantity, unit: item.unit, estimated });
    }
    const cleanSteps: Version['steps'] = [];
    for (let index = 0; index < steps.length; index += 1) {
      const step = steps[index]!;
      const text = step.text.trim();
      if (!text) {
        Alert.alert('Check method', 'Step ' + (index + 1) + ' needs instructions.');
        return;
      }
      let timerSeconds: number | undefined;
      if (step.timerMinutes.trim() !== '') {
        const parsed = Number(step.timerMinutes.replace(',', '.'));
        if (!Number.isFinite(parsed) || parsed <= 0) {
          Alert.alert('Check timers', 'Use positive minutes for step ' + (index + 1) + '.');
          return;
        }
        timerSeconds = Math.max(1, Math.round(parsed * 60));
      }
      const cleanStep: Version['steps'][number] = { id: step.id, text };
      if (step.why.trim()) cleanStep.why = step.why.trim();
      if (timerSeconds !== undefined) cleanStep.timerSeconds = timerSeconds;
      if (step.lookFor.trim()) cleanStep.lookFor = step.lookFor.trim();
      if (step.safetyNote.trim()) cleanStep.safetyNote = step.safetyNote.trim();
      cleanSteps.push(cleanStep);
    }
    if (cleanSteps.length === 0) {
      Alert.alert('Add a step', 'A recipe needs at least one method step.');
      return;
    }
    setBusy(true);
    try {
      await saveRecipeEdit(dish.id, {
        baseVersionId: current.id,
        name: cleanName,
        servings,
        minutes,
        ingredients: cleanIngredients,
        steps: cleanSteps,
        reason: reason.trim() || 'Edited recipe',
      });
      if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (error) {
      Alert.alert('Could not save changes', friendlyError(error, 'Connect to the internet and try again.'));
    } finally {
      setBusy(false);
    }
  }, [busy, current, deleting, dish, ingredients, minutesText, name, reason, router, saveRecipeEdit, servingsText, steps]);

  const performDelete = useCallback(async () => {
    if (!dish || deleting || busy) return;
    setDeleting(true);
    try {
      await deleteRecipe(dish.id);
      if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      router.replace('/cookbook' as Href);
    } catch (error) {
      Alert.alert('Could not delete recipe', friendlyError(error, 'Connect to the internet and try again.'));
    } finally {
      setDeleting(false);
    }
  }, [busy, deleteRecipe, deleting, dish, router]);

  const handleDelete = useCallback(() => {
    if (!dish || deleting || busy) return;
    Alert.alert(
      'Delete recipe?',
      'This removes ' + dish.name + ' from your Cookbook, Tonight and Dishlists. Its versions and cooking history are kept.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => { void performDelete(); } },
      ],
    );
  }, [busy, deleting, dish, performDelete]);

  if (detailStatus === 'loading') return <StateView state="loading" title="Opening recipe…" />;
  if (detailStatus === 'error' && !current) {
    return (
      <StateView
        state="error"
        title="Couldn't load this recipe"
        message="Check your connection and try again."
        actionLabel="Go back"
        onAction={handleBack}
      />
    );
  }
  if (!dish) {
    return (
      <StateView
        state="empty"
        title="Recipe not found"
        message="It may have been removed from your cookbook."
        actionLabel="Back to Cookbook"
        onAction={() => router.replace('/cookbook' as Href)}
      />
    );
  }
  if (dish.deletedAt) {
    return (
      <StateView
        state="empty"
        title="This recipe was deleted"
        message="Its versions and cooking history are still kept."
        actionLabel="Back to Cookbook"
        onAction={() => router.replace('/cookbook' as Href)}
      />
    );
  }
  if (!current || initializedVersion !== current.id) {
    return <StateView state="loading" title="Opening recipe…" />;
  }

  const isButterScreen = !dish.photoUrl;
  const textTone = isButterScreen ? 'onButter' : 'primary';
  const dimTone = isButterScreen ? 'onButter' : 'secondary';
  const controlIconColor = isButterScreen ? BRAND_COLORS.black : BRAND_COLORS.white;
  const iconColor = isButterScreen ? BRAND_COLORS.black : colors.textPrimary;
  const placeholderColor = isButterScreen ? 'rgba(23,22,20,0.45)' : colors.textSecondary;
  const inputColors = {
    color: isButterScreen ? BRAND_COLORS.black : colors.textPrimary,
    borderColor: isButterScreen ? 'rgba(23,22,20,0.22)' : colors.glassBorder,
  };
  const dividerColor = isButterScreen ? 'rgba(23,22,20,0.14)' : colors.glassBorder;

  return (
    <DinnerBackdrop photoSource={dish.photoUrl} noPhoto={isButterScreen}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.flex}>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={{
              paddingTop: insets.top + SPACING.huge + SPACING.md,
              paddingBottom: Math.max(insets.bottom, 16) + SIZES.mainButtonHeight + SPACING.xxxl,
              paddingHorizontal: SPACING.textMargin,
              gap: SPACING.xl,
            }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.headerBlock}>
              <Caption tone={dimTone}>{dish.name}</Caption>
              <Title tone={textTone} accessibilityRole="header">Edit recipe</Title>
              <Body tone={dimTone}>Changes save as a new version. Older versions, cooks and history stay safe.</Body>
            </View>

            <View style={styles.section}>
              <Heading tone={textTone}>Basics</Heading>
              <TextInput
                allowFontScaling
                value={name}
                onChangeText={setName}
                placeholder="Recipe name"
                placeholderTextColor={placeholderColor}
                accessibilityLabel="Recipe name"
                style={[styles.input, inputColors]}
              />
              <View style={styles.row}>
                <View style={styles.flexInput}>
                  <Caption tone={dimTone} weight="semibold">Servings</Caption>
                  <TextInput
                    allowFontScaling
                    value={servingsText}
                    onChangeText={setServingsText}
                    keyboardType="numeric"
                    placeholder="4"
                    placeholderTextColor={placeholderColor}
                    accessibilityLabel="Servings"
                    style={[styles.input, inputColors]}
                  />
                </View>
                <View style={styles.flexInput}>
                  <Caption tone={dimTone} weight="semibold">Total minutes</Caption>
                  <TextInput
                    allowFontScaling
                    value={minutesText}
                    onChangeText={setMinutesText}
                    keyboardType="numeric"
                    placeholder="30"
                    placeholderTextColor={placeholderColor}
                    accessibilityLabel="Total minutes"
                    style={[styles.input, inputColors]}
                  />
                </View>
              </View>
            </View>

            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Heading tone={textTone}>Ingredients</Heading>
                <Pressable onPress={addIngredient} accessibilityRole="button" accessibilityLabel="Add ingredient" style={styles.addRowButton}>
                  <Plus size={18} strokeWidth={2.2} color={iconColor} />
                  <Caption tone={textTone} weight="semibold">Add ingredient</Caption>
                </Pressable>
              </View>
              {ingredients.map((item) => (
                <View key={item.id} style={[styles.itemCard, { borderBottomColor: dividerColor }]}>
                  <View style={styles.itemHeader}>
                    <Caption tone={dimTone} weight="semibold">Ingredient</Caption>
                    <Pressable onPress={() => removeIngredient(item.id)} accessibilityRole="button" accessibilityLabel={'Remove ' + (item.name || 'ingredient')} style={styles.iconAction}>
                      <Trash2 size={18} strokeWidth={1.9} color={iconColor} />
                    </Pressable>
                  </View>
                  <TextInput
                    allowFontScaling
                    value={item.name}
                    onChangeText={(value) => updateIngredient(item.id, { name: value })}
                    placeholder="Ingredient name"
                    placeholderTextColor={placeholderColor}
                    accessibilityLabel="Ingredient name"
                    style={[styles.input, inputColors]}
                  />
                  <View style={styles.row}>
                    <TextInput
                      allowFontScaling
                      value={item.quantity}
                      onChangeText={(value) => setIngredientQuantity(item.id, value)}
                      editable={item.unit !== 'to_taste'}
                      keyboardType="decimal-pad"
                      placeholder={item.unit === 'to_taste' ? 'to taste' : 'Amount (blank if unsure)'}
                      placeholderTextColor={placeholderColor}
                      accessibilityLabel={'Amount for ' + (item.name || 'ingredient')}
                      style={[styles.input, styles.flexInput, inputColors]}
                    />
                    <Pressable
                      onPress={() => cycleUnit(item.id)}
                      accessibilityRole="button"
                      accessibilityLabel={'Unit: ' + UNIT_LABELS[item.unit] + '. Tap to change.'}
                      style={[styles.unitButton, { borderColor: inputColors.borderColor }]}
                    >
                      <Caption tone={textTone} weight="semibold">{UNIT_LABELS[item.unit]}</Caption>
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>

            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Heading tone={textTone}>Method</Heading>
                <Pressable onPress={addStep} accessibilityRole="button" accessibilityLabel="Add step" style={styles.addRowButton}>
                  <Plus size={18} strokeWidth={2.2} color={iconColor} />
                  <Caption tone={textTone} weight="semibold">Add step</Caption>
                </Pressable>
              </View>
              {steps.map((step, index) => (
                <View key={step.id} style={[styles.itemCard, { borderBottomColor: dividerColor }]}>
                  <View style={styles.itemHeader}>
                    <Caption tone={dimTone} weight="semibold">{'Step ' + (index + 1)}</Caption>
                    {steps.length > 1 ? (
                      <Pressable onPress={() => removeStep(step.id)} accessibilityRole="button" accessibilityLabel={'Remove step ' + (index + 1)} style={styles.iconAction}>
                        <Trash2 size={18} strokeWidth={1.9} color={iconColor} />
                      </Pressable>
                    ) : null}
                  </View>
                  <TextInput
                    allowFontScaling
                    multiline
                    value={step.text}
                    onChangeText={(value) => updateStep(step.id, { text: value })}
                    placeholder="What to do"
                    placeholderTextColor={placeholderColor}
                    accessibilityLabel={'Step ' + (index + 1) + ' instructions'}
                    style={[styles.input, styles.multilineInput, inputColors]}
                  />
                  <TextInput
                    allowFontScaling
                    value={step.timerMinutes}
                    onChangeText={(value) => updateStep(step.id, { timerMinutes: value })}
                    keyboardType="decimal-pad"
                    placeholder="Timer in minutes (optional)"
                    placeholderTextColor={placeholderColor}
                    accessibilityLabel={'Step ' + (index + 1) + ' timer in minutes'}
                    style={[styles.input, inputColors]}
                  />
                  <TextInput
                    allowFontScaling
                    value={step.lookFor}
                    onChangeText={(value) => updateStep(step.id, { lookFor: value })}
                    placeholder="Look for (optional)"
                    placeholderTextColor={placeholderColor}
                    accessibilityLabel={'Step ' + (index + 1) + ' look for'}
                    style={[styles.input, inputColors]}
                  />
                  <TextInput
                    allowFontScaling
                    value={step.safetyNote}
                    onChangeText={(value) => updateStep(step.id, { safetyNote: value })}
                    placeholder="Food-safety note (optional)"
                    placeholderTextColor={placeholderColor}
                    accessibilityLabel={'Step ' + (index + 1) + ' food-safety note'}
                    style={[styles.input, inputColors]}
                  />
                  <TextInput
                    allowFontScaling
                    value={step.why}
                    onChangeText={(value) => updateStep(step.id, { why: value })}
                    placeholder="Why it works (optional)"
                    placeholderTextColor={placeholderColor}
                    accessibilityLabel={'Step ' + (index + 1) + ' why it works'}
                    style={[styles.input, inputColors]}
                  />
                </View>
              ))}
            </View>

            <View style={styles.section}>
              <Heading tone={textTone}>Why it changed</Heading>
              <TextInput
                allowFontScaling
                value={reason}
                onChangeText={setReason}
                placeholder="Optional note for your history"
                placeholderTextColor={placeholderColor}
                accessibilityLabel="Reason for editing"
                style={[styles.input, inputColors]}
              />
            </View>

            <Pressable
              onPress={handleDelete}
              disabled={busy || deleting}
              accessibilityRole="button"
              accessibilityLabel="Delete recipe"
              style={({ pressed }) => [
                styles.deleteButton,
                { opacity: deleting || busy ? 0.5 : pressed ? 0.72 : 1 },
              ]}
            >
              <Trash2 size={18} strokeWidth={1.9} color={isButterScreen ? BRAND_COLORS.black : BRAND_COLORS.white} />
              <Body tone={textTone} weight="semibold">{deleting ? 'Deleting…' : 'Delete recipe'}</Body>
            </Pressable>
          </ScrollView>

          <View style={[styles.topBar, { paddingTop: insets.top + SPACING.sm }]}>
            <IconCircleButton
              size={44}
              variant="glass"
              accessibilityLabel="Go back"
              onPress={handleBack}
              icon={<ChevronLeft size={22} strokeWidth={2} color={controlIconColor} />}
              style={isButterScreen ? { backgroundColor: 'rgba(23,22,20,0.08)', borderColor: 'rgba(23,22,20,0.16)' } : undefined}
            />
          </View>

          <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 14) + SPACING.xs }]}>
            <PrimaryButton
              label="Save changes"
              variant={isButterScreen ? 'main' : 'photo'}
              loading={busy}
              disabled={busy || deleting}
              onPress={() => { void handleSave(); }}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: SPACING.controlMargin,
    right: SPACING.controlMargin,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerBlock: {
    gap: SPACING.xs + 2,
  },
  section: {
    gap: SPACING.md,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    flexWrap: 'wrap',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  flexInput: {
    flex: 1,
  },
  input: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    minHeight: SIZES.minTouchTarget,
    fontFamily: FONT_FAMILY.regular,
    fontSize: 17,
    lineHeight: 22,
  },
  multilineInput: {
    minHeight: 96,
    textAlignVertical: 'top',
  },
  itemCard: {
    gap: SPACING.sm,
    paddingBottom: SPACING.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  itemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: SIZES.minTouchTarget,
  },
  iconAction: {
    minWidth: SIZES.minTouchTarget,
    minHeight: SIZES.minTouchTarget,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  addRowButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: SIZES.minTouchTarget,
  },
  unitButton: {
    minWidth: 84,
    minHeight: SIZES.minTouchTarget,
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: SPACING.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
    paddingVertical: SPACING.md,
  },
  bottomBar: {
    position: 'absolute',
    left: SPACING.controlMargin,
    right: SPACING.controlMargin,
    bottom: 0,
    flexDirection: 'row',
  },
});
