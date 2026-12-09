import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Linking from 'expo-linking';

import { ActionFeedback, Button, Panel } from '@/components/ui';
import { GoogleCalendarReconnectRequired } from '@/lib/google-calendar-connection';
import { getGoogleCalendarChoices, googleCalendarRequest, saveGoogleCalendarChoices } from '@/services/google-calendar-inbound';
import type { GoogleCalendarItem } from '@/server/google-calendar-inbound';
import { colors } from '@/theme';
import { useAppPreferences } from '@/providers/app-preferences';

type Status = { configured: boolean; connected: boolean };
async function calendarRequest(action?: 'connect' | 'sync' | 'disconnect') {
  return await googleCalendarRequest('/api/google-calendar', action ? { action } : undefined) as Status & { url?: string; synced?: number; removed?: number };
}

export function GoogleCalendarPanel({ callbackStatus, reconnectRequired = false, onChanged }: { callbackStatus?: string; reconnectRequired?: boolean; onChanged?: () => void }) {
  const { t } = useAppPreferences();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [calendars, setCalendars] = useState<GoogleCalendarItem[]>([]);
  const [calendarError, setCalendarError] = useState('');
  const [connectionRejected, setConnectionRejected] = useState(false);
  const needsReconnect = Boolean(status?.connected && (reconnectRequired || connectionRejected));
  const [messageTone, setMessageTone] = useState<'success' | 'error'>(callbackStatus === 'connected' ? 'success' : 'error');
  const [message, setMessage] = useState(callbackStatus === 'connected' ? t('calendar.googleCallbackConnected') : callbackStatus === 'failed' ? t('calendar.googleCallbackFailed') : callbackStatus === 'denied' ? t('calendar.googleCallbackDenied') : '');
  useEffect(() => { void calendarRequest().then(async (next) => {
    setStatus(next);
    if (next.connected) {
      try { setCalendars(await getGoogleCalendarChoices()); setCalendarError(''); setConnectionRejected(false); }
      catch (error) {
        if (error instanceof GoogleCalendarReconnectRequired) setConnectionRejected(true);
        else setCalendarError(error instanceof Error ? error.message : t('calendar.googleCalendarsFailed'));
      }
    }
  }).catch((error) => { setMessageTone('error'); setMessage(error instanceof Error ? error.message : 'Google Calendar status is unavailable.'); }); }, [t]);
  const action = async (name: 'connect' | 'sync' | 'disconnect') => {
    setBusy(true); setMessage('');
    try {
      const result = await calendarRequest(name);
      if (name === 'connect' && result.url) {
        if (Platform.OS === 'web' && typeof window !== 'undefined') window.location.assign(result.url);
        else await Linking.openURL(result.url);
        return;
      }
      if (name === 'sync') { setMessageTone('success'); setMessage(t('calendar.googleSyncResult', { synced: result.synced || 0, removed: result.removed || 0 })); }
      if (name === 'disconnect') { setCalendars([]); setConnectionRejected(false); setMessageTone('success'); setMessage(t('calendar.googleDisconnectResult')); }
      setStatus(await calendarRequest());
      onChanged?.();
    } catch (error) {
      if (error instanceof GoogleCalendarReconnectRequired) setConnectionRejected(true);
      else { setMessageTone('error'); setMessage(error instanceof Error ? error.message : 'Google Calendar is unavailable.'); }
    }
    finally { setBusy(false); }
  };
  const toggleCalendar = async (id: string) => {
    const ids = calendars.filter((row) => row.selected && row.id !== id).map((row) => row.id);
    if (!calendars.find((row) => row.id === id)?.selected) ids.push(id);
    if (!ids.length) return;
    setBusy(true); setCalendarError('');
    try { setCalendars(await saveGoogleCalendarChoices(ids)); onChanged?.(); }
    catch (error) {
      if (error instanceof GoogleCalendarReconnectRequired) setConnectionRejected(true);
      else setCalendarError(error instanceof Error ? error.message : t('calendar.googleCalendarsFailed'));
    }
    finally { setBusy(false); }
  };
  return <Panel style={styles.panel}>
    <View style={styles.copy}>
      <Text style={styles.title}>Google Calendar</Text>
      <Text style={styles.description}>{t('calendar.googleDescription')}</Text>
      <Text style={styles.status}>{!status ? t('calendar.googleChecking') : !status.configured ? t('calendar.googleNeedsSetup') : needsReconnect ? t('calendar.googleReconnectRequired') : status.connected ? `● ${t('calendar.googleConnected')}` : t('calendar.googleDisconnected')}</Text>

    </View>
    <View style={styles.actions}>
      {status?.configured && (!status.connected || needsReconnect) ? <Button disabled={busy} onPress={() => void action('connect')}>{t(status.connected ? 'calendar.googleReconnect' : 'calendar.googleConnect')}</Button> : null}
      {status?.connected && !needsReconnect ? <Button disabled={busy} onPress={() => void action('sync')}>{busy ? t('calendar.googleSyncing') : t('calendar.googleSync')}</Button> : null}
      {status?.connected ? <Button secondary disabled={busy} onPress={() => void action('disconnect')}>{t('calendar.googleDisconnect')}</Button> : null}
    </View>
    {status?.connected && !needsReconnect ? <View style={styles.calendars}><Text style={styles.calendarTitle}>{t('calendar.googleChooseCalendars')}</Text>{calendars.map((row) => <Pressable key={row.id} accessibilityRole="checkbox" accessibilityState={{ checked: row.selected, disabled: busy }} onPress={() => void toggleCalendar(row.id)} style={styles.calendarChoice}><Text style={styles.calendarChoiceText}>{row.selected ? '☑' : '□'} {row.summary}{row.primary ? ` · ${t('calendar.googlePrimary')}` : ''}</Text></Pressable>)}{calendarError ? <Text style={styles.calendarError}>{calendarError}</Text> : null}</View> : null}
    <ActionFeedback message={message} onDismiss={(shown) => setMessage((current) => current === shown ? '' : current)} tone={messageTone} />
  </Panel>;
}

const styles = StyleSheet.create({ panel: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, alignItems: 'center', marginTop: 18 }, copy: { flex: 1, minWidth: 220 }, title: { color: colors.ink, fontSize: 17, fontWeight: '900' }, description: { color: colors.muted, fontSize: 12, lineHeight: 19, marginTop: 5 }, status: { color: colors.primary, fontSize: 11, fontWeight: '800', marginTop: 10 }, message: { color: colors.subtle, fontSize: 11, marginTop: 6 }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, calendars: { width: '100%', gap: 6 }, calendarTitle: { color: colors.ink, fontSize: 11, fontWeight: '800' }, calendarChoice: { paddingVertical: 5 }, calendarChoiceText: { color: colors.ink, fontSize: 11 }, calendarError: { color: colors.warning, fontSize: 10 } });
