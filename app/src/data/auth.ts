// Authentication wrapper around the real Supabase Auth session.
// Apple sign-in receives the identity token from expo-apple-authentication; email sign-in uses
// Supabase magic links. The app owns the native Apple sheet and deep-link listener and passes
// results into these methods.

import { DataError, fromRemoteError } from './errors.ts';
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

export interface AuthService {
  current(): Promise<SessionUser | null>;
  require(): Promise<SessionUser>;
  signInWithApple(input: AppleSignInInput): Promise<void>;
  signInAnonymously(): Promise<SessionUser>;
  sendEmailLink(email: string, redirectTo: string): Promise<void>;
  completeEmailLink(urlOrCode: string): Promise<void>;
  signOut(): Promise<void>;
  onChange(listener: (user: SessionUser | null) => void): () => void;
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

export function createAuthService(client: DataClient): AuthService {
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
      const clean = email.trim().toLowerCase();
      if (clean === '' || !clean.includes('@')) {
        throw new DataError('invalid_input', 'Enter a valid email address.');
      }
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
      let code: string | null = null;
      let accessToken: string | null = null;
      let refreshToken: string | null = null;
      let errorDescription: string | null = null;

      try {
        const url = new URL(raw);
        code = url.searchParams.get('code');
        const hash = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
        const hashParams = new URLSearchParams(hash);
        accessToken = url.searchParams.get('access_token') ?? hashParams.get('access_token');
        refreshToken = url.searchParams.get('refresh_token') ?? hashParams.get('refresh_token');
        errorDescription = url.searchParams.get('error_description') ?? hashParams.get('error_description');
      } catch {
        if (/^[a-zA-Z0-9_-]{10,}$/.test(raw)) code = raw;
        else throw new DataError('invalid_input', 'That sign-in link could not be read.');
      }

      if (errorDescription) throw new DataError('invalid_input', errorDescription);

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

    async signOut() {
      let result: { error?: unknown };
      try {
        result = await client.auth.signOut();
      } catch (error) {
        unwrapError(error, 'Could not sign out.');
      }
      if (result?.error) throw fromRemoteError(result.error, 'Could not sign out.');
    },

    onChange(listener) {
      const subscription = client.auth.onAuthStateChange((_event: string, session: unknown) => {
        listener(sessionUser(session));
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
