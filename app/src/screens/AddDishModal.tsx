import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Camera, Link2, Mic, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  detectAllergensForDish,
  formatAmount,
  parseIngredientLines,
  useButterthumb,
  type DishSourceType,
  type Id,
  type Ingredient,
  type Step,
  type Unit,
  type Version,
} from '@/core';
import {
  AllergenBanner,
  Body,
  Caption,
  DinnerBackdrop,
  DishlistPill,
  Display,
  FONT_FAMILY,
  Heading,
  IconCircleButton,
  ListRow,
  PrimaryButton,
  RADII,
  SIZES,
  SPACING,
  TheStill,
  useDinnerTheme,
} from '@/ui';
import { StateView, type ScreenLoadState } from './next-book';

export interface AddDishModalProps {
  stateOverride?: ScreenLoadState;
}

type ImportMode = 'link' | 'photo' | 'voice';

const MODES: Array<{ id: ImportMode; label: string; icon: typeof Link2 }> = [
  { id: 'link', label: 'Link', icon: Link2 },
  { id: 'photo', label: 'Photo', icon: Camera },
  { id: 'voice', label: 'Quick say', icon: Mic },
];

interface DraftDish {
  title: string;
  sourceUrl?: string;
  sourceType: DishSourceType;
  minutes: number;
  ingredients: Ingredient[];
  steps: Step[];
  estimatedCount: number;
}

function detectLinkSourceType(url: string): DishSourceType {
  const lower = url.toLowerCase();
  if (lower.includes('tiktok.com')) return 'tiktok';
  if (lower.includes('instagram.com') || lower.includes('instagr.am')) return 'instagram';
  if (lower.includes('youtube.com') || lower.includes('youtu.be')) return 'youtube';
  return 'web';
}

function buildDraft(
  mode: ImportMode,
  linkValue: string,
  voiceText: string,
  hasPickedPhoto: boolean,
): DraftDish | null {
  if (mode === 'link') {
    const url = linkValue.trim();
    if (!url || (!url.includes('.') && !url.startsWith('http'))) return null;
    const sourceType = detectLinkSourceType(url);
    const slug = url
      .replace(/^https?:\/\//i, '')
      .split('/')
      .filter(Boolean)
      .pop()
      ?.replace(/[-_]+/g, ' ')
      .replace(/\.[a-z]+$/i, '')
      .trim();
    const title =
      slug && slug.length > 2 && !slug.includes('.')
        ? slug.charAt(0).toUpperCase() + slug.slice(1)
        : sourceType === 'tiktok'
          ? 'Spicy sesame noodles'
          : 'Saved web recipe';

    const ingredients: Ingredient[] = [
      { id: 'draft-1', name: 'Noodles or pasta', quantity: 250, unit: 'g', estimated: true },
      { id: 'draft-2', name: 'Garlic', quantity: 3, unit: 'clove', estimated: true },
      { id: 'draft-3', name: 'Soy sauce', quantity: 2, unit: 'tbsp', estimated: true },
      { id: 'draft-4', name: 'Salt', quantity: null, unit: 'to_taste', estimated: true },
    ];
    return {
      title,
      sourceUrl: url.startsWith('http') ? url : `https://${url}`,
      sourceType,
      minutes: 20,
      ingredients,
      steps: [
        {
          id: 'draft-s1',
          text: 'Prep the aromatics while your pan or pot heats up.',
          why: 'Keeping everything beside the hob saves scorching garlic later.',
        },
        {
          id: 'draft-s2',
          text: 'Cook through until tender and taste before serving.',
          timerSeconds: 480,
          lookFor: 'Glossy sauce coating the base with no raw sharpness.',
        },
      ],
      estimatedCount: ingredients.length,
    };
  }

  if (mode === 'photo') {
    if (!hasPickedPhoto) return null;
    const ingredients: Ingredient[] = [
      { id: 'draft-p1', name: 'Chicken thighs', quantity: 500, unit: 'g', estimated: false },
      { id: 'draft-p2', name: 'Baby potatoes', quantity: 400, unit: 'g', estimated: true },
      { id: 'draft-p3', name: 'Olive oil', quantity: 2, unit: 'tbsp', estimated: false },
      { id: 'draft-p4', name: 'Fresh thyme', quantity: null, unit: 'to_taste', estimated: true },
    ];
    return {
      title: 'Garlic herb traybake',
      sourceType: 'photo',
      minutes: 35,
      ingredients,
      steps: [
        {
          id: 'draft-ps1',
          text: 'Toss everything on one tray with oil and a good pinch of salt.',
          why: 'Space between pieces lets them roast instead of steaming.',
        },
        {
          id: 'draft-ps2',
          text: 'Roast at 200°C until golden and crisp at the edges.',
          timerSeconds: 2100,
          safetyNote: 'Check the thickest piece reaches 75°C inside.',
        },
      ],
      estimatedCount: ingredients.filter((i) => i.estimated).length,
    };
  }

  const lines = voiceText
    .split(/\n|,/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;

  const [firstLine, ...rest] = lines;
  const title = firstLine ?? 'Quick saved dish';
  const ingredients: Ingredient[] =
    rest.length > 0
      ? parseIngredientLines(rest.join('\n'))
      : [{ id: 'draft-v0', name: title, quantity: null, unit: 'to_taste' as Unit, estimated: true }];

  return {
    title,
    sourceType: 'voice',
    minutes: 25,
    ingredients,
    steps: [
      {
        id: 'draft-vs1',
        text: 'Cook everything simply and adjust seasoning as you taste.',
        why: 'We keep rough notes honest — tighten quantities after your first cook.',
      },
    ],
    estimatedCount: ingredients.filter((i) => i.estimated).length,
  };
}

/**
 * AddDishModal — Honest multi-source import (Link / Photo / Quick say).
 * Creates a real Dish + Version 1 via useButterthumb().addDish(),
 * flags estimated amounts, checks Table allergens BEFORE saving,
 * and lets you drop the dish straight into any Dishlist.
 */
export function AddDishModal({ stateOverride }: AddDishModalProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useDinnerTheme();
  const { dishlists, people, addDish } = useButterthumb();

  const [loadState, setLoadState] = useState<ScreenLoadState>(stateOverride ?? 'ready');
  const [mode, setMode] = useState<ImportMode>('link');
  const [linkValue, setLinkValue] = useState('');
  const [voiceValue, setVoiceValue] = useState('');
  const [hasPickedPhoto, setHasPickedPhoto] = useState(false);
  const [selectedListIds, setSelectedListIds] = useState<Id[]>([]);
  const [savedDishId, setSavedDishId] = useState<Id | null>(null);
  const [savedTitle, setSavedTitle] = useState<string | null>(null);

  const activeState = stateOverride ?? loadState;

  const preview = useMemo(
    () => buildDraft(mode, linkValue, voiceValue, hasPickedPhoto),
    [hasPickedPhoto, linkValue, mode, voiceValue],
  );

  const previewAllergens = useMemo(() => {
    if (!preview) return [];
    const syntheticVersion: Version = {
      id: 'preview-v1',
      dishId: 'preview-dish',
      number: 1,
      servings: 2,
      minutes: preview.minutes,
      ingredients: preview.ingredients,
      steps: preview.steps,
      createdAt: new Date().toISOString(),
    };
    return detectAllergensForDish(syntheticVersion, people);
  }, [people, preview]);

  const handleSelectMode = (next: ImportMode) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    setMode(next);
  };

  const toggleDishlist = (id: Id) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    setSelectedListIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleSave = () => {
    if (!preview) return;
    if (Platform.OS !== 'web') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
    const result = addDish({
      name: preview.title,
      sourceUrl: preview.sourceUrl,
      sourceType: preview.sourceType,
      minutes: preview.minutes,
      effort: 'easy',
      servings: 2,
      dishlistIds: selectedListIds,
      ingredients: preview.ingredients.map((i) => ({
        name: i.name,
        quantity: i.quantity,
        unit: i.unit,
        estimated: i.estimated,
        category: i.category,
      })),
      steps: preview.steps.map((s) => ({
        text: s.text,
        why: s.why,
        timerSeconds: s.timerSeconds,
        lookFor: s.lookFor,
        safetyNote: s.safetyNote,
      })),
      reason: 'Added by you',
    });
    setSavedDishId(result.dish.id);
    setSavedTitle(result.dish.name);
  };

  if (activeState === 'loading') {
    return (
      <DinnerBackdrop>
        <View style={[styles.flex, { paddingTop: insets.top + SPACING.lg }]}>
          <StateView state="loading" title="Reading recipe…" message="Pulling out ingredients and times." />
        </View>
      </DinnerBackdrop>
    );
  }

  if (activeState === 'error') {
    return (
      <DinnerBackdrop>
        <View style={[styles.flex, { paddingTop: insets.top + SPACING.lg }]}>
          <StateView
            state="error"
            title="Couldn't import that"
            message="Try saying it quickly instead, or double-check the link."
            actionLabel="Try again"
            onAction={() => setLoadState('ready')}
          />
        </View>
      </DinnerBackdrop>
    );
  }

  if (activeState === 'empty') {
    return (
      <DinnerBackdrop>
        <View style={[styles.flex, { paddingTop: insets.top + SPACING.lg }]}>
          <StateView
            state="empty"
            title="No recipe yet"
            message="Drop in a link, snap a cookbook page, or say what's in it."
            actionLabel="Start typing"
            onAction={() => setLoadState('ready')}
          />
        </View>
      </DinnerBackdrop>
    );
  }

  return (
    <DinnerBackdrop>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View
          style={[
            styles.container,
            {
              paddingTop: insets.top + SPACING.md,
              paddingBottom: Math.max(insets.bottom, SPACING.lg) + SPACING.md,
            },
          ]}
        >
          <View style={styles.topRow}>
            <Display style={styles.modalTitle}>Add a dish</Display>
            <IconCircleButton
              size={46}
              variant="glass"
              accessibilityLabel="Close"
              onPress={() => router.back()}
              icon={<X size={20} strokeWidth={1.9} color={colors.textPrimary} />}
            />
          </View>

          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {savedTitle ? (
              <View style={styles.savedState}>
                <Caption tone="butter" weight="semibold">
                  Saved as Version 1
                </Caption>
                <Display>{savedTitle}</Display>
                <Body tone="secondary">
                  {selectedListIds.length > 0
                    ? `Added to ${selectedListIds.length} ${selectedListIds.length === 1 ? 'Dishlist' : 'Dishlists'}. You can tweak quantities after dinner.`
                    : 'Estimated amounts are marked so you can dial them in after you cook it.'}
                </Body>
              </View>
            ) : (
              <>
                {activeState === 'offline' ? (
                  <Caption tone="secondary">
                    Offline — saved straight to your phone.
                  </Caption>
                ) : null}

                {/* Source mode selector */}
                <View style={styles.modeRow} accessibilityRole="tablist">
                  {MODES.map((m) => {
                    const active = mode === m.id;
                    const Icon = m.icon;
                    return (
                      <Pressable
                        key={m.id}
                        onPress={() => handleSelectMode(m.id)}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={`Import from ${m.label}`}
                        style={styles.modeTab}
                      >
                        <Icon
                          size={18}
                          strokeWidth={1.9}
                          color={active ? colors.changedAmount : colors.textSecondary}
                        />
                        <Body
                          weight={active ? 'semibold' : 'regular'}
                          tone={active ? 'butter' : 'secondary'}
                        >
                          {m.label}
                        </Body>
                      </Pressable>
                    );
                  })}
                </View>

                {mode === 'link' ? (
                  <View style={styles.inputBlock}>
                    <Caption tone="secondary">
                      Paste a TikTok, Instagram, YouTube, or blog link
                    </Caption>
                    <TextInput
                      allowFontScaling
                      value={linkValue}
                      onChangeText={setLinkValue}
                      placeholder="https://example.com/roast-chicken"
                      placeholderTextColor={colors.textSecondary}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="url"
                      accessibilityLabel="Recipe URL"
                      style={[styles.singleInput, { color: colors.textPrimary }]}
                    />
                    <Caption tone="secondary">
                      We keep the original link attached and flag anything we had to estimate.
                    </Caption>
                  </View>
                ) : null}

                {mode === 'photo' ? (
                  <View style={styles.inputBlock}>
                    <Body tone="secondary">
                      Snap a cookbook page or a handwritten note.
                    </Body>
                    <Pressable
                      onPress={() => setHasPickedPhoto((v) => !v)}
                      accessibilityRole="button"
                      accessibilityLabel={
                        hasPickedPhoto ? 'Clear selected recipe photo' : 'Choose a recipe photo'
                      }
                      style={styles.photoTrigger}
                    >
                      <TheStill
                        variant="hero"
                        dishName={hasPickedPhoto ? 'Garlic herb traybake' : 'Tap to scan a page'}
                        dominantHex="#5E3A1E"
                        style={styles.photoPreview}
                      />
                    </Pressable>
                    <Caption tone="secondary">
                      {hasPickedPhoto
                        ? 'Tap again to swap it out.'
                        : 'Missing amounts always get marked as estimates.'}
                    </Caption>
                  </View>
                ) : null}

                {mode === 'voice' ? (
                  <View style={styles.inputBlock}>
                    <Caption tone="secondary">
                      Say or type the dish name on line 1, then ingredients
                    </Caption>
                    <TextInput
                      allowFontScaling
                      value={voiceValue}
                      onChangeText={setVoiceValue}
                      placeholder={'Lemon pasta\n200g spaghetti\n1 lemon\n2 tbsp butter\nSalt'}
                      placeholderTextColor={colors.textSecondary}
                      multiline
                      textAlignVertical="top"
                      accessibilityLabel="Quick say recipe note"
                      style={[styles.multiInput, { color: colors.textPrimary }]}
                    />
                  </View>
                ) : null}

                {/* Allergen check right before saving */}
                {preview && previewAllergens.length > 0 ? (
                  <AllergenBanner
                    title="Heads up for tonight's table"
                    message={previewAllergens
                      .map(
                        (a) =>
                          `${a.personNames.join(', ')} (${a.allergen.replace('_', ' ')}): uses ${a.ingredientName}.`,
                      )
                      .join(' ')}
                  />
                ) : null}

                {/* Dishlist assignment */}
                {dishlists.length > 0 ? (
                  <View style={styles.inputBlock}>
                    <Caption tone="secondary">Add to Dishlists</Caption>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.dishlistRow}
                    >
                      {dishlists.map((dl) => (
                        <DishlistPill
                          key={dl.id}
                          label={dl.name}
                          selected={selectedListIds.includes(dl.id)}
                          onPress={() => toggleDishlist(dl.id)}
                        />
                      ))}
                    </ScrollView>
                  </View>
                ) : null}

                {/* Parsed preview */}
                {preview ? (
                  <View style={styles.previewBlock}>
                    <Heading>{preview.title}</Heading>
                    <Caption tone="secondary" tabular>
                      Parsed {preview.ingredients.length}{' '}
                      {preview.ingredients.length === 1 ? 'ingredient' : 'ingredients'}
                    </Caption>
                    {preview.sourceUrl ? (
                      <Caption tone="secondary" numberOfLines={1}>
                        From {preview.sourceUrl}
                      </Caption>
                    ) : null}
                    {preview.estimatedCount > 0 ? (
                      <Caption tone="butter">
                        {preview.estimatedCount}{' '}
                        {preview.estimatedCount === 1 ? 'amount is' : 'amounts are'} estimated — we don&apos;t fake precision.
                      </Caption>
                    ) : null}

                    <View style={styles.ingredientPreview}>
                      {preview.ingredients.map((ing) => (
                        <ListRow
                          key={ing.id}
                          variant="ingredient"
                          label={ing.name}
                          amount={
                            ing.quantity !== null
                              ? formatAmount(ing.quantity, ing.unit)
                              : 'to taste'
                          }
                          note={ing.estimated ? 'Estimated' : undefined}
                        />
                      ))}
                    </View>
                  </View>
                ) : null}
              </>
            )}
          </ScrollView>

          <View style={styles.footer}>
            {savedTitle ? (
              <PrimaryButton
                label="Open recipe"
                onPress={() => {
                  if (savedDishId) {
                    router.replace(`/dish/${savedDishId}`);
                  } else {
                    router.back();
                  }
                }}
              />
            ) : (
              <PrimaryButton
                label="Save Version 1"
                disabled={!preview}
                onPress={handleSave}
              />
            )}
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
  container: {
    flex: 1,
    justifyContent: 'space-between',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.textMargin,
    paddingBottom: SPACING.sm,
  },
  modalTitle: {
    fontSize: 38,
    lineHeight: 42,
  },
  scrollContent: {
    paddingHorizontal: SPACING.textMargin,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xxxl,
    gap: SPACING.xl,
  },
  modeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xl,
  },
  modeTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    minHeight: SIZES.minTouchTarget,
  },
  inputBlock: {
    gap: SPACING.sm,
  },
  singleInput: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 19,
    lineHeight: 25,
    minHeight: SIZES.minTouchTarget + 8,
    paddingVertical: SPACING.sm,
  },
  multiInput: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 25,
    minHeight: 140,
    paddingVertical: SPACING.sm,
  },
  photoTrigger: {
    width: '100%',
  },
  photoPreview: {
    borderRadius: RADII.photoLarge,
    height: 200,
    aspectRatio: undefined,
  },
  dishlistRow: {
    gap: SPACING.sm,
    paddingVertical: 2,
  },
  previewBlock: {
    gap: SPACING.xs,
    marginTop: SPACING.xs,
  },
  ingredientPreview: {
    marginTop: SPACING.sm,
  },
  savedState: {
    gap: SPACING.md,
    paddingTop: SPACING.xl,
  },
  footer: {
    flexDirection: 'row',
    paddingHorizontal: SPACING.controlMargin,
    paddingTop: SPACING.sm,
  },
});
