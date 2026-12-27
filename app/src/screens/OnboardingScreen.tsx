
import React, { useState } from 'react';
import {
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Plus, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useButterthumb, type Appliance } from '@/core';
import {
  Body,
  BRAND_COLORS,
  BrandMark,
  Caption,
  DinnerBackdrop,
  Display,
  FONT_FAMILY,
  IconCircleButton,
  ListRow,
  PrimaryButton,
  RADII,
  SIZES,
  SPACING,
  triggerHaptic,
} from '@/ui';

export type OnboardingState = 'ready' | 'loading' | 'empty' | 'error' | 'offline';
type Step = 0 | 1 | 2;

export interface OnboardingScreenProps {
  initialState?: OnboardingState;
}

const APPLIANCES: Array<{ id: Appliance; label: string }> = [
  { id: 'oven', label: 'Oven' },
  { id: 'stovetop', label: 'Stovetop' },
  { id: 'air_fryer', label: 'Air fryer' },
  { id: 'microwave', label: 'Microwave' },
  { id: 'rice_cooker', label: 'Rice cooker' },
  { id: 'cast_iron', label: 'Cast iron' },
  { id: 'wok', label: 'Wok' },
  { id: 'blender', label: 'Blender' },
  { id: 'slow_cooker', label: 'Slow cooker' },
];

/**
 * Onboarding — Zero-friction 3-step setup.
 * Step 1: What's in your kitchen? (toggles appliances live into KitchenProfile)
 * Step 2: Anyone at your table with allergies? (toggle/add live into Table)
 * Step 3: Pick your first go-to dish (or jump straight to Tonight)
 * No forced account, no quiz, no guilt.
 */
export function OnboardingScreen({ initialState = 'ready' }: OnboardingScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    kitchenProfile,
    people,
    dishes,
    toggleAppliance,
    togglePersonTonight,
    addPerson,
    provisionStarters,
  } = useButterthumb();

  const [step, setStep] = useState<Step>(0);
  const [status, setStatus] = useState<OnboardingState>(initialState);
  const [newName, setNewName] = useState('');
  const [newAllergy, setNewAllergy] = useState('');
  const [starterBusy, setStarterBusy] = useState(false);

  const advance = (next: Step) => {
    void triggerHaptic('light');
    setStep(next);
  };

  const handleAddPerson = async () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    void triggerHaptic('selection');
    const allergies = newAllergy
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    try { await addPerson({
      name: trimmed,
      allergies,
      dislikes: [],
      loves: [],
      isActiveTonight: true,
    });
    } catch { Alert.alert('Could not save this person', 'Connect and try again.'); return; }
    setNewName('');
    setNewAllergy('');
  };

  const handleAddStarters = async () => {
    if (starterBusy) return;
    setStarterBusy(true);
    try {
      const count = await provisionStarters();
      if (count === 0) Alert.alert('Starter recipes are already in your cookbook');
    } catch (error) {
      Alert.alert('Could not add starter recipes', error instanceof Error && error.message ? error.message : 'Connect and try again.');
    } finally {
      setStarterBusy(false);
    }
  };

  const finishToTonight = () => {
    void triggerHaptic('success');
    router.replace('/');
  };

  const goToDish = (dishId: string) => {
    void triggerHaptic('light');
    router.replace(`/dish/${dishId}`);
  };

  const renderStateView = () => {
    if (status === 'loading') {
      return (
        <View style={styles.stateBlock}>
          <ActivityIndicator size="small" color={BRAND_COLORS.black} />
          <Body tone="onButter">Just a moment…</Body>
        </View>
      );
    }

    if (status === 'error') {
      return (
        <View style={styles.stateBlock}>
          <Display tone="onButter">Couldn&apos;t set things up</Display>
          <Body tone="onButter" style={styles.dimOnButter}>
            Nothing you saved is lost. Skip straight to Tonight whenever you want.
          </Body>
          <PrimaryButton
            label="Try again"
            variant="photo"
            onPress={() => setStatus('ready')}
          />
        </View>
      );
    }

    if (status === 'offline') {
      return (
        <View style={styles.stateBlock}>
          <Display tone="onButter">You&apos;re offline</Display>
          <Body tone="onButter" style={styles.dimOnButter}>
            Everything still works on this phone.
          </Body>
          <PrimaryButton
            label="Open Tonight"
            variant="photo"
            onPress={finishToTonight}
          />
        </View>
      );
    }

    return null;
  };

  const starterDishes = dishes.slice(0, 4);

  return (
    <DinnerBackdrop noPhoto>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View
          style={[
            styles.flex,
            { paddingTop: insets.top + SPACING.md, paddingBottom: insets.bottom + SPACING.xxl },
          ]}
        >
          <View style={styles.topBar}>
            <Caption tone="onButter" weight="semibold" tabular>
              {step + 1} of 3
            </Caption>
            <IconCircleButton
              size={44}
              variant="solid"
              accessibilityLabel="Close setup"
              onPress={finishToTonight}
              icon={<X size={20} strokeWidth={1.9} color={BRAND_COLORS.white} />}
            />
          </View>

          {status !== 'ready' && status !== 'empty' ? (
            <View style={styles.body}>{renderStateView()}</View>
          ) : (
            <ScrollView
              style={styles.flex}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {step === 0 ? (
                <View style={styles.stepContent}>
                  <BrandMark size={64} />
                  <View style={styles.copyStack}>
                    <Display tone="onButter">What&apos;s in your kitchen?</Display>
                    <Body tone="onButter" style={styles.dimOnButter}>
                      Tap what you own. Tonight and Cook will match your setup — no account needed.
                    </Body>
                  </View>

                  <View style={styles.pillsWrap}>
                    {APPLIANCES.map((item) => {
                      const owned = kitchenProfile.appliances.includes(item.id);
                      return (
                        <Pressable
                          key={item.id}
                          onPress={() => {
                            void triggerHaptic('selection');
                            toggleAppliance(item.id);
                          }}
                          accessibilityRole="button"
                          accessibilityState={{ selected: owned }}
                          style={({ pressed }) => [
                            styles.pill,
                            {
                              backgroundColor: owned
                                ? BRAND_COLORS.black
                                : 'rgba(23, 22, 20, 0.12)',
                              opacity: pressed ? 0.78 : 1,
                            },
                          ]}
                        >
                          <Text
                            allowFontScaling
                            style={[
                              styles.pillLabel,
                              { color: owned ? BRAND_COLORS.white : BRAND_COLORS.black },
                            ]}
                          >
                            {item.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {step === 1 ? (
                <View style={styles.stepContent}>
                  <View style={styles.copyStack}>
                    <Display tone="onButter">Anyone with allergies?</Display>
                    <Body tone="onButter" style={styles.dimOnButter}>
                      Allergies are only ever typed by you — never guessed. Tap who&apos;s eating tonight.
                    </Body>
                  </View>

                  <View style={styles.pillsWrap}>
                    {people.map((person) => (
                      <Pressable
                        key={person.id}
                        onPress={() => {
                          void triggerHaptic('selection');
                          togglePersonTonight(person.id);
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: person.isActiveTonight }}
                        style={({ pressed }) => [
                          styles.pill,
                          {
                            backgroundColor: person.isActiveTonight
                              ? BRAND_COLORS.black
                              : 'rgba(23, 22, 20, 0.12)',
                            opacity: pressed ? 0.78 : 1,
                          },
                        ]}
                      >
                        <Text
                          allowFontScaling
                          style={[
                            styles.pillLabel,
                            {
                              color: person.isActiveTonight
                                ? BRAND_COLORS.white
                                : BRAND_COLORS.black,
                            },
                          ]}
                        >
                          {person.name}
                          {person.allergies.length > 0
                            ? ` (${person.allergies.join(', ')})`
                            : ''}
                        </Text>
                      </Pressable>
                    ))}
                  </View>

                  <View style={styles.addPersonBlock}>
                    <Caption tone="onButter" weight="semibold">
                      Add someone else
                    </Caption>
                    <TextInput
                      value={newName}
                      onChangeText={setNewName}
                      placeholder="Name"
                      placeholderTextColor="rgba(23, 22, 20, 0.48)"
                      accessibilityLabel="New person name"
                      style={styles.input}
                    />
                    <TextInput
                      value={newAllergy}
                      onChangeText={setNewAllergy}
                      placeholder="Allergies (comma separated, optional)"
                      placeholderTextColor="rgba(23, 22, 20, 0.48)"
                      autoCapitalize="none"
                      accessibilityLabel="Allergies"
                      style={styles.input}
                    />
                    <Pressable
                      onPress={handleAddPerson}
                      disabled={newName.trim().length === 0}
                      accessibilityRole="button"
                      style={styles.addBtn}
                    >
                      <Plus size={18} strokeWidth={2.2} color={BRAND_COLORS.black} />
                      <Body tone="onButter" weight="semibold">
                        Add to table
                      </Body>
                    </Pressable>
                  </View>
                </View>
              ) : null}

              {step === 2 ? (
                <View style={styles.stepContent}>
                  <View style={styles.copyStack}>
                    <Display tone="onButter">Pick a go-to dish</Display>
                    <Body tone="onButter" style={styles.dimOnButter}>
                      Open one to try scaling or cooking, or jump straight to Tonight.
                    </Body>
                  </View>

                  {starterDishes.length === 0 ? (
                    <View style={styles.emptyStarterBlock}>
                      <Body tone="onButter" style={styles.dimOnButter}>
                        20 original starter dishes are ready to add. You can edit them any time.
                      </Body>
                      <Pressable
                        onPress={() => { void handleAddStarters(); }}
                        disabled={starterBusy}
                        accessibilityRole="button"
                        accessibilityLabel="Add 20 starter recipes"
                        style={({ pressed }) => [styles.addStartersButton, { opacity: starterBusy ? 0.5 : pressed ? 0.72 : 1 }]}
                      >
                        <Plus size={18} strokeWidth={2.2} color={BRAND_COLORS.black} />
                        <Body tone="onButter" weight="semibold">
                          {starterBusy ? 'Adding starter recipes…' : 'Add 20 starter recipes'}
                        </Body>
                      </Pressable>
                    </View>
                  ) : (
                    <View>
                      {starterDishes.map((dish) => (
                      <ListRow
                        key={dish.id}
                        variant="navigation"
                        label={dish.name}
                        subtitle={`${dish.minutes} min · ${dish.effort}`}
                        onPress={() => goToDish(dish.id)}
                        style={styles.darkRow}
                        />
                      ))}
                    </View>
                  )}
                </View>
              ) : null}
            </ScrollView>
          )}

          {status === 'ready' || status === 'empty' ? (
            <View style={styles.footer}>
              {step === 0 ? (
                <PrimaryButton
                  label="Next: who's eating"
                  variant="photo"
                  onPress={() => advance(1)}
                />
              ) : null}

              {step === 1 ? (
                <View style={styles.footerStack}>
                  <PrimaryButton
                    label="Next: pick a dish"
                    variant="photo"
                    onPress={() => advance(2)}
                  />
                  <Pressable
                    onPress={finishToTonight}
                    accessibilityRole="button"
                    style={styles.skipButton}
                  >
                    <Body tone="onButter" weight="semibold">
                      Skip to Tonight
                    </Body>
                  </Pressable>
                </View>
              ) : null}

              {step === 2 ? (
                <View style={styles.footerStack}>
                  <PrimaryButton
                    label="Go to Tonight"
                    variant="photo"
                    onPress={finishToTonight}
                  />
                  <Pressable
                    onPress={() => router.replace('/add-dish')}
                    accessibilityRole="button"
                    style={styles.skipButton}
                  >
                    <Body tone="onButter" weight="semibold">
                      Add my own recipe instead
                    </Body>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.controlMargin,
    minHeight: SIZES.minTouchTarget,
  },
  body: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: SPACING.textMargin,
  },
  stateBlock: {
    gap: SPACING.md,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: SPACING.textMargin,
    paddingVertical: SPACING.xl,
  },
  stepContent: {
    gap: SPACING.xl,
  },
  copyStack: {
    gap: SPACING.sm,
  },
  dimOnButter: {
    opacity: 0.78,
  },
  pillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  pill: {
    minHeight: SIZES.minTouchTarget,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillLabel: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 16,
    lineHeight: 21,
  },
  addPersonBlock: {
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  input: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 24,
    color: BRAND_COLORS.black,
    borderBottomWidth: 1.5,
    borderBottomColor: 'rgba(23, 22, 20, 0.4)',
    paddingVertical: SPACING.sm,
    minHeight: SIZES.minTouchTarget,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: SIZES.minTouchTarget,
    alignSelf: 'flex-start',
  },
  darkRow: {
    paddingVertical: SPACING.md,
  },
  emptyStarterBlock: {
    gap: SPACING.sm,
  },
  addStartersButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    minHeight: SIZES.minTouchTarget,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.pill,
    backgroundColor: 'rgba(23,22,20,0.12)',
  },
  footer: {
    paddingHorizontal: SPACING.controlMargin,
    paddingTop: SPACING.md,
  },
  footerStack: {
    gap: SPACING.sm,
  },
  skipButton: {
    minHeight: SIZES.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
