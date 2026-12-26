import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  Cloud,
  Download,
  Heart,
  Moon,
  Palette,
  RotateCcw,
  Scale,
  Sun,
  Users,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getBackendSyncStatus, useButterthumb } from '@/core';
import {
  Body,
  Caption,
  DinnerBackdrop,
  Display,
  Heading,
  IconCircleButton,
  InsightNote,
  ListRow,
  PrimaryButton,
  SIZES,
  SPACING,
  triggerHaptic,
  useDinnerTheme,
} from '@/ui';

export type SettingsState = 'ready' | 'loading' | 'empty' | 'error' | 'offline';

export interface SettingsScreenProps {
  initialState?: SettingsState;
}

/**
 * Settings — Calm & trustworthy.
 * Live default unit toggle (Metric / Cups), links to Table & Kitchen Profile,
 * free-forever cookbook JSON export preview, and Butterthumb's honest philosophy.
 */
export function SettingsScreen({ initialState = 'ready' }: SettingsScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    colors,
    isDark,
    reduceMotion,
    reduceTransparency,
    toggleMode,
  } = useDinnerTheme();
  const {
    dishes,
    versions,
    cooks,
    kitchenProfile,
    updateKitchenProfile,
    exportCookbookJson,
    resetToStarterData,
  } = useButterthumb();

  const syncInfo = getBackendSyncStatus();
  const [status, setStatus] = useState<SettingsState>(initialState);
  const [exportPreview, setExportPreview] = useState<string | null>(null);

  const handleToggleUnits = () => {
    void triggerHaptic('selection');
    updateKitchenProfile({
      defaultUnitSystem:
        kitchenProfile.defaultUnitSystem === 'metric' ? 'cups' : 'metric',
    });
  };

  const handleReset = () => {
    void triggerHaptic('warning');
    Alert.alert(
      'Reset to starter recipes?',
      'This restores the 20 starter dishes, default Dishlists, and Table people on this device.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: () => {
            resetToStarterData();
            setExportPreview('Reset to the 20 starter recipes.');
          },
        },
      ],
    );
  };

  const handleExport = () => {
    void triggerHaptic('selection');
    const json = exportCookbookJson();
    const kb = Math.max(1, Math.round(json.length / 1024));
    setExportPreview(
      `Ready: ${dishes.length} dishes, ${versions.length} versions, ${cooks.length} logged cooks (${kb} KB JSON). Always free, always yours.`,
    );
  };

  return (
    <DinnerBackdrop>
      <View
        style={[
          styles.flex,
          { paddingTop: insets.top + SPACING.md, paddingBottom: insets.bottom + SPACING.xxl },
        ]}
      >
        <View style={styles.topBar}>
          <Caption tone="secondary">Butterthumb</Caption>
          <IconCircleButton
            size={44}
            variant="glass"
            accessibilityLabel="Close settings"
            onPress={() => router.back()}
            icon={<X size={20} strokeWidth={1.9} color={colors.textPrimary} />}
          />
        </View>

        {status === 'loading' ? (
          <View style={styles.centerState}>
            <ActivityIndicator size="small" color={colors.textPrimary} />
            <Body tone="secondary">Loading settings…</Body>
          </View>
        ) : status === 'error' ? (
          <View style={styles.centerState}>
            <Display>Couldn&apos;t load settings</Display>
            <Body tone="secondary">Nothing changed. Try again in a moment.</Body>
            <PrimaryButton label="Try again" onPress={() => setStatus('ready')} />
          </View>
        ) : status === 'offline' ? (
          <View style={styles.centerState}>
            <Display>You&apos;re offline</Display>
            <Body tone="secondary">
              Everything local still works fine, including export.
            </Body>
            <PrimaryButton label="Back" onPress={() => router.back()} />
          </View>
        ) : status === 'empty' ? (
          <View style={styles.centerState}>
            <Display>Nothing here yet</Display>
            <Body tone="secondary">Run quick setup to tune your kitchen profile.</Body>
            <PrimaryButton label="Open setup" onPress={() => router.push('/onboarding')} />
          </View>
        ) : (
          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.header}>
              <Display>Settings</Display>
              {exportPreview ? <Caption tone="butter">{exportPreview}</Caption> : null}
            </View>

            <InsightNote
              label="Philosophy"
              text="Built to be loved, not monetized aggressively. Your recipes stay yours forever."
            />

            <View style={styles.group}>
              <Heading>Kitchen</Heading>
              <ListRow
                variant="navigation"
                label="Table & kitchen profile"
                subtitle="People, typed allergies, appliances, and oven quirk"
                leftIcon={<Users size={20} strokeWidth={1.85} color={colors.textPrimary} />}
                onPress={() => router.push('/table')}
              />
              <ListRow
                variant="navigation"
                label="Default units"
                value={kitchenProfile.defaultUnitSystem === 'metric' ? 'Metric' : 'Cups'}
                subtitle="Tap to switch between grams/ml and cups/tbsp"
                leftIcon={<Scale size={20} strokeWidth={1.85} color={colors.textPrimary} />}
                onPress={handleToggleUnits}
              />
              <ListRow
                variant="navigation"
                label="Appearance"
                value={isDark ? 'Dark' : 'Light'}
                leftIcon={
                  isDark ? (
                    <Moon size={20} strokeWidth={1.85} color={colors.textPrimary} />
                  ) : (
                    <Sun size={20} strokeWidth={1.85} color={colors.textPrimary} />
                  )
                }
                onPress={() => {
                  void triggerHaptic('selection');
                  toggleMode();
                }}
              />
              <ListRow
                variant="navigation"
                label="Accessibility"
                subtitle={`Reduce Motion: ${reduceMotion ? 'on' : 'off'} · Reduce Transparency: ${reduceTransparency ? 'on' : 'off'}`}
                hideChevron
              />
            </View>

            <View style={styles.group}>
              <Heading>Your data</Heading>
              <ListRow
                variant="navigation"
                label="Sync status"
                value={syncInfo.status === 'ready' ? 'Ready' : 'Local'}
                subtitle={syncInfo.label}
                leftIcon={<Cloud size={20} strokeWidth={1.85} color={colors.textPrimary} />}
                hideChevron
              />
              <ListRow
                variant="navigation"
                label="Export your cookbook"
                subtitle={`${dishes.length} dishes · ${versions.length} versions · always free JSON`}
                leftIcon={<Download size={20} strokeWidth={1.85} color={colors.textPrimary} />}
                onPress={handleExport}
              />
              <ListRow
                variant="navigation"
                label="Reset to starter recipes"
                subtitle="Restores the 20 starter dishes on this device"
                leftIcon={<RotateCcw size={20} strokeWidth={1.85} color={colors.textPrimary} />}
                onPress={handleReset}
              />
              <ListRow
                variant="navigation"
                label="Support Butterthumb"
                subtitle="Core app is free forever. Optional supporter note."
                leftIcon={<Heart size={20} strokeWidth={1.85} color={colors.textPrimary} />}
                onPress={() => router.push('/paywall')}
              />
            </View>

            <View style={styles.group}>
              <Heading>Preview tools</Heading>
              <ListRow
                variant="navigation"
                label="First-time setup"
                subtitle="Walk through the 3-step kitchen setup"
                onPress={() => router.push('/onboarding')}
              />
              <ListRow
                variant="navigation"
                label="Design system"
                subtitle="Check tokens, buttons, and TheStill"
                leftIcon={<Palette size={20} strokeWidth={1.85} color={colors.textPrimary} />}
                onPress={() => router.push('/design-system')}
              />
            </View>
          </ScrollView>
        )}
      </View>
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
  centerState: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.md,
  },
  scrollContent: {
    paddingHorizontal: SPACING.textMargin,
    paddingTop: SPACING.lg,
    paddingBottom: SPACING.huge,
    gap: SPACING.xxl,
  },
  header: {
    gap: SPACING.sm,
  },
  group: {
    gap: SPACING.xs,
  },
});
