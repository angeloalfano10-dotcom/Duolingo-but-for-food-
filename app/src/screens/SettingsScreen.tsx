import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Share,
  TextInput,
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
import { useButterthumb } from '@/core';
import { useSession } from '@/core/session';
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

function friendlyError(error: unknown, fallback: string): string {
  const code = (error as { code?: string } | null)?.code;
  if (code === 'unavailable' || code === 'offline') return 'Connect to the internet and try again.';
  if (code === 'forbidden') return 'You do not have permission to do that in this household.';
  if (code === 'invalid_input') return 'Check the details and try again.';
  return fallback;
}

function LinkButton({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      style={({ pressed }) => [
        styles.linkButton,
        { opacity: disabled ? 0.45 : pressed ? 0.65 : 1 },
      ]}
    >
      <Caption tone="butter" weight="semibold">
        {label}
      </Caption>
    </Pressable>
  );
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
    pendingCount,
  } = useButterthumb();

  const session = useSession();
  const [status, setStatus] = useState<SettingsState>(initialState);
  const [exportPreview, setExportPreview] = useState<string | null>(null);
  const [linkAddress, setLinkAddress] = useState('');
  const [working, setWorking] = useState(false);
  const [householdName, setHouseholdName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [inviteResult, setInviteResult] = useState<string | null>(null);
  const [accountBusy, setAccountBusy] = useState(false);

  const runAccountAction = async (action: () => Promise<void>, fallback: string) => {
    if (accountBusy) return;
    setAccountBusy(true);
    setExportPreview(null);
    try {
      await action();
    } catch (error) {
      Alert.alert('Could not finish that', friendlyError(error, fallback));
    } finally {
      setAccountBusy(false);
    }
  };

  const handleSwitchHousehold = (id: string) => {
    void runAccountAction(async () => {
      await session.switchHousehold(id);
    }, 'The household could not be opened. Try again.');
  };

  const handleCreateHousehold = () => {
    const name = householdName.trim();
    if (!name) return;
    void runAccountAction(async () => {
      await session.createHousehold(name);
      setHouseholdName('');
    }, 'The household could not be created. Try again.');
  };

  const handleCreateInvite = (address: string) => {
    void runAccountAction(async () => {
      const id = await session.createInvite(address);
      setInviteResult(id);
      setInviteEmail('');
      setExportPreview('Invite created. Share the code with them.');
    }, 'The invite could not be created. Check the email and try again.');
  };

  const handleAcceptInvite = () => {
    const code = inviteCode.trim();
    if (!code) return;
    void runAccountAction(async () => {
      await session.acceptInvite(code);
      setInviteCode('');
      setExportPreview('Joined the household.');
    }, 'That invite code could not be used. Check it and try again.');
  };

  const shareInvite = async (code: string) => {
    try {
      await Share.share({ message: `Join my Butterthumb household. Invite code: ${code}` });
    } catch {
      // User dismissed the share sheet.
    }
  };

  const handleToggleUnits = () => {
    void triggerHaptic('selection');
    updateKitchenProfile({
      defaultUnitSystem:
        kitchenProfile.defaultUnitSystem === 'metric' ? 'cups' : 'metric',
    });
  };

  const handleExport = async () => {
    try {
      const exported = await session.data.exportAccount();
      await Share.share({ message: JSON.stringify(exported, null, 2) });
    } catch { Alert.alert('Export unavailable', 'Connect to the internet and try again.'); }
  };
  const handleSignOut = () => Alert.alert('Sign out?', 'Unsynced changes on this device may be lost. Make sure your list and cooks have synced.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Sign out', style: 'destructive', onPress: () => { void session.signOut().catch(() => Alert.alert('Could not sign out', 'Please try again.')); } },
  ]);

  const handleLink = async (apple: boolean) => {
    if (working) return;
    setWorking(true);
    try {
      if (apple) await session.linkApple?.();
      else await session.linkEmail(linkAddress);
      setExportPreview(apple ? 'Apple account linked.' : 'Check your email to confirm your account.');
    } catch { Alert.alert('Could not link account', 'Your guest data is unchanged. Check your connection or use an unused address.'); }
    finally { setWorking(false); }
  };
  const handleDelete = () => Alert.alert('Delete account permanently?', 'Removes your account, recipes you cooked, and your photos; shared households stay for others. This cannot be undone.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete account', style: 'destructive', onPress: () => {
      void session.deleteAccount().then(result => {
        if (result.status === 'processing') Alert.alert('Deletion processing', 'Your account is still being removed. Tap Delete account again in a moment to confirm it finished.');
      }).catch(() => Alert.alert('Deletion unavailable', 'Your account was not confirmed deleted. Connect and retry.'));
    } },
  ]);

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
              <Heading>Account &amp; household</Heading>
              <ListRow
                variant="navigation"
                label="Account"
                value={session.user.isAnonymous ? 'Guest' : 'Signed in'}
                subtitle={
                  session.user.isAnonymous
                    ? 'Link your account below to keep this cookbook'
                    : session.user.email ?? 'Signed in'
                }
                leftIcon={<Cloud size={20} strokeWidth={1.85} color={colors.textPrimary} />}
                hideChevron
              />
              <ListRow
                variant="navigation"
                label={session.data.household.name}
                value={session.data.household.role === 'owner' ? 'Owner' : 'Member'}
                subtitle="Current household"
                leftIcon={<Users size={20} strokeWidth={1.85} color={colors.textPrimary} />}
                hideChevron
              />
              {session.households
                .filter((household) => household.id !== session.data.household.id)
                .map((household) => (
                  <ListRow
                    key={household.id}
                    variant="navigation"
                    label={household.name}
                    subtitle={household.role === 'owner' ? 'You own this household' : 'You are a member'}
                    value="Switch"
                    onPress={() => handleSwitchHousehold(household.id)}
                  />
                ))}

              <Caption tone="secondary" weight="semibold">
                Start another household
              </Caption>
              <TextInput
                value={householdName}
                onChangeText={setHouseholdName}
                placeholder="Household name"
                accessibilityLabel="New household name"
                placeholderTextColor={colors.textSecondary}
                style={[styles.input, { color: colors.textPrimary, borderBottomColor: colors.glassBorder }]}
              />
              <LinkButton label="Create household" onPress={handleCreateHousehold} disabled={accountBusy || !householdName.trim()} />

              {session.data.household.role === 'owner' ? (
                <>
                  <Caption tone="secondary" weight="semibold">
                    Invite someone to {session.data.household.name}
                  </Caption>
                  <TextInput
                    value={inviteEmail}
                    onChangeText={setInviteEmail}
                    placeholder="Email address"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    accessibilityLabel="Email to invite"
                    placeholderTextColor={colors.textSecondary}
                    style={[styles.input, { color: colors.textPrimary, borderBottomColor: colors.glassBorder }]}
                  />
                  <LinkButton
                    label="Create invite code"
                    onPress={() => handleCreateInvite(inviteEmail)}
                    disabled={accountBusy || !inviteEmail.trim()}
                  />
                </>
              ) : null}

              {inviteResult ? (
                <>
                  <Body selectable>Invite code: {inviteResult}</Body>
                  <LinkButton label="Share invite code" onPress={() => { void shareInvite(inviteResult); }} />
                </>
              ) : null}

              <Caption tone="secondary" weight="semibold">
                Join a household
              </Caption>
              <TextInput
                value={inviteCode}
                onChangeText={setInviteCode}
                placeholder="Paste invite code"
                autoCapitalize="none"
                autoCorrect={false}
                accessibilityLabel="Invite code"
                placeholderTextColor={colors.textSecondary}
                style={[styles.input, { color: colors.textPrimary, borderBottomColor: colors.glassBorder }]}
              />
              <LinkButton label="Join household" onPress={handleAcceptInvite} disabled={accountBusy || !inviteCode.trim()} />
            </View>

            <View style={styles.group}>
              <Heading>Your data</Heading>
              <ListRow
                variant="navigation"
                label="Sync status"
                value={session.connected ? 'Online' : 'Offline'}
                subtitle={pendingCount ? pendingCount + " queued changes" : session.data.household.name}
                leftIcon={<Cloud size={20} strokeWidth={1.85} color={colors.textPrimary} />}
                hideChevron
              />
              <ListRow
                variant="navigation"
                label="Export account data"
                subtitle={`${dishes.length} dishes · ${versions.length} versions · always free JSON`}
                leftIcon={<Download size={20} strokeWidth={1.85} color={colors.textPrimary} />}
                onPress={handleExport}
              />
              {session.user.isAnonymous ? <>
                <Body>Keep this cookbook by linking your guest account.</Body>
                <TextInput value={linkAddress} onChangeText={setLinkAddress} placeholder="Email address"
                  keyboardType="email-address" autoCapitalize="none" accessibilityLabel="Email to link"
                  placeholderTextColor={colors.textSecondary} style={{ color: colors.textPrimary, minHeight: 44 }} />
                <PrimaryButton label="Link email" loading={working} disabled={!linkAddress.trim()} onPress={() => { void handleLink(false); }} />
                {session.linkApple ? <PrimaryButton label="Link Apple account" disabled={working} onPress={() => { void handleLink(true); }} /> : null}
              </> : null}
              <ListRow
                variant="navigation"
                label="Sign out"
                subtitle={session.user.isAnonymous ? 'Guest account — sign out may lose access; saved data on this phone is cleared' : 'Clears saved data on this phone'}
                onPress={handleSignOut}
              />
              <ListRow variant="navigation" label="Delete account" subtitle="Removes your account, recipes you cooked and photos. Shared households stay for others." onPress={handleDelete} />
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
  input: {
    minHeight: 50,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.55)',
    paddingHorizontal: 15,
    paddingVertical: 10,
  },
  linkButton: {
    minHeight: SIZES.minTouchTarget,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
});
