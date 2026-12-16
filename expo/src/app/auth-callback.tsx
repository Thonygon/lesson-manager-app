import * as Linking from 'expo-linking';
import { Redirect, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { Button, LoadingState, Panel } from '@/components/ui';
import { exchangeNativeAuthCode, readNativeAuthCallback } from '@/lib/native-auth-callback';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';
import { useAppPreferences } from '@/providers/app-preferences';
import { colors } from '@/theme';

export default function AuthCallbackScreen() {
  const url = Linking.useLinkingURL();
  const { t } = useAppPreferences();
  const { loading, user } = useAuth();
  const callback = readNativeAuthCallback(url, Linking.createURL('auth-callback'));
  const code = callback.kind === 'code' ? callback.code : '';
  const [completion, setCompletion] = useState<{ code: string; succeeded: boolean } | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web' || !code || !supabase) return;
    const auth = supabase.auth;
    let active = true;
    void exchangeNativeAuthCode(code, async (value) => {
      const { error } = await auth.exchangeCodeForSession(value);
      return error?.message || null;
    }).then((error) => {
      if (active) setCompletion({ code, succeeded: !error });
    }).catch(() => {
      if (active) setCompletion({ code, succeeded: false });
    });
    return () => { active = false; };
  }, [code]);

  if (Platform.OS === 'web') return <Redirect href="/sign-in" />;
  if (code && supabase && (completion?.code !== code || loading)) return <LoadingState />;
  if (completion?.code === code && completion?.succeeded && user) return <Redirect href="/home" />;
  return <View style={styles.page}><Panel style={styles.panel}>
    <Text style={styles.message}>{t('auth.callbackInvalid')}</Text>
    <Button onPress={() => router.replace('/sign-in')}>{t('auth.backToSignIn')}</Button>
  </Panel></View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'center', padding: 20 },
  message: { color: colors.ink },
  panel: { gap: 16, alignSelf: 'center', width: '100%', maxWidth: 520 },
});
