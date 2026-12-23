import { router } from 'expo-router';
import Head from 'expo-router/head';
import { useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BackLink } from '@/components/back-link';
import { PreferenceSwitcher } from '@/components/preference-switcher';
import { ActionFeedback, Button, LoadingState, Panel } from '@/components/ui';
import { useAppPreferences } from '@/providers/app-preferences';
import { useAuth } from '@/providers/auth-provider';
import { submitHelpTicket } from '@/services/help-center';
import { colors } from '@/theme';

export default function AccountDeletionScreen() {
  const { t } = useAppPreferences();
  const { user, loading } = useAuth();
  const [busy, setBusy] = useState(false);
  const [ticket, setTicket] = useState<{ userId: string; number: number } | null>(null);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const submitted = ticket && ticket.userId === user?.id ? ticket : null;

  const requestDeletion = async () => {
    if (!user || submitting.current || submitted) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await submitHelpTicket({
        kind: 'privacy_rights',
        privacyScope: 'erasure',
        title: t('profile.deleteRequestTitle'),
        description: t('profile.deleteRequestDescription'),
        pagePath: '/account-deletion',
      });
      setTicket({ userId: user.id, number: result.number });
    } catch (reason) {
      setError(reason instanceof Error && reason.message.startsWith('help.') ? reason.message : 'help.submitFailed');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return <ScrollView contentContainerStyle={styles.page}>
    <Head><title>{t('profile.deleteTitle')} | Master Classio</title></Head>
    <SafeAreaView style={styles.content}>
      <BackLink label={t(user ? 'nav.profile' : 'auth.explore')} onPress={() => router.replace(user ? '/profile' : '/')} />
      <PreferenceSwitcher />
      <Panel style={styles.panel}>
        <Text accessibilityRole="header" style={styles.title}>{t('profile.deleteTitle')}</Text>
        <Text style={styles.body}>{t('profile.deleteWarning')}</Text>
        {loading ? <LoadingState /> : user ? submitted
          ? <Text accessibilityRole="alert" style={styles.body}>{t('help.ticketNumber', { number: submitted.number })}</Text>
          : <Button disabled={busy} onPress={() => void requestDeletion()}>{t(busy ? 'common.saving' : 'profile.deleteAction')}</Button>
          : <Button onPress={() => router.push({ pathname: '/sign-in', params: { accountDeletion: '1' } })}>{t('auth.signIn')}</Button>}
        <ActionFeedback tone="error" message={error ? t(error) : ''} onDismiss={() => setError('')} />
        <Text style={styles.body}>{t('profile.deleteContact')}</Text>
        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL('mailto:info@masterclassio.com')}>
          <Text style={styles.link}>info@masterclassio.com</Text>
        </Pressable>
      </Panel>
    </SafeAreaView>
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1 },
  content: { alignSelf: 'center', width: '100%', maxWidth: 680, padding: 24, gap: 12 },
  panel: { gap: 14 },
  title: { color: colors.ink, fontSize: 26, fontWeight: '900' },
  body: { color: colors.muted, fontSize: 14, lineHeight: 22 },
  link: { color: colors.primary, fontWeight: '800', textDecorationLine: 'underline' },
});
