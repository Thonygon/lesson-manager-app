import { signupSource } from '@/lib/signup-source';
import type { Session } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { Platform } from 'react-native';

import { readNativeAuthCallback, exchangeNativeAuthCode } from '@/lib/native-auth-callback';
import { authSessionTransition } from '@/lib/auth-session-transition';
import { supabase } from '@/lib/supabase';
import type { AuthState, ClassioProfile } from '@/types/auth';
import type { LegalAcceptance } from '@/lib/legal-acceptance';

type AuthContextValue = AuthState & {
  recoverySession: boolean;
  refreshProfile: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<string | null>;
  signInWithMagicLink: (email: string, redirectTo?: string, allowAccountCreation?: boolean) => Promise<string | null>;
  signInWithGoogle: (invalidCallbackMessage: string) => Promise<string | null>;
  signInWithGoogleIdToken: (token: string, nonce: string) => Promise<string | null>;
  signUp: (email: string, password: string, redirectTo?: string, source?: string, entry?: string) => Promise<string | null>;
  sendPasswordReset: (email: string) => Promise<string | null>;
  setAccountPassword: (password: string) => Promise<string | null>;
  updatePassword: (password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
};

const initialState: AuthState = {
  // Keep the server-rendered and first browser render identical. The browser
  // marks Supabase configured after hydration, when storage is available.
  // Loading must start true: on a cold tab resume the persisted Supabase
  // session is asynchronous. A false value briefly rendered /sign-in, whose
  // authenticated redirect then discarded the requested route for /home.
  configured: false,
  loading: true,
  session: null,
  user: null,
  profile: null,
  legalAcceptances: [],
  error: null,
};

const AuthContext = createContext<AuthContextValue | null>(null);

async function loadProfile(session: Session | null): Promise<{ profile: ClassioProfile | null; legalAcceptances: LegalAcceptance[] }> {
  if (!supabase || !session?.user.id) {
    return { profile: null, legalAcceptances: [] };
  }

  const [profileResult, acceptanceResult] = await Promise.all([supabase
    .from('profiles')
    .select(
      'user_id,email,display_name,username,avatar_url,role,primary_role,can_teach,can_study,last_active_mode,onboarding_completed,login_count',
    )
    .eq('user_id', session.user.id)
    .maybeSingle(), supabase.from('classio_legal_acceptances')
    .select('slug,version,language,sha256,accepted_at').eq('user_id', session.user.id)]);

  if (profileResult.error) throw profileResult.error;
  if (acceptanceResult.error) throw acceptanceResult.error;

  return { profile: profileResult.data as ClassioProfile | null, legalAcceptances: (acceptanceResult.data || []) as LegalAcceptance[] };
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [state, setState] = useState<AuthState>(initialState);
  const [recoverySession, setRecoverySession] = useState(false);
  const stateRef = useRef<AuthState>(initialState);
  const profileRequest = useRef(0);
  const suspendedNotice = useRef(false);

  const commitState = useCallback((next: AuthState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const applySession = useCallback(async (session: Session | null, refreshProfile = false) => {
    const transition = authSessionTransition(stateRef.current, session, refreshProfile);
    if (session) suspendedNotice.current = false;
    commitState(transition.state);
    if (!transition.loadProfile) {
      if (!session) profileRequest.current += 1;
      if (!session && suspendedNotice.current) commitState({ ...stateRef.current, error: 'account_suspended' });
      return;
    }
    const request = ++profileRequest.current;
    try {
      const { profile, legalAcceptances } = await loadProfile(session);
      if (request !== profileRequest.current) return;
      commitState({ ...stateRef.current, loading: false, profile, legalAcceptances });
    } catch (error) {
      if (request !== profileRequest.current) return;
      const denied = error && typeof error === 'object' && 'code' in error && error.code === '42501'
        && 'message' in error && String(error.message).includes('Account access is suspended');
      if (denied) {
        suspendedNotice.current = true;
        await supabase?.auth.signOut({ scope: 'local' });
        commitState({ ...stateRef.current, loading: false, session: null, user: null, profile: null, legalAcceptances: [], error: 'account_suspended' });
        return;
      }
      commitState({ ...stateRef.current,
        loading: false,
        profile: null,
        error: error instanceof Error ? error.message : 'Unable to load the Classio profile.',
      });
    }
  }, [commitState]);

  useEffect(() => {
    if (!supabase) {
      commitState({ ...stateRef.current, configured: false, loading: false });
      return;
    }

    // INITIAL_SESSION resolves persisted auth once. Repeating getSession here
    // races that event and can discard a route reached during restoration.
    let active = true;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setRecoverySession(true);
      else if (event === 'SIGNED_OUT') setRecoverySession(false);
      // Supabase invokes this callback while its auth lock is held. Defer the
      // profile query so sign-in can settle before we read from the client.
      setTimeout(() => { if (active) void applySession(session, event === 'USER_UPDATED'); }, 0);
    });
    return () => { active = false; profileRequest.current += 1; data.subscription.unsubscribe(); };
  }, [applySession, commitState]);

  const refreshProfile = useCallback(async () => applySession(stateRef.current.session, true), [applySession]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) return 'Supabase is not configured.';
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    return error?.message ?? null;
  }, []);

  const signInWithMagicLink = useCallback(async (email: string, redirectTo?: string, allowAccountCreation = Boolean(redirectTo)) => {
    if (!supabase) return 'Supabase is not configured.';
    const emailRedirectTo = Platform.OS === 'web'
      ? redirectTo || (typeof window === 'undefined' ? undefined : `${window.location.origin}/home`)
      : Linking.createURL('auth-callback');
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: { emailRedirectTo, shouldCreateUser: allowAccountCreation },
    });
    return error?.message ?? null;
  }, []);

  const signUp = useCallback(async (email: string, password: string, redirectTo?: string, source?: string, entry?: string) => {
    if (!supabase) return 'Supabase is not configured.';
    const emailRedirectTo = Platform.OS === 'web'
      ? redirectTo || (typeof window === 'undefined' ? undefined : `${window.location.origin}/home`)
      : Linking.createURL('auth-callback');
    const { error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: { emailRedirectTo, data: signupSource(source, entry) },
    });
    return error?.message ?? null;
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    if (!supabase) return 'Supabase is not configured.';
    const redirectTo = Platform.OS === 'web'
      ? `${window.location.origin}/reset-password`
      : Linking.createURL('reset-password');
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo });
    return error?.message ?? null;
  }, []);

  const setAccountPassword = useCallback(async (password: string) => {
    if (!supabase) return 'Supabase is not configured.';
    const { error } = await supabase.auth.updateUser({ password });
    return error?.message ?? null;
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    if (!supabase) return 'Supabase is not configured.';
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return error.message;
    const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
    return signOutError?.message ?? null;
  }, []);

  const signInWithGoogle = useCallback(async (invalidCallbackMessage: string) => {
    if (!supabase || Platform.OS !== 'android') return invalidCallbackMessage;
    const auth = supabase.auth;
    try {
      const redirectTo = Linking.createURL('auth-callback');
      const { data, error } = await auth.signInWithOAuth({ provider: 'google', options: { redirectTo, skipBrowserRedirect: true } });
      if (error || !data.url) return error?.message || invalidCallbackMessage;
      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
      if (result.type !== 'success') return null;
      const callback = readNativeAuthCallback(result.url, redirectTo);
      if (callback.kind !== 'code') return invalidCallbackMessage;
      return exchangeNativeAuthCode(callback.code, async (code) => {
        const { error: exchangeError } = await auth.exchangeCodeForSession(code);
        return exchangeError?.message || null;
      });
    } catch {
      return invalidCallbackMessage;
    }
  }, []);

  const signInWithGoogleIdToken = useCallback(async (token: string, nonce: string) => {
    if (!supabase) return 'Supabase is not configured.';
    const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token, nonce });
    return error?.message ?? null;
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ ...state, recoverySession, refreshProfile, signIn, signInWithMagicLink, signInWithGoogle, signInWithGoogleIdToken, signUp, sendPasswordReset, setAccountPassword, updatePassword, signOut }),
    [refreshProfile, recoverySession, signIn, signInWithMagicLink, signInWithGoogle, signInWithGoogleIdToken, signOut, signUp, sendPasswordReset, setAccountPassword, updatePassword, state],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider.');
  return value;
}
