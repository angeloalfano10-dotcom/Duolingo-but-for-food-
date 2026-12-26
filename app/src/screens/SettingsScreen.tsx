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
  Download,
  Moon,
  Palette,
  Sparkles,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Body,
  Caption,
  DinnerBackdrop,
  Display,
  Heading,
  IconCircleButton,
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
 * S12 — Settings.
 * Card-free, divider-free navigation rows using BRAND.md v4.2 tokens and spacing.
 * Privacy export/deletion are UI triggers only (backend belongs to ChatGPT C11).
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

  const [status, setStatus] = useState<SettingsState>(initialState);
  const [notice, setNotice] = useState<string | null>(null);

  const handleExport = () => {
    void triggerHaptic('selection');
    setNotice('Export request placeholder — downloads all recipes and photos once C11 connects.');
  };

  const handleDeleteAccount = () => {
    void triggerHaptic('warning');
    Alert.alert(
      'Delete account?',
      'This will remove your recipes, photos, and household data once backend C11 is wired up.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            setNotice('Account deletion placeholder — nothing was deleted in this preview.'),
        },
      ]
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
              Appearance and local prefs still work. Account changes wait until you reconnect.
            </Body>
            <PrimaryButton label="Back" onPress={() => router.back()} />
          </View>
        ) : status === 'empty' ? (
          <View style={styles.centerState}>
            <Display>Nothing here yet</Display>
            <Body tone="secondary">Sign in during setup to manage your household and plan.</Body>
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
              {notice ? <Caption tone="butter">{notice}</Caption> : null}
            </View>

            <View style={styles.group}>
              <Heading>Kitchen</Heading>
              <ListRow
                variant="navigation"
                label="Who's in tonight"
                subtitle="People, dislikes, and typed allergies"
                leftIcon={<Users size={20} strokeWidth={1.85} color={colors.textPrimary} />}
                onPress={() => router.push('/table')}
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
              <Heading>Plan &amp; privacy</Heading>
              <ListRow
                variant="navigation"
                label="Manage subscription"
                subtitle="Free preview · Butterthumb Plus"
                leftIcon={<Sparkles size={20} strokeWidth={1.85} color={colors.textPrimary} />}
                onPress={() => router.push('/paywall')}
              />
              <ListRow
                variant="navigation"
                label="Export my recipes"
                subtitle="Recipes, versions, and photos"
                leftIcon={<Download size={20} strokeWidth={1.85} color={colors.textPrimary} />}
                onPress={handleExport}
              />
              <ListRow
                variant="navigation"
                label="Delete account"
                subtitle="Removes all household data and photos"
                leftIcon={<Trash2 size={20} strokeWidth={1.85} color={colors.textPrimary} />}
                onPress={handleDeleteAccount}
              />
            </View>

            <View style={styles.group}>
              <Heading>Preview tools</Heading>
              <ListRow
                variant="navigation"
                label="First-time setup"
                subtitle="Walk through the 2-minute onboarding"
                onPress={() => router.push('/onboarding')}
              />
              <ListRow
                variant="navigation"
                label="UI kit and design system"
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
