import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { publicExploreCopy } from '@/lib/public-explore-copy';
import { learnerStageLabel } from '@/lib/learner-stages';
import { getPublicResourceDetail, resourceIntroduction, type PublicResource } from '@/services/public-data';
import { materialFromPublic } from '@/services/student-practice';
import { useAppPreferences } from '@/providers/app-preferences';
import { colors } from '@/theme';
import { PublicPractice } from '@/components/public-practice';
import { LearningProgramView } from '@/components/learning-program-view';
import { programReady } from '@/shared/program-completion';
import { LessonPlanView } from '@/components/lesson-plan-view';
import { WorksheetView } from '@/components/worksheet-view';
import { ExamView } from '@/components/exam-view';
import { YoutubeVideo } from '@/components/youtube-video';
import { publicVideoId } from '@/lib/youtube';
import { downloadResourceDocx, downloadResourcePdf, resourceSections } from '@/services/document-exports';

type ResourceReference = Pick<PublicResource, 'kind' | 'id'>;

export function PublicResourceViewer({ selected, mode, onClose, onSaveAfterSignIn }: { selected: ResourceReference; mode: 'teacher' | 'student'; onClose: () => void; onSaveAfterSignIn: (resource: PublicResource) => Promise<void> }) {
  return <PublicResourceViewerContent key={`${selected.kind}:${selected.id}`} selected={selected} mode={mode} onClose={onClose} onSaveAfterSignIn={onSaveAfterSignIn} />;
}

function PublicResourceViewerContent({ selected, mode, onClose, onSaveAfterSignIn }: { selected: ResourceReference; mode: 'teacher' | 'student'; onClose: () => void; onSaveAfterSignIn: (resource: PublicResource) => Promise<void> }) {
  const { width } = useWindowDimensions();
  const { language, t } = useAppPreferences();
  const copy = publicExploreCopy(language);
  const [resource, setResource] = useState<PublicResource | null>(null);
  const [error, setError] = useState('');
  const variant = mode === 'teacher' ? 'teacher' : 'student';
  const [busy, setBusy] = useState(false);
  useEffect(() => { let active = true; void getPublicResourceDetail(selected.kind, selected.id).then((value) => { if (active) setResource(value); }).catch(() => { if (active) setError(copy.unavailable); }); return () => { active = false; }; }, [selected.kind, selected.id, copy.unavailable]);
  const introduction = resource ? resourceIntroduction(resource.raw) : '';
  const practice = useMemo(() => resource ? materialFromPublic(resource) : null, [resource]);
  const videoId = resource?.kind === 'video' ? publicVideoId(resource.raw.video_id, resource.raw.youtube_url) : '';
  const videoUrl = videoId ? `https://www.youtube.com/watch?v=${videoId}` : '';
  const sections = resource?.kind === 'oral_presentation' ? resourceSections(resource.raw, variant, language) : [];
  const spokenMaterial = sections.map((section) => <View key={section.heading} style={styles.group}>
    <Text style={styles.groupTitle}>{section.heading}</Text>
    {section.lines.map((line, index) => <Text key={index} style={styles.body}>{line}</Text>)}
    {section.visuals?.map((url, index) => <Image key={index} source={{ uri: url }} style={{ width: '100%', height: 250 }} contentFit="contain" />)}
  </View>);
  const plan = resource?.kind === 'plan' ? resource.raw.plan_json as Record<string, unknown> | undefined : undefined;
  const loadingState = <View accessibilityRole="progressbar" accessibilityLabel={copy.loading} style={styles.loading}><ActivityIndicator size="large" color={colors.primary} /><Text style={styles.loadingText}>{copy.loading}</Text></View>;
  async function download(format: 'pdf' | 'docx', exportVariant?: 'student' | 'teacher' | 'answers') { if (!resource || resource.kind === 'program' && !programReady(resource.raw.program_data as Record<string, unknown>)) return; setBusy(true); setError(''); try { const selectedVariant = resource.kind === 'plan' || resource.kind === 'program' ? 'full' : exportVariant || variant; if (format === 'pdf') await downloadResourcePdf(resource.title, resource.raw, language, selectedVariant); else await downloadResourceDocx(resource.title, resource.raw, language, selectedVariant); } catch (reason) { setError(reason instanceof Error ? reason.message : copy.unavailable); } finally { setBusy(false); } }
  if (mode === 'student') return <View>
    {error ? <Text style={styles.error}>{error}</Text> : !resource ? loadingState : practice?.questions.length ? <PublicPractice material={practice} /> : <View style={styles.content}>
      <Text style={styles.title}>{resource.title}</Text>
      {introduction && resource.kind !== 'program' ? <Text style={styles.intro}>{introduction}</Text> : null}
      {resource.kind === 'program' ? <LearningProgramView programId={resource.id} detail={resource.raw} studentPreview /> : null}
      {resource.kind === 'plan' && plan ? <View style={styles.group}>
        {[plan.objective, plan.reading_passage].map((value, index) => typeof value === 'string' && value.trim() ? <Text key={index} style={styles.body}>{value}</Text> : null)}
      </View> : null}
      {resource.kind === 'oral_presentation' ? spokenMaterial : null}
      {resource.kind === 'worksheet' ? <WorksheetView detail={resource.raw} locale={language} showAnswers={false} /> : null}
      {resource.kind === 'exam' ? <ExamView detail={resource.raw} locale={language} showAnswers={false} /> : null}
      {resource.kind === 'video' ? videoId ? <><YoutubeVideo videoId={videoId} title={resource.title} /><Pressable accessibilityRole="link" onPress={() => void Linking.openURL(videoUrl)} style={styles.action}><Text style={styles.actionText}>↗ {copy.videoExternal}</Text></Pressable></> : <Text style={styles.body}>{copy.unavailable}</Text> : null}
    </View>}
  </View>;
  return <View testID="public-resource-content" style={width < 560 || resource?.kind === 'program' || resource?.kind === 'exam' ? styles.programShell : styles.shell}>
    <View style={styles.header}>{resource && resource.kind !== 'video' && resource.imageUrl ? <Image source={resource.imageUrl} style={styles.planCover} contentFit="cover" /> : null}<View style={styles.headerCopy}><Text style={styles.kicker}>{copy.contents.toUpperCase()}</Text><Text style={styles.title}>{resource?.title}</Text><Text style={styles.meta}>{[resource?.subject, learnerStageLabel(resource?.stage || '', t), resource?.level, resource?.author].filter(Boolean).join(' · ')}</Text></View><Pressable accessibilityRole="button" onPress={onClose} style={styles.close}><Text style={styles.closeText}>✕</Text></Pressable></View>
    {error ? <Text style={styles.error}>{error}</Text> : !resource ? loadingState : <>
      {introduction ? <Text style={styles.intro}>{introduction}</Text> : null}
      {resource.kind === 'video' ? videoId ? <View style={styles.content}><YoutubeVideo videoId={videoId} title={resource.title} /><Pressable accessibilityRole="link" onPress={() => void Linking.openURL(videoUrl)} style={styles.action}><Text style={styles.actionText}>↗ {copy.videoExternal}</Text></Pressable></View> : <Text style={styles.body}>{copy.unavailable}</Text> : null}
      {resource.kind !== 'plan' && resource.kind !== 'worksheet' && resource.kind !== 'exam' && resource.kind !== 'video' ? <View style={styles.actions}>{resource.kind !== 'program' || programReady(resource.raw.program_data as Record<string, unknown>) ? <><Pressable disabled={busy} onPress={() => void download('pdf')} style={styles.action}><Text style={styles.actionText}>↓ PDF</Text></Pressable><Pressable disabled={busy} onPress={() => void download('docx')} style={styles.action}><Text style={styles.actionText}>↓ Word</Text></Pressable></> : null}</View> : null}
      {resource.kind === 'plan' || resource.kind === 'worksheet' || resource.kind === 'exam' ? <View style={styles.actions}>{resource.kind === 'exam' ? <><Pressable disabled={busy} onPress={() => void download('pdf', 'student')} style={styles.action}><Text style={styles.actionText}>↓ {t('common.downloadStudentExam')}</Text></Pressable><Pressable disabled={busy} onPress={() => void download('pdf', 'answers')} style={styles.action}><Text style={styles.actionText}>↓ {t('common.downloadAnswerKey')}</Text></Pressable><Pressable disabled={busy} onPress={() => void download('docx', 'student')} style={styles.action}><Text style={styles.actionText}>↓ {t('common.downloadStudentWord')}</Text></Pressable><Pressable disabled={busy} onPress={() => void download('docx', 'teacher')} style={styles.action}><Text style={styles.actionText}>↓ {t('common.downloadTeacherWord')}</Text></Pressable></> : resource.kind === 'worksheet' ? <><Pressable disabled={busy} onPress={() => void download('pdf', 'student')} style={styles.action}><Text style={styles.actionText}>↓ {t('common.downloadStudentPdf')}</Text></Pressable><Pressable disabled={busy} onPress={() => void download('pdf', 'teacher')} style={styles.action}><Text style={styles.actionText}>↓ {t('common.downloadTeacherPdf')}</Text></Pressable><Pressable disabled={busy} onPress={() => void download('docx', 'student')} style={styles.action}><Text style={styles.actionText}>↓ {t('common.downloadStudentWord')}</Text></Pressable><Pressable disabled={busy} onPress={() => void download('docx', 'teacher')} style={styles.action}><Text style={styles.actionText}>↓ {t('common.downloadTeacherWord')}</Text></Pressable></> : <><Pressable disabled={busy} onPress={() => void download('pdf')} style={styles.action}><Text style={styles.actionText}>↓ PDF</Text></Pressable><Pressable disabled={busy} onPress={() => void download('docx')} style={styles.action}><Text style={styles.actionText}>↓ Word</Text></Pressable></>}</View> : null}
      {resource.kind === 'program' ? <LearningProgramView programId={resource.id} detail={resource.raw} /> : resource.kind === 'plan' ? <LessonPlanView detail={resource.raw} locale={language} /> : resource.kind === 'worksheet' ? <><WorksheetView detail={resource.raw} locale={language} /></> : resource.kind === 'exam' ? <ExamView detail={resource.raw} locale={language} /> : resource.kind === 'oral_presentation' ? <View style={styles.content}>{spokenMaterial}</View> : null}
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setBusy(true); void onSaveAfterSignIn(resource).catch(() => setError(copy.toolHandoffFailed)).finally(() => setBusy(false)); }} style={styles.action}><Text style={styles.actionText}>{copy.save} →</Text></Pressable>
    </>}
  </View>;
}

const styles = StyleSheet.create({ shell: { borderRadius: 22, padding: 24, gap: 18, borderWidth: 1, borderColor: colors.lineStrong }, programShell: { gap: 18 }, loading: { minHeight: 220, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, borderRadius: 18, backgroundColor: colors.surfaceSoft }, loadingText: { color: colors.inkSecondary, fontSize: 15, fontWeight: '700', textAlign: 'center' }, header: { flexDirection: 'row', alignItems: 'flex-start', flexWrap: 'wrap', gap: 14 }, planCover: { width: 150, height: 96, borderRadius: 15 }, headerCopy: { flex: 1, minWidth: 220 }, kicker: { color: colors.primary, fontSize: 10, fontWeight: '900', letterSpacing: 1 }, title: { color: colors.ink, fontSize: 25, lineHeight: 31, fontWeight: '900', marginTop: 5 }, meta: { color: colors.muted, fontSize: 12, marginTop: 7 }, close: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceSoft }, closeText: { color: colors.ink, fontWeight: '900' }, intro: { color: colors.muted, lineHeight: 23, fontSize: 14 }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 }, action: { maxWidth: '100%', borderRadius: 11, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.primarySoft, paddingHorizontal: 14, paddingVertical: 10 }, actionText: { color: colors.primary, fontSize: 12, fontWeight: '800' }, content: { gap: 16 }, group: { padding: 15, borderRadius: 14, backgroundColor: colors.surfaceSoft, gap: 8 }, groupTitle: { color: colors.ink, fontSize: 16, fontWeight: '900' }, line: { gap: 4, marginBottom: 8 }, label: { color: colors.inkSecondary, fontSize: 12, fontWeight: '800' }, body: { color: colors.inkSecondary, fontSize: 13, lineHeight: 20 }, listItem: { paddingLeft: 12, borderLeftWidth: 2, borderLeftColor: colors.lineStrong, marginTop: 5 }, unit: { padding: 16, borderRadius: 14, backgroundColor: colors.surfaceSoft, gap: 8 }, unitTitle: { color: colors.ink, fontSize: 15, fontWeight: '800' }, topic: { paddingLeft: 14, borderLeftWidth: 2, borderLeftColor: colors.primary, gap: 5 }, error: { color: colors.danger, fontWeight: '700' } });
