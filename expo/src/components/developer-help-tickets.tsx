import { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { ActionFeedback, Button, Field, Panel, SelectField } from '@/components/ui';
import { useAppPreferences } from '@/providers/app-preferences';
import { helpScreenshotUrl, recordSecurityIncident, securityIncidentCase, staffHelpTicket, updateHelpTicket, type HelpStatus, type HelpTicket, type SecurityIncidentCase, type SecurityIncidentEvent } from '@/services/help-center';
import { colors } from '@/theme';

const STATUSES: HelpStatus[] = ['open', 'triaged', 'in_progress', 'resolved', 'closed'];

function IncidentCasework({ ticketId }: { ticketId: string }) {
  const { t } = useAppPreferences();
  const [record, setRecord] = useState<SecurityIncidentCase | null>(null);
  const [events, setEvents] = useState<SecurityIncidentEvent[]>([]);
  const [severity, setSeverity] = useState<SecurityIncidentCase['severity']>('medium');
  const [phase, setPhase] = useState<SecurityIncidentCase['phase']>('triage');
  const [note, setNote] = useState('');
  const [decision, setDecision] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = async () => {
    const result = await securityIncidentCase(ticketId);
    setRecord(result.record); setEvents(result.events);
    setSeverity(result.record?.severity || 'medium'); setPhase(result.record?.phase || 'triage'); setDecision(result.record?.decision || '');
  };
  useEffect(() => { let active = true; void securityIncidentCase(ticketId).then((result) => {
    if (!active) return;
    setRecord(result.record); setEvents(result.events); setSeverity(result.record?.severity || 'medium'); setPhase(result.record?.phase || 'triage'); setDecision(result.record?.decision || ''); setError('');
  }).catch(() => { if (active) setError(t('help.incident.loadFailed')); }); return () => { active = false; }; }, [ticketId, t]);
  const saveCase = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try { await recordSecurityIncident(ticketId, severity, phase, note, decision); await load(); setNote(''); }
    catch { setError(t('help.incident.saveFailed')); }
    finally { setBusy(false); }
  };
  return <View style={styles.detail}>
    <Text style={styles.heading}>{t('help.incident.title')}</Text>
    <Text style={styles.body}>{t('help.incident.privateNote')}</Text>
    {record ? <Text style={styles.meta}>{t('help.incident.owner')}: {record.owner_id} · {t('help.incident.nextReview')}: {new Date(record.next_review_at).toLocaleString()}</Text> : null}
    <SelectField label={t('help.incident.severity')} value={severity} onChange={(value) => setSeverity(value as SecurityIncidentCase['severity'])} options={(['low', 'medium', 'high', 'critical'] as const).map((value) => ({ value, label: t(`help.incident.${value}`) }))} />
    <SelectField label={t('help.incident.phase')} value={phase} onChange={(value) => setPhase(value as SecurityIncidentCase['phase'])} options={(['triage', 'investigating', 'contained', 'resolved'] as const).map((value) => ({ value, label: t(`help.incident.${value}`) }))} />
    <Text style={styles.label}>{t('help.incident.note')}</Text><Field accessibilityLabel={t('help.incident.note')} multiline maxLength={1000} value={note} onChangeText={setNote} style={styles.response} />
    <Text style={styles.label}>{t('help.incident.decision')}</Text><Field accessibilityLabel={t('help.incident.decision')} multiline maxLength={1000} value={decision} onChangeText={setDecision} style={styles.response} />
    <Button disabled={busy || note.trim().length < 10 || (phase === 'resolved' && decision.trim().length < 10)} onPress={() => void saveCase()}>{busy ? t('common.saving') : t('help.incident.record')}</Button>
    {error ? <Text style={styles.error}>{error}</Text> : null}
    {events.map((event) => <Text key={event.id} style={styles.meta}>{new Date(event.created_at).toLocaleString()} · {t(`help.incident.${event.phase}`)} · {t(`help.incident.${event.severity}`)}: {event.note}</Text>)}
  </View>;
}

export function DeveloperHelpTickets({ tickets, initialId, onRefresh }: { tickets: HelpTicket[]; initialId?: string; onRefresh: () => Promise<void> }) {
  const { t } = useAppPreferences();
  const [selectedId, setSelectedId] = useState(initialId || '');
  const [status, setStatus] = useState<HelpStatus>(() => tickets.find((ticket) => ticket.id === initialId)?.status || 'open');
  const [response, setResponse] = useState(() => tickets.find((ticket) => ticket.id === initialId)?.response || '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [tone, setTone] = useState<'success' | 'error'>('error');
  const [focusedTicket, setFocusedTicket] = useState<HelpTicket | null>(null);
  const allTickets = focusedTicket && !tickets.some((ticket) => ticket.id === focusedTicket.id) ? [focusedTicket, ...tickets] : tickets;
  const selected = allTickets.find((ticket) => ticket.id === selectedId);
  useEffect(() => {
    if (!initialId || tickets.some((ticket) => ticket.id === initialId)) return;
    let active = true;
    void staffHelpTicket(initialId).then((ticket) => { if (active) { setFocusedTicket(ticket); if (!ticket) { setTone('error'); setMessage(t('help.developer.notFound')); } } }).catch(() => { if (active) { setTone('error'); setMessage(t('help.developer.saveFailed')); } });
    return () => { active = false; };
  }, [initialId, tickets, t]);
  const chooseTicket = (id: string) => {
    setSelectedId(id);
    const ticket = allTickets.find((item) => item.id === id);
    setStatus(ticket?.status || 'open'); setResponse(ticket?.response || '');
    setMessage('');
  };
  const save = async () => {
    if (!selected || busy) return;
    setBusy(true); setMessage('');
    try { await updateHelpTicket(selected.id, status, response); await onRefresh(); setTone('success'); setMessage(t('help.developer.saved')); }
    catch { setTone('error'); setMessage(t('help.developer.saveFailed')); }
    finally { setBusy(false); }
  };
  const showScreenshot = async () => {
    if (!selected) return;
    try { const url = await helpScreenshotUrl(selected); if (!url) throw new Error('Missing screenshot'); await Linking.openURL(url); }
    catch { setTone('error'); setMessage(t('help.developer.imageUnavailable')); }
  };
  const pending = allTickets.filter((ticket) => !['resolved', 'closed'].includes(ticket.status)).length;
  const ordered = [...allTickets].sort((a, b) => {
    const priority = (ticket: HelpTicket) => !['resolved', 'closed'].includes(ticket.status) && ['privacy_rights', 'security_incident'].includes(ticket.kind) ? 1 : 0;
    return priority(b) - priority(a) || Date.parse(b.created_at) - Date.parse(a.created_at);
  });
  return <Panel style={styles.panel}>
    <Text style={styles.heading}>{t('help.developer.title')} · {pending}</Text>
    <Text style={styles.body}>{t('help.developer.body')}</Text>
    {allTickets.length ? <SelectField label={t('help.developer.select')} value={selectedId} onChange={chooseTicket} options={[{ value: '', label: t('help.developer.choose') }, ...ordered.map((ticket) => ({ value: ticket.id, label: `#${ticket.ticket_number} · ${t(`help.kind.${ticket.kind}`)} · ${ticket.title}`, detail: t(`help.status.${ticket.status}`) }))]} /> : <Text style={styles.body}>{t('help.developer.empty')}</Text>}
    {selected ? <View style={styles.detail}>
      <Text style={styles.heading}>#{selected.ticket_number} · {selected.title}</Text>
      <Text style={styles.meta}>{t(`help.kind.${selected.kind}`)} · {new Date(selected.created_at).toLocaleString()} · {selected.page_path}</Text>
      {selected.privacy_scope ? <Text style={styles.meta}>{t('help.privacyScope')}: {t(`help.scope.${selected.privacy_scope}`)}</Text> : null}
      <Text style={styles.body}>{selected.description}</Text>
      {selected.screenshot_mime ? <Button secondary onPress={() => void showScreenshot()}>{t('help.developer.openImage')}</Button> : null}
      <SelectField label={t('help.developer.status')} value={status} onChange={(value) => setStatus(value as HelpStatus)} options={STATUSES.map((value) => ({ value, label: t(`help.status.${value}`) }))} />
      <Text style={styles.label}>{t('help.developer.response')}</Text>
      <Field accessibilityLabel={t('help.developer.response')} multiline numberOfLines={5} maxLength={2000} value={response} onChangeText={setResponse} style={styles.response} />
      <Button disabled={busy} onPress={() => void save()}>{busy ? t('common.saving') : t('common.save')}</Button>
      {selected.kind === 'security_incident' ? <IncidentCasework key={selected.id} ticketId={selected.id} /> : null}
    </View> : null}
    <ActionFeedback message={message} tone={tone} onDismiss={(shown) => setMessage((current) => current === shown ? '' : current)} />
  </Panel>;
}

const styles = StyleSheet.create({
  panel: { gap: 14 }, detail: { gap: 12, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 15 },
  heading: { color: colors.ink, fontSize: 18, fontWeight: '900' }, body: { color: colors.muted, fontSize: 14, lineHeight: 21 },
  meta: { color: colors.subtle, fontSize: 12 }, label: { color: colors.ink, fontWeight: '700' }, response: { minHeight: 100, textAlignVertical: 'top' }, error: { color: colors.danger, fontSize: 13 },
});
