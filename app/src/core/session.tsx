
// App-owned native runtime. No service credentials, fixture fallback, or direct table writes.
import 'react-native-url-polyfill/auto';
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image as NativeImage, Linking, Platform, StyleSheet, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import { Image as ExpoImage } from 'expo-image';
import * as ImageManipulator from 'expo-image-manipulator';
import * as Network from 'expo-network';
import { openDatabaseSync } from 'expo-sqlite';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Caption, DinnerBackdrop, Display, PrimaryButton, SPACING, useDinnerTheme } from '@/ui';
import {
  asDataClient, createAuthService, createDataService, createPhotoCache, createPhotoUploader,
  DataError, expoPhotoFiles, getGroceryDataService, setGroceryDataService, type DataService, type Household, type SessionUser, type SQLite,
} from '../data';
import { bindBillingActor, unbindBillingActor } from './billing';

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();
const redirect = 'butterthumb://auth';
const client = URL && KEY ? createClient(URL, KEY, {
  auth: { flowType: 'pkce', storage: AsyncStorage, persistSession: true, autoRefreshToken: true,
    detectSessionInUrl: false },
}) : null;
const auth = client ? createAuthService(asDataClient(client)) : null;

async function readJpegBase64(uri: string): Promise<string> {
  const { width, height } = await NativeImage.getSize(uri);
  const longest = Math.max(width, height);
  if (!Number.isFinite(longest) || longest <= 0) throw new Error('Could not read photo dimensions.');
  const actions: ImageManipulator.Action[] = longest > 1600
    ? [{ resize: width >= height ? { width: 1600 } : { height: 1600 } }] : [];
  const result = await ImageManipulator.manipulateAsync(uri, actions, {
    compress: 0.7, format: ImageManipulator.SaveFormat.JPEG, base64: true,
  });
  try {
    if (!result.base64) throw new Error('Could not read the selected photo.');
    return result.base64;
  } finally {
    if (result.uri !== uri) await FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => undefined);
  }
}

interface SessionValue {
  data: DataService;
  user: SessionUser;
  connected: boolean;
  households: Household[];
  switchHousehold: (householdId: string) => Promise<void>;
  createHousehold: (name: string) => Promise<void>;
  createInvite: (email: string) => Promise<string>;
  acceptInvite: (inviteId: string) => Promise<void>;
  refreshHouseholds: () => Promise<void>;
  permitLook: () => void;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<{status: 'deleted' | 'processing'}>;
  linkEmail: (email: string) => Promise<void>;
  linkApple: (() => Promise<void>) | null;
}
const Context = createContext<SessionValue | null>(null);
export function useSession(): SessionValue {
  const value = useContext(Context);
  if (!value) throw new Error('No active household session.');
  return value;
}

function householdPrefKey(actorId: string): string {
  return `butterthumb:ui:${actorId}:household`;
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const { colors } = useDinnerTheme();
  const [user, setUser] = useState<SessionUser | null | undefined>(undefined);
  const [data, setData] = useState<DataService | null>(null);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [email, setEmail] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [apple, setApple] = useState(false);
  const [households, setHouseholds] = useState<Household[]>([]);
  const [householdChoice, setHouseholdChoice] = useState<{ actorId: string; id?: string } | null>(null);
  const actor = useRef<SessionUser | null>(null);
  const online = useRef(true);
  const consent = useRef(false);
  const reconnect = useRef(new Set<() => void>());
  const dataRef = useRef<DataService | null>(null);
  const dbRef = useRef<ReturnType<typeof openDatabaseSync> | null>(null);

  useEffect(() => {
    if (!auth) return;
    let alive = true;
    const update = (next: SessionUser | null) => {
      if (!alive) return;
      if (actor.current?.actorId !== next?.actorId) consent.current = false;
      actor.current = next;
      setUser(next);
    };
    const unsubscribe = auth.onChange(update);
    void auth.current().then(update).catch(() => {
      if (alive) { setError('Could not check your account. Try again.'); setUser(null); }
    });
    const handleLink = (url: string) => {
      if (!url.startsWith(redirect + '?') && !url.startsWith(redirect + '#')) return;
      const complete = actor.current?.isAnonymous ? auth.completeEmailChange(url) : auth.completeEmailLink(url);
      void complete.then(async () => {
        const next = await auth.current().catch(() => null);
        if (alive && next) { actor.current = next; setUser(next); }
      }).catch(() => {
        if (alive) setError('That sign-in link could not be used. Request a new one.');
      });
    };
    const links = Linking.addEventListener('url', ({ url }) => handleLink(url));
    void Linking.getInitialURL().then(url => { if (url && alive) handleLink(url); });
    if (Platform.OS === 'ios') void AppleAuthentication.isAvailableAsync().then(v => { if (alive) setApple(v); });
    return () => { alive = false; unsubscribe(); links.remove(); };
  }, []);

  useEffect(() => {
    const update = (state: Network.NetworkState) => {
      const next = state.isConnected !== false && state.isInternetReachable !== false;
      const woke = !online.current && next;
      online.current = next;
      setConnected(next);
      if (woke) for (const listener of reconnect.current) listener();
    };
    const sub = Network.addNetworkStateListener(update);
    void Network.getNetworkStateAsync().then(update).catch(() => undefined);
    return () => sub.remove();
  }, []);

  const userId = user?.actorId;
  // Restore the last chosen household per account before building the data service.
  useEffect(() => {
    let alive = true;
    if (!userId) {
      setHouseholdChoice(null);
      setHouseholds([]);
      return () => { alive = false; };
    }
    void AsyncStorage.getItem(householdPrefKey(userId)).then(stored => {
      if (!alive) return;
      const saved = stored?.trim();
      setHouseholdChoice(saved ? { actorId: userId, id: saved } : { actorId: userId });
    }).catch(() => { if (alive) setHouseholdChoice({ actorId: userId }); });
    return () => { alive = false; };
  }, [userId]);

  const selectionReady = Boolean(userId) && householdChoice?.actorId === userId;
  const selectedHouseholdId = selectionReady ? householdChoice?.id : undefined;
  useEffect(() => {
    setData(null);
    if (!client || !userId || !URL || !KEY || !selectionReady) return;
    let alive = true;
    let service: DataService | undefined;
    setError('');
    setNotice('');
    void (async () => {
      try {
        const network = await Network.getNetworkStateAsync().catch(() => undefined);
        if (!alive) return;
        if (network) {
          online.current = network.isConnected !== false && network.isInternetReachable !== false;
          setConnected(online.current);
        }
        dbRef.current ??= openDatabaseSync('butterthumb.db');
        const built = await createDataService({
          client, appState: AppState,
          householdId: selectedHouseholdId,
          newId: () => Crypto.randomUUID(),
          readPhoto: async uri => ({ base64: await readJpegBase64(uri), mediaType: 'image/jpeg' }),
          photoConsent: () => consent.current,
          photoUploader: context => createPhotoUploader({
            endpoint: URL + '/functions/v1/photo-upload', anonKey: KEY, householdId: context.household.id,
            accessToken: () => actor.current?.accessToken ?? '', actor: context.actor, currentActor: context.currentActor,
            readBase64: async uri => FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 }),
          }),
          offline: {
            db: dbRef.current as unknown as SQLite,
            photos: context => createPhotoCache({
              actor: context.actor, household: context.household.id, files: expoPhotoFiles(FileSystem),
              toJpeg: async uri => await readJpegBase64(uri),
            }),
            online: () => online.current,
            sessionActor: () => actor.current?.actorId ?? null,
            subscribeReconnect: listener => {
              reconnect.current.add(listener);
              return () => { reconnect.current.delete(listener); };
            },
          },
        });
        service = built;
        if (!alive || actor.current?.actorId !== userId) { built.dispose(); return; }
        const listed = await built.households.list().catch((): Household[] => [built.household]);
        if (!alive || actor.current?.actorId !== userId) { built.dispose(); return; }
        dataRef.current = built;
        setGroceryDataService(built);
        setHouseholds(listed);
        void AsyncStorage.setItem(householdPrefKey(userId), built.household.id).catch(() => undefined);
        void bindBillingActor(userId).catch(() => undefined);
        setData(built);
      } catch (failure) {
        if (!alive) return;
        if (selectedHouseholdId && failure instanceof DataError && failure.code === 'no_household') {
          // The saved household is no longer available to this account; fall back to the default.
          void AsyncStorage.removeItem(householdPrefKey(userId)).catch(() => undefined);
          setHouseholdChoice({ actorId: userId });
          return;
        }
        setError('Could not open your household. Connect to the internet and try again.');
      }
    })();
    return () => {
      alive = false;
      service?.dispose();
      if (service && getGroceryDataService() === service) setGroceryDataService(null);
      if (dataRef.current === service) dataRef.current = null;
    };
  }, [userId, retry, selectionReady, selectedHouseholdId]);

  function perform(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    void action().catch(() => setError('Could not complete sign-in. Check your connection and try again.')).finally(() => setBusy(false));
  }
  async function clearUiPrefs(service: DataService) {
    const prefix = 'butterthumb:ui:' + service.user.actorId + ':';
    const keys = (await AsyncStorage.getAllKeys()).filter(key => key.startsWith(prefix));
    if (keys.length) await AsyncStorage.multiRemove(keys);
    // Signed images must not remain in the shared native image cache after account removal.
    await Promise.allSettled([ExpoImage.clearDiskCache(), ExpoImage.clearMemoryCache()]);
  }
  const signOut = async () => {
    const service = dataRef.current;
    if (!service) return;
    try {
      await service.signOut({ local: !online.current });
    } catch {
      await service.signOut({ local: true }).catch(() => undefined);
    }
    dataRef.current = null;
    if (getGroceryDataService() === service) setGroceryDataService(null);
    setData(null);
    setHouseholds([]);
    setHouseholdChoice(null);
    void unbindBillingActor();
    await clearUiPrefs(service);
  };
  const deleteAccount = async () => {
    const service = dataRef.current;
    if (!service) throw new Error('No session.');
    const result = await service.deleteAccount();
    if (result.status === 'deleted') {
      dataRef.current = null;
      if (getGroceryDataService() === service) setGroceryDataService(null);
      setData(null);
      setHouseholds([]);
      setHouseholdChoice(null);
      void unbindBillingActor();
      await clearUiPrefs(service);
      await service.auth.signOut({ local: true }).catch(() => undefined);
    }
    return result;
  };
  const switchHousehold = async (householdId: string) => {
    const service = dataRef.current;
    if (!service || !userId) return;
    if (service.household.id === householdId) return;
    await AsyncStorage.setItem(householdPrefKey(userId), householdId);
    setHouseholdChoice({ actorId: userId, id: householdId });
  };
  const createHousehold = async (name: string) => {
    const service = dataRef.current;
    const clean = name.trim();
    if (!service || !userId) throw new Error('No session.');
    if (clean === '') throw new Error('Give the household a name.');
    const id = await service.households.create(clean);
    await switchHousehold(id);
  };
  const createInvite = async (address: string) => {
    const service = dataRef.current;
    if (!service) throw new Error('No session.');
    return await service.households.createInvite(service.household.id, address);
  };
  const acceptInvite = async (inviteId: string) => {
    const service = dataRef.current;
    if (!service || !userId) throw new Error('No session.');
    const id = await service.households.acceptInvite(inviteId.trim());
    await switchHousehold(id);
  };
  const refreshHouseholds = async () => {
    const service = dataRef.current;
    if (!service) return;
    setHouseholds(await service.households.list());
  };
  const linkEmail = async (address: string) => {
    if (!auth || !actor.current?.isAnonymous) throw new Error('Not a guest account.');
    await auth.linkEmail(address, redirect);
    const next = await auth.current().catch(() => null);
    if (next) { actor.current = next; setUser(next); }
  };
  const linkApple = apple ? async () => {
    if (!auth || !actor.current?.isAnonymous) throw new Error('Not a guest account.');
    const nonce = Crypto.randomUUID();
    const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
    const credential = await AppleAuthentication.signInAsync({ nonce: hash, requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL] });
    if (!credential.identityToken) throw new Error('No Apple token.');
    const linked = await auth.linkWithApple({ identityToken: credential.identityToken, nonce });
    actor.current = linked;
    setUser(linked);
  } : null;

  if (data && user && data.user.actorId === user.actorId) {
    return <Context.Provider value={{
      data, user, connected, households, switchHousehold, createHousehold, createInvite, acceptInvite,
      refreshHouseholds, permitLook: () => { consent.current = true; }, signOut, deleteAccount, linkEmail, linkApple,
    }}>
      {children}
    </Context.Provider>;
  }
  return (
    <DinnerBackdrop>
      <SafeAreaView style={styles.container}>
        <View style={styles.panel}>
          <Display>Butterthumb</Display>
          {!client ? <Body>Butterthumb is not configured yet. Add the public Supabase URL and anon key to open your household.</Body> :
          user === undefined || (user && !error) ? <><ActivityIndicator color={colors.textPrimary} /><Body>Opening your household…</Body></> :
          user ? <><Body>{error}</Body><PrimaryButton label="Try again" onPress={() => setRetry(v => v + 1)} /></> :
          <>
            <Body>Your family's cookbook, together.</Body>
            <PrimaryButton label="Cook without an account" loading={busy} onPress={() => perform(async () => { await auth!.signInAnonymously(); })} />
            {apple && <PrimaryButton label="Continue with Apple" disabled={busy} onPress={() => perform(async () => {
              const nonce = Crypto.randomUUID();
              const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
              const credential = await AppleAuthentication.signInAsync({ nonce: hashedNonce, requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL] });
              if (!credential.identityToken) throw new Error('No Apple token.');
              await auth!.signInWithApple({ identityToken: credential.identityToken, nonce });
            })} />}
            <TextInput accessibilityLabel="Email address" autoCapitalize="none" keyboardType="email-address" autoComplete="email" placeholder="Email address"
              placeholderTextColor={colors.textSecondary} style={[styles.input, { color: colors.textPrimary, borderColor: colors.glassBorder }]} value={email} onChangeText={setEmail} />
            <PrimaryButton label="Send sign-in link" disabled={busy || !email.trim()} onPress={() => perform(async () => {
              await auth!.sendEmailLink(email, redirect);
              setNotice('Check your email for a sign-in link.');
            })} />
            {notice ? <Caption>{notice}</Caption> : null}
            {error ? <Body>{error}</Body> : null}
          </>}
        </View>
      </SafeAreaView>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: SPACING.textMargin },
  panel: { gap: SPACING.lg },
  input: { borderRadius: 17, paddingHorizontal: 15, paddingVertical: 12, minHeight: 50, backgroundColor: 'rgba(255,255,255,0.55)', fontSize: 18 },
});
