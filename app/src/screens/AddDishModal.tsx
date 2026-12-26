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
import { Camera, FileText, Link2, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Body,
  Caption,
  DinnerBackdrop,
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
import {
  formatAmount,
  parseImportInput,
  StateView,
  type ImportMode,
  type ScreenLoadState,
} from './next-book';

export interface AddDishModalProps {
  stateOverride?: ScreenLoadState;
}

const MODES: Array<{ id: ImportMode; label: string; icon: typeof Link2 }> = [
  { id: 'link', label: 'Link', icon: Link2 },
  { id: 'photo', label: 'Photo', icon: Camera },
  { id: 'text', label: 'Paste text', icon: FileText },
];

/**
 * S8 Saving a new recipe modal.
 * Supports import from link, photo, or pasted text.
 * Keeps source URL and marks estimated amounts clearly.
 * Zero cards, divider lines, badges, or boxes around text.
 */
export function AddDishModal({ stateOverride }: AddDishModalProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useDinnerTheme();

  const [loadState, setLoadState] = useState<ScreenLoadState>(stateOverride ?? 'ready');
  const [mode, setMode] = useState<ImportMode>('link');
  const [linkValue, setLinkValue] = useState('');
  const [textValue, setTextValue] = useState('');
  const [hasPickedPhoto, setHasPickedPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedTitle, setSavedTitle] = useState<string | null>(null);

  const activeState = stateOverride ?? loadState;

  const preview = useMemo(() => {
    if (mode === 'photo') {
      return hasPickedPhoto ? parseImportInput('photo', 'picked') : null;
    }
    if (mode === 'link') {
      return parseImportInput('link', linkValue);
    }
    return parseImportInput('text', textValue);
  }, [hasPickedPhoto, linkValue, mode, textValue]);

  const handleSelectMode = (next: ImportMode) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    setMode(next);
  };

  const handleSave = () => {
    if (!preview || saving) return;
    setSaving(true);
    setTimeout(() => {
      setSaving(false);
      setSavedTitle(preview.title);
    }, 180);
  };

  const canSave = Boolean(preview);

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
            title="Couldn’t import that"
            message="Try pasting the text instead, or double-check the link."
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
            message="Drop in a link, take a photo of a page, or paste text."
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
          {/* Header with 44pt+ close button */}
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
                  Saved to your cookbook
                </Caption>
                <Display>{savedTitle}</Display>
                <Body tone="secondary">
                  {preview?.sourceUrl
                    ? `We kept the source link so you always know where it came from.`
                    : `Estimated amounts are marked so you can adjust them after dinner.`}
                </Body>
              </View>
            ) : (
              <>
                {activeState === 'offline' ? (
                  <Caption tone="secondary">
                    Offline — we’ll keep your draft and finish importing when you’re back.
                  </Caption>
                ) : null}

                {/* Plain mode selector — no boxes or cards */}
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
                    <Caption tone="secondary">Paste a recipe link</Caption>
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
                    <Caption tone="secondary">We keep the original link attached.</Caption>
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
                        dishName={hasPickedPhoto ? 'Garlic herb traybake' : 'Tap to add photo'}
                        dominantHex="#5E3A1E"
                        style={styles.photoPreview}
                      />
                    </Pressable>
                    <Caption tone="secondary">
                      {hasPickedPhoto
                        ? 'Tap photo to swap it out.'
                        : 'Missing amounts get flagged as estimates.'}
                    </Caption>
                  </View>
                ) : null}

                {mode === 'text' ? (
                  <View style={styles.inputBlock}>
                    <Caption tone="secondary">Paste ingredients and steps</Caption>
                    <TextInput
                      allowFontScaling
                      value={textValue}
                      onChangeText={setTextValue}
                      placeholder={'Lemon pasta\n200g spaghetti\n1 lemon\nButter\nSalt'}
                      placeholderTextColor={colors.textSecondary}
                      multiline
                      textAlignVertical="top"
                      accessibilityLabel="Pasted recipe text"
                      style={[styles.multiInput, { color: colors.textPrimary }]}
                    />
                  </View>
                ) : null}

                {/* Parsed preview */}
                {preview ? (
                  <View style={styles.previewBlock}>
                    <Heading>{preview.title}</Heading>
                    {preview.sourceUrl ? (
                      <Caption tone="secondary" numberOfLines={1}>
                        From {preview.sourceUrl}
                      </Caption>
                    ) : null}
                    {preview.estimatedCount > 0 ? (
                      <Caption tone="butter">
                        {preview.estimatedCount}{' '}
                        {preview.estimatedCount === 1 ? 'amount is' : 'amounts are'} estimated — check while you cook.
                      </Caption>
                    ) : null}

                    <View style={styles.ingredientPreview}>
                      {preview.ingredients.map((ing) => (
                        <ListRow
                          key={ing.id}
                          variant="ingredient"
                          label={ing.name}
                          amount={formatAmount(ing.quantity, ing.unit)}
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
                label="Back to cookbook"
                onPress={() => router.back()}
              />
            ) : (
              <PrimaryButton
                label="Save recipe"
                disabled={!canSave}
                loading={saving}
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
    fontSize: 20,
    lineHeight: 26,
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
  previewBlock: {
    gap: SPACING.xs,
    marginTop: SPACING.sm,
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
