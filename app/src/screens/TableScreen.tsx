import React, { useCallback, useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ImageSource } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { Minus, Plus, X } from 'lucide-react-native';
import { useButterthumb, type Appliance, type Person } from '@/core';
import {
  Body,
  BRAND_COLORS,
  Caption,
  DinnerBackdrop,
  Display,
  FONT_FAMILY,
  Heading,
  IconCircleButton,
  InsightNote,
  ListRow,
  PrimaryButton,
  RADII,
  SIZES,
  SPACING,
  useDinnerTheme,
} from '@/ui';
import { PersonEditorSheet } from './list-table/PersonEditorSheet';
import { StateView } from './list-table/StateView';
import type { Person as LocalPerson, ScreenState } from './list-table/types';

export interface TableScreenProps {
  photoSource?: ImageSource | string | number | null;
  initialState?: ScreenState;
  primaryButtonLabel?: string;
  onClose?: () => void;
  onRetry?: () => void;
}

const APPLIANCE_LABELS: Array<{ id: Appliance; label: string }> = [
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
 * Table & Kitchen Profile — Who's in tonight + explicit typed allergies +
 * owned appliances + oven offset quirk + unit/skill preferences + real pattern insights.
 */
export function TableScreen({
  photoSource = null,
  initialState = 'ready',
  primaryButtonLabel = 'Back to Tonight',
  onClose,
  onRetry,
}: TableScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useDinnerTheme();
  const {
    people,
    kitchenProfile,
    patternInsights,
    togglePersonTonight,
    addPerson,
    updatePerson,
    removePerson,
    toggleAppliance,
    updateKitchenProfile,
  } = useButterthumb();

  const [screenState, setScreenState] = useState<ScreenState>(initialState);
  const [editorVisible, setEditorVisible] = useState(false);
  const [editingPerson, setEditingPerson] = useState<LocalPerson | null>(null);

  const effectiveState: ScreenState =
    screenState === 'ready' && people.length === 0 ? 'empty' : screenState;

  const activePeople = useMemo(
    () => people.filter((p) => p.isActiveTonight),
    [people],
  );

  const summaryLine = useMemo(() => {
    if (activePeople.length === 0) {
      return 'Nobody tapped in yet. Tap someone to tailor Tonight.';
    }
    const allergies = Array.from(
      new Set(activePeople.flatMap((p) => p.allergies).filter(Boolean)),
    );
    const names = activePeople.map((p) => p.name).join(', ');
    if (allergies.length > 0) {
      return `Cooking for ${names}. Flagging ${allergies.join(', ')} everywhere.`;
    }
    return `Cooking for ${names}. No allergies flagged tonight.`;
  }, [activePeople]);

  const handleClose = useCallback(() => {
    if (onClose) {
      onClose();
      return;
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  }, [onClose, router]);

  const handleTogglePerson = useCallback(
    (id: string) => {
      if (Platform.OS !== 'web') {
        void Haptics.selectionAsync();
      }
      togglePersonTonight(id);
    },
    [togglePersonTonight],
  );

  const handleOpenAdd = useCallback(() => {
    setEditingPerson(null);
    setEditorVisible(true);
  }, []);

  const handleOpenEdit = useCallback((person: Person) => {
    setEditingPerson({
      id: person.id,
      name: person.name,
      allergies: person.allergies,
      dislikes: person.dislikes,
      loves: person.loves,
    });
    setEditorVisible(true);
  }, []);

  const handleSavePerson = useCallback(
    async (draft: Omit<LocalPerson, 'id'> & { id?: string }) => {
      if (draft.id) {
        await updatePerson(draft.id, {
          name: draft.name,
          allergies: draft.allergies,
          dislikes: draft.dislikes,
          loves: draft.loves,
        });
        return;
      }
      await addPerson({
        name: draft.name,
        allergies: draft.allergies,
        dislikes: draft.dislikes,
        loves: draft.loves,
        isActiveTonight: true,
      });
      setScreenState((prev) => (prev === 'empty' ? 'ready' : prev));
    },
    [addPerson, updatePerson],
  );

  const handleAdjustOvenOffset = useCallback(
    (delta: number) => {
      if (Platform.OS !== 'web') {
        void Haptics.selectionAsync();
      }
      const next = Math.max(-15, Math.min(20, kitchenProfile.ovenOffsetMinutes + delta));
      const ovenTempNote =
        next === 0
          ? 'Runs true to time'
          : next > 0
            ? `Runs cool — add about ${next} min`
            : `Runs hot — check ${Math.abs(next)} min early`;
      updateKitchenProfile({ ovenOffsetMinutes: next, ovenTempNote });
    },
    [kitchenProfile.ovenOffsetMinutes, updateKitchenProfile],
  );

  const handleRetry = useCallback(() => {
    if (onRetry) {
      onRetry();
      return;
    }
    setScreenState('ready');
  }, [onRetry]);

  return (
    <DinnerBackdrop photoSource={photoSource}>
      <View style={styles.flex}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={{
            paddingTop: insets.top + SPACING.md,
            paddingBottom: insets.bottom + 116,
            paddingHorizontal: SPACING.textMargin,
            gap: SPACING.xxl,
          }}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.topRow}>
            <IconCircleButton
              size={44}
              variant="glass"
              accessibilityLabel="Close who's in tonight"
              onPress={handleClose}
              icon={<X size={20} strokeWidth={2} color={colors.textPrimary} />}
            />
          </View>

          <View style={styles.header}>
            <Display>{"Who's in\ntonight?"}</Display>
            {effectiveState === 'offline' ? (
              <Body tone="secondary">
                You&apos;re offline. Changes stay on this phone until you&apos;re back.
              </Body>
            ) : null}
          </View>

          {effectiveState === 'loading' ? (
            <StateView
              mode="loading"
              title="Checking who's around."
              body="Loading your table and kitchen profile."
            />
          ) : effectiveState === 'error' ? (
            <StateView
              mode="error"
              title="Couldn't load the table."
              body="Give it another try in a second."
              actionLabel="Try again"
              onAction={handleRetry}
            />
          ) : effectiveState === 'empty' ? (
            <StateView
              mode="empty"
              title="Nobody's at the table yet."
              body="Add who you cook for and any allergies we should flag."
              actionLabel="Add someone"
              onAction={handleOpenAdd}
            />
          ) : (
            <>
              <View style={styles.pillsWrap} accessibilityRole="list">
                {people.map((person) => {
                  const isIn = person.isActiveTonight;
                  const hasAllergies = person.allergies.length > 0;
                  return (
                    <Pressable
                      key={person.id}
                      onPress={() => handleTogglePerson(person.id)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isIn }}
                      accessibilityLabel={`${person.name}, ${isIn ? 'in for tonight' : 'out tonight'}${hasAllergies ? `, allergy: ${person.allergies.join(', ')}` : ''}`}
                      style={({ pressed }) => [
                        styles.pill,
                        {
                          backgroundColor: isIn
                            ? BRAND_COLORS.butter
                            : isDark
                              ? 'rgba(255, 255, 255, 0.14)'
                              : 'rgba(23, 22, 20, 0.08)',
                          opacity: pressed ? 0.78 : 1,
                        },
                      ]}
                    >
                      <Text
                        allowFontScaling
                        style={[
                          styles.pillLabel,
                          {
                            color: isIn ? BRAND_COLORS.black : colors.textPrimary,
                          },
                        ]}
                      >
                        {person.name}
                      </Text>
                    </Pressable>
                  );
                })}

                <Pressable
                  onPress={handleOpenAdd}
                  accessibilityRole="button"
                  accessibilityLabel="Add someone to the table"
                  style={({ pressed }) => [
                    styles.addPill,
                    {
                      borderColor: colors.checkboxBorder,
                      backgroundColor: isDark
                        ? 'rgba(255, 255, 255, 0.08)'
                        : 'rgba(23, 22, 20, 0.05)',
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  <Plus size={20} strokeWidth={2} color={colors.textPrimary} />
                </Pressable>
              </View>

              <Body style={styles.summary}>{summaryLine}</Body>

              {/* Allergies & tastes */}
              <View style={styles.section}>
                <Caption weight="semibold" tone="secondary">
                  Allergies &amp; tastes — tap to edit
                </Caption>
                <Caption tone="secondary">
                  Allergies are typed by you, never guessed.
                </Caption>

                <View style={styles.listGap}>
                  {people.map((person) => {
                    const hasAllergies = person.allergies.length > 0;
                    const parts: string[] = [];
                    if (hasAllergies) parts.push(`Allergy: ${person.allergies.join(', ')}`);
                    if (person.dislikes.length > 0) {
                      parts.push(`No ${person.dislikes.join(', ').toLowerCase()}`);
                    }
                    if (person.loves.length > 0) {
                      parts.push(`Loves ${person.loves.join(', ').toLowerCase()}`);
                    }
                    return (
                      <ListRow
                        key={person.id}
                        variant="navigation"
                        label={person.name}
                        subtitle={parts.length > 0 ? parts.join(' · ') : 'No notes yet'}
                        value={hasAllergies ? 'Allergy' : undefined}
                        onPress={() => handleOpenEdit(person)}
                      />
                    );
                  })}
                </View>
              </View>

              {/* Kitchen Profile & Appliances */}
              <View style={styles.section}>
                <Heading>Your kitchen</Heading>
                <Caption tone="secondary">
                  Tap what you own. Tonight and Cook adjust steps and shortcuts to match.
                </Caption>

                <View style={styles.pillsWrap}>
                  {APPLIANCE_LABELS.map((item) => {
                    const owned = kitchenProfile.appliances.includes(item.id);
                    return (
                      <Pressable
                        key={item.id}
                        onPress={() => {
                          if (Platform.OS !== 'web') void Haptics.selectionAsync();
                          toggleAppliance(item.id);
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: owned }}
                        accessibilityLabel={`${item.label}, ${owned ? 'in your kitchen' : 'not owned'}`}
                        style={({ pressed }) => [
                          styles.appliancePill,
                          {
                            backgroundColor: owned
                              ? BRAND_COLORS.butter
                              : isDark
                                ? 'rgba(255, 255, 255, 0.14)'
                                : 'rgba(23, 22, 20, 0.08)',
                            opacity: pressed ? 0.78 : 1,
                          },
                        ]}
                      >
                        <Text
                          allowFontScaling
                          style={[
                            styles.applianceLabel,
                            { color: owned ? BRAND_COLORS.black : colors.textPrimary },
                          ]}
                        >
                          {item.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {/* Oven offset quirk */}
                <View style={styles.settingRow}>
                  <View style={styles.settingInfo}>
                    <Body weight="semibold">Oven timing quirk</Body>
                    <Caption tone="secondary">
                      {kitchenProfile.ovenTempNote ||
                        (kitchenProfile.ovenOffsetMinutes === 0
                          ? 'Runs true to time'
                          : kitchenProfile.ovenOffsetMinutes > 0
                            ? `Runs cool — add ${kitchenProfile.ovenOffsetMinutes} min`
                            : `Runs hot — check ${Math.abs(kitchenProfile.ovenOffsetMinutes)} min early`)}
                    </Caption>
                  </View>
                  <View style={styles.stepperControls}>
                    <IconCircleButton
                      size={44}
                      variant="glass"
                      accessibilityLabel="Oven runs hotter, subtract one minute"
                      onPress={() => handleAdjustOvenOffset(-1)}
                      icon={<Minus size={18} strokeWidth={2} color={colors.textPrimary} />}
                    />
                    <Body weight="semibold" tabular style={styles.offsetValue}>
                      {kitchenProfile.ovenOffsetMinutes > 0
                        ? `+${kitchenProfile.ovenOffsetMinutes}m`
                        : `${kitchenProfile.ovenOffsetMinutes}m`}
                    </Body>
                    <IconCircleButton
                      size={44}
                      variant="glass"
                      accessibilityLabel="Oven runs cooler, add one minute"
                      onPress={() => handleAdjustOvenOffset(1)}
                      icon={<Plus size={18} strokeWidth={2} color={colors.textPrimary} />}
                    />
                  </View>
                </View>

                {/* Default units toggle */}
                <View style={styles.settingRow}>
                  <View style={styles.settingInfo}>
                    <Body weight="semibold">Units</Body>
                    <Caption tone="secondary">Default for recipes and scaling</Caption>
                  </View>
                  <View style={styles.inlineToggle}>
                    {(['metric', 'cups'] as const).map((unit) => {
                      const active = kitchenProfile.defaultUnitSystem === unit;
                      return (
                        <Pressable
                          key={unit}
                          onPress={() => {
                            if (Platform.OS !== 'web') void Haptics.selectionAsync();
                            updateKitchenProfile({ defaultUnitSystem: unit });
                          }}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: active }}
                          style={styles.toggleOption}
                        >
                          <Body
                            weight={active ? 'semibold' : 'regular'}
                            tone={active ? 'butter' : 'secondary'}
                          >
                            {unit === 'metric' ? 'Metric' : 'Cups'}
                          </Body>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {/* Skill style toggle */}
                <View style={styles.settingRow}>
                  <View style={styles.settingInfo}>
                    <Body weight="semibold">Step detail</Body>
                    <Caption tone="secondary">Helpful includes the “why” notes</Caption>
                  </View>
                  <View style={styles.inlineToggle}>
                    {(['helpful', 'concise'] as const).map((styleMode) => {
                      const active = kitchenProfile.skillStyle === styleMode;
                      return (
                        <Pressable
                          key={styleMode}
                          onPress={() => {
                            if (Platform.OS !== 'web') void Haptics.selectionAsync();
                            updateKitchenProfile({ skillStyle: styleMode });
                          }}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: active }}
                          style={styles.toggleOption}
                        >
                          <Body
                            weight={active ? 'semibold' : 'regular'}
                            tone={active ? 'butter' : 'secondary'}
                          >
                            {styleMode === 'helpful' ? 'Helpful' : 'Concise'}
                          </Body>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              </View>

              {/* Learned pattern insights */}
              {patternInsights.length > 0 ? (
                <View style={styles.section}>
                  <Heading>What we&apos;ve noticed</Heading>
                  <View style={styles.insightsList}>
                    {patternInsights.map((insight) => (
                      <InsightNote
                        key={insight.id}
                        label={`Across ${insight.dishCount} ${insight.dishCount === 1 ? 'dish' : 'dishes'}`}
                        text={insight.text}
                      />
                    ))}
                  </View>
                </View>
              ) : null}
            </>
          )}
        </ScrollView>

        <View
          style={[
            styles.bottomBar,
            { paddingBottom: Math.max(insets.bottom, SPACING.lg) },
          ]}
        >
          <PrimaryButton
            label={primaryButtonLabel}
            onPress={handleClose}
            variant="photo"
          />
        </View>
      </View>

      <PersonEditorSheet
        visible={editorVisible}
        person={editingPerson}
        onClose={() => setEditorVisible(false)}
        onSave={handleSavePerson}
        onRemove={removePerson}
      />
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  header: {
    gap: SPACING.sm,
  },
  pillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm + 2,
    alignItems: 'center',
  },
  pill: {
    minHeight: SIZES.minTouchTarget + 2,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillLabel: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 18,
    lineHeight: 22,
    letterSpacing: -0.2,
  },
  appliancePill: {
    minHeight: SIZES.minTouchTarget,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applianceLabel: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 15,
    lineHeight: 20,
  },
  addPill: {
    width: SIZES.minTouchTarget + 2,
    height: SIZES.minTouchTarget + 2,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summary: {
    maxWidth: 340,
  },
  section: {
    gap: SPACING.sm,
  },
  listGap: {
    marginTop: SPACING.xs,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    minHeight: SIZES.minTouchTarget + 8,
    marginTop: SPACING.xs,
  },
  settingInfo: {
    flex: 1,
    gap: 2,
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  offsetValue: {
    minWidth: 44,
    textAlign: 'center',
  },
  inlineToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  toggleOption: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  insightsList: {
    gap: SPACING.md,
    marginTop: SPACING.xs,
  },
  bottomBar: {
    position: 'absolute',
    left: SPACING.controlMargin,
    right: SPACING.controlMargin,
    bottom: 0,
    paddingTop: SPACING.md,
  },
});
