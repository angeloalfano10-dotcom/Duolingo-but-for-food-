// Authentication wrapper around the real Supabase Auth session.
// Apple sign-in receives the identity token from expo-apple-authentication; email sign-in uses
// Supabase magic links. The app owns the native Apple sheet and deep-link listener and passes
// results into these methods.
//
// Anonymous "Try it first" sessions are upgraded in place (same user id, so households and
// recipes stay attached): Apple via auth.linkIdentity + refresh, email via auth.updateUser +
// email-change confirmation. If the email/identity already belongs to another account, the
// server returns email_exists / identity_already_exists and the app signs in to that account.

import { DataError, errorCode, errorMessage, fromRemoteError } from './errors.ts';
import type { DataClient } from './supabase-client.ts';

export interface SessionUser {
  actorId: string;
  email?: string;
  accessToken?: string;
  isAnonymous?: boolean;
}

export interface AppleSignInInput {
  identityToken: string;
  nonce?: string;
}

export type AuthStateListener = (user: SessionUser | null, event?: string) => void;

export interface AuthService {
  current(): Promise<SessionUser | null>;
  require(): Promise<SessionUser>;
  signInWithApple(input: AppleSignInInput): Promise<void>;
  signInAnonymously(): Promise<SessionUser>;
  sendEmailLink(email: string, redirectTo: string): Promise<void>;
  completeEmailLink(urlOrCode: string): Promise<void>;
  /** Upgrade the signed-in guest to a permanent Apple account without changing its user id. */
  linkWithApple(input: AppleSignInInput): Promise<SessionUser>;
  /** Start upgrading the guest with an email address (confirmation link/code is then verified). */
  linkEmail(email: string, redirectTo?: string): Promise<{ email: string; pendingConfirmation: boolean }>;
  /** Confirm an email change with its 6-digit code (when the project shows tokens in emails). */
  verifyEmailChange(email: string, token: string): Promise<SessionUser>;
  /** Finish an email-change confirmation deep link/code for a guest account. */
  completeEmailChange(urlOrCode: string, email?: string): Promise<SessionUser>;
  /** Refresh the access token (concurrent callers share one refresh request). */
  refresh(): Promise<SessionUser | null>;
  signOut(options?: { local?: boolean }): Promise<void>;
  onChange(listener: AuthStateListener): () => void;
}

function sessionUser(session: unknown): SessionUser | null {
  if (!session || typeof session !== 'object') return null;
  const value = session as {
    access_token?: unknown;
    user?: { id?: unknown; email?: unknown; is_anonymous?: unknown } | null;
  };
  const id = value.user?.id;
  if (typeof id !== 'string' || id.trim() === '') return null;
  const user: SessionUser = { actorId: id };
  if (typeof value.user?.email === 'string') user.email = value.user.email;
  if (typeof value.access_token === 'string') user.accessToken = value.access_token;
  if (value.user?.is_anonymous === true) user.isAnonymous = true;
  return user;
}

function unwrapError(error: unknown, fallback: string): never {
  throw fromRemoteError(error, fallback);
}

function mapLinkError(error: unknown, fallback: string): never {
  const code = errorCode(error);
  if (
    code === 'email_exists'
    || code === 'identity_already_exists'
    || code === 'identity_already_linked'
    || code === 'user_already_exists'
    || code === 'manual_linking_disabled'
  ) {
    throw new DataError('conflict', errorMessage(error, fallback), {
      status: 409,
      remoteCode: code,
      cause: error,
    });
  }
  throw fromRemoteError(error, fallback);
}

function decodePart(value: string): string {
  const spaced = value.replace(/\+/g, ' ');
  try {
    return decodeURIComponent(spaced);
  } catch {
    return spaced;
  }
}

// Hermes/React Native's URL implementation is incomplete, so deep-link parameters are parsed
// without URL/URLSearchParams: query and hash segments are split by hand.
function parseAuthParams(raw: string): Record<string, string> {
  const values: Record<string, string> = {};
  const add = (segment: string) => {
    for (const pair of segment.split('&')) {
      if (pair === '') continue;
      const index = pair.indexOf('=');
      const key = decodePart(index >= 0 ? pair.slice(0, index) : pair);
      if (key === '' || key in values) continue;
      values[key] = decodePart(index >= 0 ? pair.slice(index + 1) : '');
    }
  };
  const hashIndex = raw.indexOf('#');
  const beforeHash = hashIndex >= 0 ? raw.slice(0, hashIndex) : raw;
  const hash = hashIndex >= 0 ? raw.slice(hashIndex + 1) : '';
  const queryIndex = beforeHash.indexOf('?');
  if (queryIndex >= 0) add(beforeHash.slice(queryIndex + 1));
  add(hash);
  return values;
}

function validEmail(raw: string): string {
  const clean = raw.trim().toLowerCase();
  if (clean === '' || !clean.includes('@') || clean.startsWith('@') || clean.endsWith('@')) {
    throw new DataError('invalid_input', 'Enter a valid email address.');
  }
  return clean;
}

export function createAuthService(client: DataClient): AuthService {
  let refreshInFlight: Promise<SessionUser | null> | null = null;

  async function current(): Promise<SessionUser | null> {
    let result: { data?: unknown; error?: unknown };
    try {
      result = await client.auth.getSession();
    } catch (error) {
      unwrapError(error, 'Could not check the signed-in account.');
    }
    if (result?.error) throw fromRemoteError(result.error, 'Could not check the signed-in account.');
    const data = result?.data as { session?: unknown } | undefined;
    return sessionUser(data?.session);
  }

  function refresh(): Promise<SessionUser | null> {
    if (refreshInFlight) return refreshInFlight;
    const pending = (async () => {
      const refreshSession = client.auth?.refreshSession;
      if (typeof refreshSession !== 'function') {
        return await current();
      }
      let result: { data?: unknown; error?: unknown };
      try {
        result = await refreshSession.call(client.auth);
      } catch (error) {
        unwrapError(error, 'Could not refresh the session.');
      }
      if (result?.error) throw fromRemoteError(result.error, 'Could not refresh the session.');
      const data = result?.data as { session?: unknown } | undefined;
      return sessionUser(data?.session);
    })();
    refreshInFlight = pending;
    const clear = () => {
      if (refreshInFlight === pending) refreshInFlight = null;
    };
    pending.then(clear, clear);
    return pending;
  }

  async function requireGuest(): Promise<SessionUser> {
    const user = await current();
    if (!user) throw new DataError('unauthenticated', 'Sign in first.');
    if (!user.isAnonymous) {
      throw new DataError('invalid_input', 'Only a guest account can be linked this way.');
    }
    return user;
  }

  async function userAfterAuth(result: { data?: unknown; error?: unknown }, fallback: string): Promise<SessionUser> {
    if (result?.error) throw fromRemoteError(result.error, fallback);
    const data = result?.data as { session?: unknown } | undefined;
    const direct = sessionUser(data?.session);
    try {
      const refreshed = await refresh();
      if (refreshed) return refreshed;
    } catch {
      // Fall back to the session returned by the confirmation call if refreshing failed offline.
    }
    if (direct) return direct;
    throw new DataError('unavailable', fallback);
  }

  async function verifyOtpCall(params: Record<string, unknown>): Promise<{ data?: unknown; error?: unknown }> {
    const verifyOtp = client.auth?.verifyOtp;
    if (typeof verifyOtp !== 'function') {
      throw new DataError('unavailable', 'This sign-in confirmation cannot run on this runtime.');
    }
    try {
      return await verifyOtp.call(client.auth, params);
    } catch (error) {
      return unwrapError(error, 'The email change could not be confirmed.');
    }
  }

  async function verifyEmailChange(email: string, token: string): Promise<SessionUser> {
    const clean = validEmail(email);
    const code = typeof token === 'string' ? token.trim() : '';
    if (!/^\d{4,10}$/.test(code)) {
      throw new DataError('invalid_input', 'Enter the code from the confirmation email.');
    }
    const result = await verifyOtpCall({ email: clean, token: code, type: 'email_change' });
    return await userAfterAuth(result, 'The email change could not be confirmed.');
  }

  return {
    current,

    async require() {
      const user = await current();
      if (!user) throw new DataError('unauthenticated', 'Sign in first.');
      return user;
    },

    async signInWithApple({ identityToken, nonce }) {
      if (typeof identityToken !== 'string' || identityToken.trim() === '') {
        throw new DataError('invalid_input', 'Apple did not return a sign-in token.');
      }
      let result: { error?: unknown };
      try {
        result = await client.auth.signInWithIdToken({
          provider: 'apple',
          token: identityToken,
          ...(nonce ? { nonce } : {}),
        });
      } catch (error) {
        unwrapError(error, 'Could not sign in with Apple.');
      }
      if (result?.error) throw fromRemoteError(result.error, 'Could not sign in with Apple.');
    },

    async signInAnonymously() {
      let result: { data?: unknown; error?: unknown };
      try {
        result = await client.auth.signInAnonymously();
      } catch (error) {
        unwrapError(error, 'Could not start a guest session.');
      }
      if (result?.error) throw fromRemoteError(result.error, 'Could not start a guest session.');
      const data = result?.data as { session?: unknown; user?: unknown } | undefined;
      const user = sessionUser(data?.session) ?? (data?.user ? sessionUser({ user: data.user }) : null);
      if (!user) throw new DataError('unavailable', 'No guest session was created.');
      return user;
    },

    async sendEmailLink(email, redirectTo) {
      const clean = validEmail(email);
      let result: { error?: unknown };
      try {
        result = await client.auth.signInWithOtp({
          email: clean,
          options: { emailRedirectTo: redirectTo, shouldCreateUser: true },
        });
      } catch (error) {
        unwrapError(error, 'Could not send the sign-in link.');
      }
      if (result?.error) throw fromRemoteError(result.error, 'Could not send the sign-in link.');
    },

    async completeEmailLink(urlOrCode) {
      const raw = urlOrCode.trim();
      if (raw === '') throw new DataError('invalid_input', 'The sign-in link is empty.');
      const params = parseAuthParams(raw);
      const errorDescription = params.error_description ?? params.error ?? null;
      if (errorDescription) throw new DataError('invalid_input', errorDescription);

      const accessToken = params.access_token ?? null;
      const refreshToken = params.refresh_token ?? null;
      let code = params.code ?? null;
      if (!code && Object.keys(params).length === 0 && /^[a-zA-Z0-9_-]{10,}$/.test(raw)) {
        code = raw;
      }

      if (accessToken && refreshToken) {
        const setSession = client.auth?.setSession;
        if (typeof setSession !== 'function') {
          throw new DataError('unavailable', 'This sign-in link cannot be completed on this runtime.');
        }
        const result = await setSession.call(client.auth, { access_token: accessToken, refresh_token: refreshToken });
        if (result?.error) throw fromRemoteError(result.error, 'The sign-in link has expired.');
        return;
      }
      if (code) {
        const result = await client.auth.exchangeCodeForSession(code);
        if (result?.error) throw fromRemoteError(result.error, 'The sign-in link has expired.');
        return;
      }
      throw new DataError('invalid_input', 'That sign-in link has expired or is incomplete.');
    },

    async linkWithApple({ identityToken, nonce }) {
      if (typeof identityToken !== 'string' || identityToken.trim() === '') {
        throw new DataError('invalid_input', 'Apple did not return a sign-in token.');
      }
      await requireGuest();
      const linkIdentity = client.auth?.linkIdentity;
      if (typeof linkIdentity !== 'function') {
        throw new DataError('unavailable', 'Linking Apple needs supabase-js with linkIdentity.');
      }
      let result: { data?: unknown; error?: unknown };
      try {
        result = await linkIdentity.call(client.auth, {
          provider: 'apple',
          token: identityToken.trim(),
          ...(nonce ? { nonce } : {}),
        });
      } catch (error) {
        mapLinkError(error, 'Could not link Apple to this guest account.');
      }
      if (result?.error) mapLinkError(result.error, 'Could not link Apple to this guest account.');
      const data = result?.data as { session?: unknown } | undefined;
      const direct = sessionUser(data?.session);
      let user: SessionUser | null = null;
      try {
        user = await refresh();
      } catch (error) {
        if (!direct) throw error;
      }
      user ??= direct;
      if (!user) throw new DataError('unavailable', 'No session was returned after linking Apple.');
      if (user.isAnonymous) {
        try {
          const again = await refresh();
          if (again && !again.isAnonymous) return again;
        } catch {
          // Report the upgrade state below.
        }
        throw new DataError(
          'unavailable',
          'Apple was linked, but the guest session has not been upgraded yet. Refresh and try again.',
        );
      }
      return user;
    },

    async linkEmail(email, redirectTo) {
      const clean = validEmail(email);
      await requireGuest();
      const updateUser = client.auth?.updateUser;
      if (typeof updateUser !== 'function') {
        throw new DataError('unavailable', 'Email linking needs supabase-js with updateUser.');
      }
      let result: { data?: unknown; error?: unknown };
      try {
        result = await updateUser.call(
          client.auth,
          { email: clean },
          redirectTo ? { emailRedirectTo: redirectTo } : undefined,
        );
      } catch (error) {
        mapLinkError(error, 'Could not link this email to the guest account.');
      }
      if (result?.error) mapLinkError(result.error, 'Could not link this email to the guest account.');
      const data = result?.data as { user?: unknown } | undefined;
      const rawUser = data?.user && typeof data.user === 'object'
        ? data.user as { is_anonymous?: unknown }
        : null;
      const pendingConfirmation = rawUser ? rawUser.is_anonymous !== false : true;
      if (!pendingConfirmation) {
        try {
          await refresh();
        } catch {
          // The link succeeded; the next request still refreshes the session on 401.
        }
      }
      return { email: clean, pendingConfirmation };
    },

    verifyEmailChange,

    async completeEmailChange(urlOrCode, email) {
      const raw = urlOrCode.trim();
      if (raw === '') throw new DataError('invalid_input', 'The confirmation link is empty.');
      const params = parseAuthParams(raw);
      const errorDescription = params.error_description ?? params.error ?? null;
      if (errorDescription) throw new DataError('invalid_input', errorDescription);
      const cleanEmail = email ? validEmail(email) : undefined;

      if (params.access_token && params.refresh_token) {
        const setSession = client.auth?.setSession;
        if (typeof setSession !== 'function') {
          throw new DataError('unavailable', 'This confirmation cannot be completed on this runtime.');
        }
        let result: { data?: unknown; error?: unknown };
        try {
          result = await setSession.call(client.auth, {
            access_token: params.access_token,
            refresh_token: params.refresh_token,
          });
        } catch (error) {
          unwrapError(error, 'The confirmation link has expired.');
        }
        return await userAfterAuth(result, 'The email change could not be confirmed.');
      }

      if (params.token_hash) {
        const type = params.type && params.type.trim() !== '' ? params.type.trim() : 'email_change';
        const result = await verifyOtpCall({
          token_hash: params.token_hash,
          type,
          ...(cleanEmail ? { email: cleanEmail } : {}),
        });
        return await userAfterAuth(result, 'The email change could not be confirmed.');
      }

      if (params.code) {
        let result: { data?: unknown; error?: unknown };
        try {
          result = await client.auth.exchangeCodeForSession(params.code);
        } catch (error) {
          unwrapError(error, 'The confirmation link has expired.');
        }
        return await userAfterAuth(result, 'The email change could not be confirmed.');
      }

      if (cleanEmail && /^\d{4,10}$/.test(raw)) {
        return await verifyEmailChange(cleanEmail, raw);
      }
      throw new DataError('invalid_input', 'That confirmation link has expired or is incomplete.');
    },

    refresh,

    async signOut(options) {
      if (refreshInFlight) {
        try {
          await refreshInFlight;
        } catch {
          // A failed refresh must not stop local sign-out.
        }
      }
      let result: { error?: unknown };
      try {
        result = options?.local
          ? await client.auth.signOut({ scope: 'local' })
          : await client.auth.signOut();
      } catch (error) {
        unwrapError(error, 'Could not sign out.');
      }
      if (result?.error) throw fromRemoteError(result.error, 'Could not sign out.');
    },

    onChange(listener) {
      const subscription = client.auth.onAuthStateChange((event: string, session: unknown) => {
        listener(sessionUser(session), event);
      });
      return () => {
        try {
          subscription?.data?.subscription?.unsubscribe?.();
        } catch {
          // Already unsubscribed.
        }
      };
    },
  };
}
