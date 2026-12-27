import React, { useRef, useState } from 'react';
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
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { Camera, Link2, Mic, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useButterthumb, type Id } from '@/core';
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

export function AddDishModal({ stateOverride }: AddDishModalProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useDinnerTheme();
  const { dishlists, importDish } = useButterthumb();

  const [loadState, setLoadState] = useState<ScreenLoadState>(stateOverride ?? 'ready');
  const [mode, setMode] = useState<ImportMode>('link');
  const [linkValue, setLinkValue] = useState('');
  const [voiceValue, setVoiceValue] = useState('');
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const hasPickedPhoto = Boolean(photoUri);
  const mutation = useRef<{ key: string; id: string } | null>(null);
  const busy = useRef(false);
  const [selectedListIds, setSelectedListIds] = useState<Id[]>([]);
  const [savedDishId, setSavedDishId] = useState<Id | null>(null);
  const [savedTitle, setSavedTitle] = useState<string | null>(null);

  const activeState = stateOverride ?? loadState;

  const canImport = mode === 'link' ? /^https?:\/\//i.test(linkValue.trim()) : mode === 'photo' ? Boolean(photoUri) : Boolean(voiceValue.trim());
  const choosePhoto = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: false });
      if (!result.canceled) setPhotoUri(result.assets[0]?.uri ?? null);
    } catch { Alert.alert('Could not choose a photo', 'Try another image.'); }
  };
  const takePhoto = async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Camera access needed', 'Allow camera access in Settings, or choose a photo from your library instead.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'] });
      if (!result.canceled) setPhotoUri(result.assets[0]?.uri ?? null);
    } catch { Alert.alert('Could not take a photo', 'Try choosing a photo instead.'); }
  };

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

  const handleSave = async () => {
    if (!canImport || busy.current) return;
    busy.current = true;
    setLoadState('loading');
    try {
      const input = mode === 'link' ? { url: linkValue.trim() } : mode === 'photo' ? { photoUri: photoUri! } : { text: voiceValue.trim() };
      const key = JSON.stringify(input);
      if (mutation.current?.key !== key) mutation.current = { key, id: Crypto.randomUUID() };
      const result = await importDish({ ...input, mutationId: mutation.current.id }, selectedListIds);
      setSavedDishId(result.dish.id);
      setSavedTitle(result.dish.name);
      setLoadState('ready');
      if (result.allergens.length) Alert.alert('Check allergens', result.allergens.map(a => a.personNames.join(', ') + ': ' + a.ingredientName).join('\n'));
      if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      setLoadState('error');
    } finally { busy.current = false; }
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
                      onPress={() => { void choosePhoto(); }}
                      accessibilityRole="button"
                      accessibilityLabel={
                        hasPickedPhoto ? 'Clear selected recipe photo' : 'Choose a recipe photo'
                      }
                      style={styles.photoTrigger}
                    >
                      <TheStill
                        variant="hero"
                        dishName={hasPickedPhoto ? 'Selected recipe photo' : 'Choose a recipe photo'}
                        dominantHex="#5E3A1E"
                        source={photoUri ?? undefined}
                        style={styles.photoPreview}
                      />
                    </Pressable>
                    <Caption tone="secondary">
                      {hasPickedPhoto
                        ? 'Tap the preview to choose another photo.'
                        : 'Missing amounts always get marked as estimates.'}
                    </Caption>
                    <View style={styles.photoActions}>
                      <Pressable
                        onPress={() => { void takePhoto(); }}
                        accessibilityRole="button"
                        accessibilityLabel="Take a photo of the recipe"
                        style={styles.photoAction}
                      >
                        <Camera size={18} strokeWidth={1.9} color={colors.textPrimary} />
                        <Body>Take photo</Body>
                      </Pressable>
                      <Pressable
                        onPress={() => { void choosePhoto(); }}
                        accessibilityRole="button"
                        accessibilityLabel="Choose a recipe photo from the library"
                        style={styles.photoAction}
                      >
                        <Body>Choose from library</Body>
                      </Pressable>
                    </View>
                  </View>
                ) : null}

                {mode === 'voice' ? (
                  <View style={styles.inputBlock}>
                    <Caption tone="secondary">
                      Type the dish name on line 1, then ingredients and steps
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
                label="Import recipe"
                disabled={!canImport}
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
    fontSize: 31,
    lineHeight: 35,
    letterSpacing: -1.4,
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
    fontSize: 18,
    lineHeight: 24,
    minHeight: 50,
    paddingHorizontal: 15,
    paddingVertical: SPACING.sm,
    backgroundColor: 'rgba(255,255,255,0.55)',
    borderRadius: 17,
  },
  multiInput: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 25,
    minHeight: 140,
    paddingHorizontal: 15,
    paddingVertical: SPACING.md,
    backgroundColor: 'rgba(255,255,255,0.55)',
    borderRadius: 17,
  },
  photoTrigger: {
    width: '100%',
  },
  photoPreview: {
    borderRadius: RADII.photoLarge,
    height: 200,
    aspectRatio: undefined,
  },
  photoActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xl,
  },
  photoAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    minHeight: SIZES.minTouchTarget,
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
