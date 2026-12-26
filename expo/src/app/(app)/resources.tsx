/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Alert, Linking, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Switch, Text, View } from 'react-native';

import { BackLink } from '@/components/back-link';
import { canonicalLearnerStageKey, learnerStageLabel } from '@/lib/learner-stages';
import { clearPublicResourceHandoff, getPublicResourceHandoff } from '@/lib/public-resource-handoff';
import { resourceCreationHref } from '@/lib/resource-creation';
import { publicExploreCopy } from '@/lib/public-explore-copy';
import { AppShell } from '@/components/app-shell';
import { AddVideoResource, EditVideoResource } from '@/components/add-video-resource';
import { ProfessionalLibrary } from '@/components/professional-library';
import { SeasonEditor } from '@/components/season-editor';
import { ActionFeedback, Button, Disclosure, EditIconButton, EmptyState, Field, LoadingState, Pagination, Panel, SelectField, TabRail } from '@/components/ui';
import { ResourceFilters } from '@/components/resource-filters';
import { ResourceEditor } from '@/components/resource-editor';
import { GenerationIntentQuestion } from '@/components/generation-intent-question';
import { ResourceShowcaseCard } from '@/components/resource-showcase-card';
import { LearningProgramView } from '@/components/learning-program-view';
import { programReady } from '@/shared/program-completion';
import { oralExerciseLabel } from '@/shared/oral-presentation';
import { LessonPlanView } from '@/components/lesson-plan-view';
import { WorksheetView } from '@/components/worksheet-view';
import { ExamView } from '@/components/exam-view';
import { YoutubeVideo } from '@/components/youtube-video';
import { canonicalSubjectKey, canonicalSubjectLabel } from '@/lib/subjects';
import { useAppPreferences } from '@/providers/app-preferences';
import { downloadResourceDocx, downloadResourcePdf, resourceSections } from '@/services/document-exports';
import { extractResourceImageUrl, getPublicResourceDetail, type PublicResource, type PublicResourceKind } from '@/services/public-data';
import { runResourceAssignments } from '@/services/resource-assignment-batch';
import { updateGeneratedMaterial } from '@/services/smart-tools';
import { assignResource, deleteResourcePermanently, generateLessonPlanCover, getResourceDetail, getResourceLibrary, getResourcePreviewImages, getSavedPublicResources, removeSavedPublicResource, savePublicResource, refineResourceContent, refreshResourceScores, saveLessonPlanCover, type ResourceScope, updateResourceContent, updateResourceMetadata, updateResourceState } from '@/services/resource-library';
import { getProgramAssignmentTargets, getTeacherConnections, type TeacherConnection } from '@/services/teacher-students';
import { colors } from '@/theme';

const KINDS: Record<PublicResourceKind, { label: string; icon: string; accent: string; tint: string }> = {
  program: { label: 'resources.programs', icon: '📚', accent: colors.violet, tint: colors.violetSoft }, plan: { label: 'resources.lessonPlans', icon: '📝', accent: colors.primary, tint: colors.primarySoft }, worksheet: { label: 'resources.worksheets', icon: '📋', accent: colors.success, tint: colors.successSoft }, exam: { label: 'resources.exams', icon: '🧪', accent: colors.orange, tint: colors.orangeSoft },
  oral_presentation: { label: 'oral.title', icon: '🎙️', accent: colors.primary, tint: colors.primarySoft },
  video: { label: 'resources.videos', icon: '🎬', accent: colors.pink, tint: colors.pinkSoft },
};
type ResourceViewKind = PublicResourceKind | 'professional';
type SharedResourceFacet = 'subject' | 'stage' | 'level';
const DEFAULT_COMMUNITY_FILTERS = { subtype: 'All types', source: 'All sources' };
type CommunityFilters = typeof DEFAULT_COMMUNITY_FILTERS;
// Retain the professional library and builders for a later release.
const PROFESSIONAL_EXPO_ENABLED = false;
const SCOPES: { key: ResourceScope; label: string; description: string }[] = [
  { key: 'mine', label: 'resources.myLibrary', description: 'resources.myLibraryDescription' }, { key: 'community', label: 'resources.community', description: 'resources.communityDescription' }, { key: 'archive', label: 'resources.archiveTab', description: 'resources.archiveDescription' },
];
const PROGRAM_STAGES = ['early_primary', 'upper_primary', 'lower_secondary', 'upper_secondary', 'adult_stage'];
const LANGUAGE_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const ACADEMIC_LEVELS = ['beginner_band', 'intermediate_band', 'advanced_band'];
const OMIT_KEYS = new Set(['season_override', 'id', 'user_id', 'created_at', 'updated_at', 'thumbnail_url', 'image_base64', 'cover_image_base64', 'builder_config', 'image_prompt', 'generator', 'title', 'subject', 'custom_subject_name', 'learner_stage', 'level_or_band', 'is_public', 'status', 'units', 'topics', 'plan_json', 'worksheet_json', 'exam_data']);

type BulkAssignment = {
  resources: PublicResource[];
  targets: TeacherConnection[];
  dueDate: string;
  teacherNote: string;
};

function BulkOralAuthorizationDialog({ batch, onCancel, onConfirm }: { batch: BulkAssignment; onCancel: () => void; onConfirm: () => void }) {
  const { t } = useAppPreferences();
  const [acknowledged, setAcknowledged] = useState(false);
  const title = t('oral.bulkAuthorizationTitle');
  const statement = t('oral.bulkAuthorization');
  return <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
    <View style={styles.authorizationOverlay}>
      <View accessibilityViewIsModal accessibilityLabel={title} style={styles.authorizationDialog}>
        <Text accessibilityRole="header" style={styles.actionTitle}>{title}</Text>
        <Text style={styles.actionBody}>{t('resources.assignSelectedCount', { count: batch.resources.length })}</Text>
        <Text style={styles.actionLabel}>{t('resources.selectedStudents', { count: batch.targets.length })}</Text>
        <ScrollView style={styles.authorizationStudents}>
          <Text style={styles.actionBody}>{batch.targets.map((student) => student.student_name).join(' · ')}</Text>
        </ScrollView>
        <Pressable accessibilityRole="checkbox" accessibilityLabel={statement} accessibilityState={{ checked: acknowledged }} onPress={() => setAcknowledged((value) => !value)} style={styles.authorizationRow}>
          <Text style={styles.actionBody}>{acknowledged ? '☑' : '☐'} {statement}</Text>
        </Pressable>
        <View style={styles.bulkActions}>
          <Button secondary onPress={onCancel}>{t('common.cancel')}</Button>
          <Button disabled={!acknowledged} onPress={() => { if (acknowledged) onConfirm(); }}>{t('oral.confirmBulkAssignment')}</Button>
        </View>
      </View>
    </View>
  </Modal>;
}

function ConnectionMultiSelect({ connections, selectedIds, onChange, includeRoster = false }: { connections: TeacherConnection[]; selectedIds: string[]; onChange: (ids: string[]) => void; includeRoster?: boolean }) {
  const { t } = useAppPreferences();
  const [search, setSearch] = useState(''); const [open, setOpen] = useState(false);
  const query = normalizeFacet(search);
  const matching = connections.filter((connection) => !query || normalizeFacet([connection.student_name, connection.student_email, ...connection.subjects.map((scope) => scope.subject_label || scope.subject_key)].join(' ')).includes(query));
  const names = connections.filter((connection) => selectedIds.includes(String(connection.id))).map((connection) => connection.student_name);
  return <View style={styles.connectionPicker}>
    <Text style={styles.actionLabel}>{t('resources.studentSelector')}</Text>
    <Field accessibilityLabel={t('resources.searchConnectedStudents')} value={search} onChangeText={(value) => { setSearch(value); setOpen(true); }} placeholder={t('resources.searchConnectedStudents')} />
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((value) => !value)} style={[styles.connectionSelect, open && styles.connectionSelectOpen]}><Text numberOfLines={1} style={styles.connectionSelectText}>{selectedIds.length ? t('resources.selectedStudents', { count: selectedIds.length }) : t(includeRoster ? 'resources.chooseProgramStudents' : 'resources.chooseConnectedStudents')}</Text><Text style={styles.connectionSelectArrow}>{open ? '▴' : '▾'}</Text></Pressable>
    {names.length ? <Text numberOfLines={2} style={styles.connectionSelectedNames}>{names.join(' · ')}</Text> : null}
    {open ? <ScrollView nestedScrollEnabled style={styles.connectionMenu} contentContainerStyle={styles.connectionMenuContent}>{matching.length ? matching.map((connection) => { const id = String(connection.id); const checked = selectedIds.includes(id); return <Pressable key={id} accessibilityRole="checkbox" accessibilityState={{ checked }} onPress={() => onChange(checked ? selectedIds.filter((item) => item !== id) : [...selectedIds, id])} style={[styles.connectionOption, checked && styles.connectionOptionActive]}><View style={[styles.connectionCheck, checked && styles.connectionCheckActive]}><Text style={styles.connectionCheckText}>{checked ? '✓' : ''}</Text></View><View style={styles.connectionOptionCopy}><Text style={styles.connectionOptionName}>{connection.student_name}</Text><Text numberOfLines={1} style={styles.connectionOptionDetail}>{connection.roster_student_id ? t('resources.localStudent') : connection.student_email || connection.subjects.map((scope) => canonicalSubjectLabel(scope.subject_label || scope.subject_key, t)).join(' · ')}</Text></View></Pressable>; }) : <Text style={styles.connectionEmpty}>{t(includeRoster ? 'resources.noProgramStudents' : 'resources.noConnectedStudents')}</Text>}</ScrollView> : null}
  </View>;
}
function labelize(key: string) { return key.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function resourceLabel(value: string, t: (key: string) => string) { const code = value.trim().toLowerCase().replace(/[ -]+/g, '_'); for (const key of [`resources.term.${code}`, `student.exercise.${code}`]) { const translated = t(key); if (translated !== key) return translated; } return /^[a-z][a-z0-9_]+$/i.test(value) ? labelize(value) : value; }
function resourceValue(value: unknown, t: (key: string) => string) { if (typeof value === 'boolean') return t(value ? 'resources.yes' : 'resources.no'); if (typeof value !== 'string') return primitive(value); const code = value.trim(); if (!/^[a-z][a-z0-9_]*$/i.test(code)) return value; for (const key of [`resources.term.${code.toLowerCase()}`, `student.exercise.${code.toLowerCase()}`]) { const translated = t(key); if (translated !== key) return translated; } return code.includes('_') ? labelize(code) : value; }
function normalizeFacet(value: unknown) { return String(value ?? '').trim().toLocaleLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' '); }
function sharedFacetKey(facet: SharedResourceFacet, value: string) {
  if (facet === 'subject') return canonicalSubjectKey(value);
  if (facet === 'stage') return canonicalLearnerStageKey(value);
  return normalizeFacet(value).replace(/^(beginner|intermediate|advanced) band$/, '$1');
}
function primitive(value: unknown) { if (typeof value === 'boolean') return value ? 'Yes' : 'No'; if (value === null || value === undefined) return ''; return String(value); }
function today() { return new Date().toISOString().slice(0, 10); }
function youtubeId(value: string) { return value.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?v=|embed\/|shorts\/))([A-Za-z0-9_-]{6,})/i)?.[1] || ''; }

function ContentValue({ name, value, depth = 0 }: { name: string; value: unknown; depth?: number }) {
  const { t } = useAppPreferences();
  const normalizedName = name.toLowerCase();
  if (OMIT_KEYS.has(name) || normalizedName.includes('base64') || normalizedName.includes('image') || normalizedName.includes('thumbnail')) return null;
  if (value === null || value === '' || value === undefined || (Array.isArray(value) && value.length === 0)) return null;
  if (depth > 3) return null;
  if (Array.isArray(value)) return <Disclosure title={resourceLabel(name, t)} summary={t('resources.itemCount', { count: value.length })} defaultOpen={depth === 0 && value.length <= 4} style={styles.contentSection}>{value.map((item, index) => typeof item === 'object' && item !== null ? <Panel key={index} style={styles.nestedCard}>{Object.entries(item as Record<string, unknown>).map(([key, child]) => <ContentValue key={key} name={key} value={child} depth={depth + 1} />)}</Panel> : <Text key={index} style={styles.bullet}>• {resourceValue(item, t)}</Text>)}</Disclosure>;
  if (typeof value === 'object') { const entries = Object.entries(value as Record<string, unknown>); return <Disclosure title={resourceLabel(name, t)} summary={t('resources.fieldCount', { count: entries.length })} defaultOpen={depth === 0 && entries.length <= 5} style={styles.contentSection}>{entries.map(([key, child]) => <ContentValue key={key} name={key} value={child} depth={depth + 1} />)}</Disclosure>; }
  const display = resourceValue(value, t);
  if (display.startsWith('data:') || display.length > 12000) return null;
  return <View style={styles.contentLine}><Text style={styles.contentLabel}>{resourceLabel(name, t)}</Text><Text style={styles.contentText}>{display}</Text></View>;
}

function GridPreview({ grid, watermark }: { grid: string[][]; watermark?: string }) {
  const columns = Math.max(1, grid[0]?.length || 1);
  const cell = Math.min(32, 320 / columns);
  return <View style={[styles.gridFrame, { width: columns * cell }]}>
    {watermark ? <Image source={{ uri: watermark }} style={styles.gridWatermark} contentFit="contain" /> : null}
    {grid.map((row, rowIndex) => <View key={rowIndex} style={styles.gridRow}>{row.map((letter, columnIndex) => <Text key={columnIndex} style={[styles.gridCell, { width: cell, height: cell, lineHeight: cell - 2 }]}>{letter}</Text>)}</View>)}
  </View>;
}

function ResourceDetailContent({ kind, detail, locale, variant }: { kind: PublicResourceKind; detail: Record<string, unknown>; locale: 'en' | 'es' | 'tr'; variant: 'full' | 'student' | 'teacher' | 'answers' }) {
  const { t } = useAppPreferences();
  if (kind === 'plan' || kind === 'worksheet' || kind === 'exam') {
    const sections = resourceSections(detail, kind === 'plan' ? 'full' : variant, locale);
    return <View style={styles.structuredContent}>{sections.map((section, index) => <View key={`${section.heading}-${index}`} style={styles.documentSection}>{section.heading ? <Text style={styles.structuredTitle}>{resourceLabel(section.heading, t)}</Text> : null}{section.visuals?.map((url, visualIndex) => <Image key={visualIndex} source={{ uri: url }} style={styles.documentVisual} contentFit="contain" />)}{(kind === 'worksheet' && (section.table || section.grid) ? [] : section.lines).map((line, lineIndex) => <Text key={lineIndex} style={styles.contentText}>{resourceValue(line, t)}</Text>)}{section.table?.map((cells, rowIndex) => <View key={rowIndex} style={styles.documentRow}>{cells.map((cell, cellIndex) => <Text key={cellIndex} style={[styles.contentText, { flex: cellIndex === 1 && cells.length === 3 ? 0.3 : 1 }]}>{resourceValue(cell, t)}</Text>)}</View>)}{section.grid ? <GridPreview grid={section.grid} watermark={section.watermark} /> : null}</View>)}</View>;
  }
  if (kind === 'oral_presentation') {
    const oral = (detail.oral_data && typeof detail.oral_data === 'object' ? detail.oral_data : {}) as Record<string, unknown>;
    const showTeacherContent = variant !== 'student';
    const rubric = Array.isArray(oral.rubric) ? oral.rubric as Record<string, unknown>[] : [];
    const picture = oral.picture && typeof oral.picture === 'object' ? oral.picture as Record<string, unknown> : {};
    return <View style={styles.structuredContent}><Text style={styles.structuredTitle}>{String(oral.title || detail.title || '')}</Text><Text style={styles.contentText}>{oralExerciseLabel(String(oral.exercise_type || ''), locale)}</Text><Text style={styles.contentText}>{String(oral.student_instructions || '')}</Text>{picture.image_data_url ? <Image source={{ uri: String(picture.image_data_url) }} style={styles.documentVisual} contentFit="contain" /> : null}{oral.stimulus && (showTeacherContent || oral.exercise_type !== 'picture_description') ? <Text style={styles.contentText}>{String(oral.stimulus)}</Text> : null}{showTeacherContent && oral.expected_response ? <Text style={styles.contentText}>{String(oral.expected_response)}</Text> : null}<Text style={styles.contentText}>{t('oral.duration')}: {String(oral.max_duration_seconds || '')} s</Text>{showTeacherContent ? rubric.map((criterion, index) => <Text key={index} style={styles.contentText}>{String(criterion.label || '')} · {String(criterion.max_score || '')}</Text>) : null}</View>;
  }
  if (kind === 'program') {
    const units = Array.isArray(detail.units) ? detail.units as Record<string, unknown>[] : [];
    const topics = Array.isArray(detail.topics) ? detail.topics as Record<string, unknown>[] : [];
    return <View style={styles.structuredContent}>
      {detail.program_overview ? <View style={styles.overviewPanel}><Text style={styles.structuredTitle}>{t('resources.programOverview')}</Text><Text style={styles.overviewText}>{resourceValue(detail.program_overview, t)}</Text></View> : null}
      <Text style={styles.structuredTitle}>{t('resources.programStructure')}</Text>
      {units.map((unit, unitIndex) => {
        const unitNumber = Number(unit.unit_number || unitIndex + 1);
        const unitTopics = topics.filter((topic) => Number(topic.unit_number) === unitNumber);
        return <Disclosure key={String(unit.id || unitNumber)} title={`${t('resources.unit')} ${unitNumber}: ${String(unit.title || '')}`} summary={t('resources.topicCount', { count: unitTopics.length })} defaultOpen={unitIndex === 0} style={styles.contentSection}>
          {unit.overview ? <Text style={styles.overviewText}>{resourceValue(unit.overview, t)}</Text> : null}
          {['unit_objectives', 'recommended_lesson_purposes', 'recommended_worksheet_types', 'recommended_exam_exercise_types'].map((field) => <ContentValue key={field} name={field} value={unit[field]} />)}
          {unitTopics.map((topic, topicIndex) => <View key={String(topic.id || topicIndex)} style={styles.topicDetail}><Text style={styles.topicDetailTitle}>{t('resources.topicNumber', { number: Number(topic.topic_number || topicIndex + 1) })}: {String(topic.title || '')}</Text>{['subtopic', 'lesson_focus', 'lesson_purpose', 'student_summary', 'learning_objectives', 'success_criteria', 'student_can_do', 'suggested_worksheet_types', 'suggested_exam_exercise_types', 'homework_idea', 'teacher_notes'].map((field) => <ContentValue key={field} name={field} value={topic[field]} />)}</View>)}
        </Disclosure>;
      })}
    </View>;
  }
  const payload = detail;
  return <View style={styles.structuredContent}><Text style={styles.structuredTitle}>{kind === 'video' ? t('resources.videoDetails') : t('resources.resourceContents')}</Text>{Object.entries(payload as Record<string, unknown>).map(([key, value]) => <ContentValue key={key} name={key} value={value} />)}</View>;
}

function ResourceCard({ item, onOpen, chosen, onChoose }: { item: PublicResource; onOpen: () => void; chosen: boolean; onChoose: () => void }) {
  const { language } = useAppPreferences();
  const displayed = item.kind === 'oral_presentation' ? { ...item, description: oralExerciseLabel(String(item.raw.exercise_type || ''), language) } : item;
  return <View style={[styles.resourceSlot, chosen && styles.resourceSlotChosen]}>
    <ResourceShowcaseCard compact item={displayed} onPress={onOpen} />
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: chosen }} accessibilityLabel={`Select ${item.title}`} onPress={onChoose} style={[styles.selectMark, chosen && styles.selectMarkActive]}><Text style={[styles.selectMarkText, !chosen && styles.selectMarkTextIdle]}>{chosen ? '✓' : ''}</Text></Pressable>
  </View>;
}

export default function ResourcesScreen() {
  const { language, t } = useAppPreferences();
  const exploreCopy = publicExploreCopy(language);
  const params = useLocalSearchParams<{ query?: string; subject?: string; scope?: string; kind?: string; resourceId?: string; returnNonce?: string; from?: string; student?: string; targetRosterId?: string; tool?: string; assign?: string; saveAfterSignIn?: string }>();
  const fromStudentRecommendations = params.from === 'student-recommendations' && Boolean(params.student);
  const fromGeneration = params.from === 'smart-tools';
  const fromExplorer = params.from === 'explorer';
  const backToGeneration = () => {
    if (router.canGoBack()) router.back();
    else if (params.tool === 'oral_presentation') router.replace('/oral-presentations');
    else router.replace({ pathname: '/smart-tools', params: { tool: params.tool || params.kind || 'plan' } });
  };
  const backToExplorer = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/', params: { from: 'explorer', tool: params.tool || params.kind || 'plan' } });
  };
  const backToStudentRecommendations = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/students', params: { section: 'progress', student: String(params.student), learningTab: 'recommendations' } });
  };
  const initialScope: ResourceScope = params.scope === 'community' || params.scope === 'archive' ? params.scope : 'mine';
  const initialKind: ResourceViewKind = params.kind === 'plan' || params.kind === 'worksheet' || params.kind === 'exam' || params.kind === 'video' || params.kind === 'oral_presentation' || (PROFESSIONAL_EXPO_ENABLED && params.kind === 'professional') ? params.kind : 'program';
  const [scope, setScope] = useState<ResourceScope>(initialScope); const [kind, setKind] = useState<ResourceViewKind>(initialKind);
  useEffect(() => { if (!params.returnNonce) return; setScope(initialScope); setKind(initialKind); }, [params.returnNonce, initialScope, initialKind]);
  const [resources, setResources] = useState<PublicResource[]>([]); const [unavailable, setUnavailable] = useState<PublicResourceKind[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const [savedKeys, setSavedKeys] = useState<string[]>([]); const [savedOnly, setSavedOnly] = useState(false); const [savingPublic, setSavingPublic] = useState(false);
  const handoffAttempted = useRef('');
  const [query, setQuery] = useState('');
  const [subject, setSubject] = useState('All subjects');
  const [stage, setStage] = useState('All stages');
  const [level, setLevel] = useState('All levels');
  const [communityFilters, setCommunityFilters] = useState<Partial<Record<ResourceViewKind, CommunityFilters>>>({});
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<PublicResource | null>(null); const [detail, setDetail] = useState<Record<string, unknown> | null>(null); const [detailLoading, setDetailLoading] = useState(false); const [message, setMessage] = useState(''); const [messageTone, setMessageTone] = useState<'success' | 'error'>('error'); const [previewVariant, setPreviewVariant] = useState<'student' | 'teacher' | 'answers'>('student');
  const [refinePrompt, setRefinePrompt] = useState(''); const [refining, setRefining] = useState(false); const [refinedContent, setRefinedContent] = useState<Record<string, unknown> | null>(null); const [refinedRevision, setRefinedRevision] = useState(0);
  const [contentDraftDirty, setContentDraftDirty] = useState(false);
  const [generationFeedbackRevision, setGenerationFeedbackRevision] = useState(0);
  const [scoreRefreshPending, setScoreRefreshPending] = useState(false);
  const [generatingCover, setGeneratingCover] = useState(false);
  const [generatingPicture, setGeneratingPicture] = useState(false);
  const [coverImageLoading, setCoverImageLoading] = useState(false);
  const [coverImageError, setCoverImageError] = useState(false);
  const [chosenIds, setChosenIds] = useState<string[]>([]); const [groupOpen, setGroupOpen] = useState(false); const [visibilityOpen, setVisibilityOpen] = useState(false); const [bulkAssignOpen, setBulkAssignOpen] = useState(false); const [bulkBusy, setBulkBusy] = useState(false); const [shareOpen, setShareOpen] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const bulkDeleteInFlight = useRef(false);
  const bulkAssignmentInFlight = useRef(false);
  const [pendingOralBatch, setPendingOralBatch] = useState<BulkAssignment | null>(null);
  const [oralAuthorizationAcknowledged, setOralAuthorizationAcknowledged] = useState(false);
  const [connections, setConnections] = useState<TeacherConnection[]>([]); const [programTargets, setProgramTargets] = useState<TeacherConnection[]>([]); const [showAssign, setShowAssign] = useState(false); const [connectionIds, setConnectionIds] = useState<string[]>([]); const [dueDate, setDueDate] = useState(''); const [teacherNote, setTeacherNote] = useState(''); const [assigning, setAssigning] = useState(false); const [assignmentFailures, setAssignmentFailures] = useState<string[]>([]); const [showEdit, setShowEdit] = useState(false); const [showContentEdit, setShowContentEdit] = useState(false); const [savingContent, setSavingContent] = useState(false); const [editTitle, setEditTitle] = useState(''); const [editTopic, setEditTopic] = useState(''); const [editSubject, setEditSubject] = useState(''); const [editStage, setEditStage] = useState(''); const [editLevel, setEditLevel] = useState(''); const [confirmDelete, setConfirmDelete] = useState(false);
  const hydratedImages = useRef(new Set<string>());
  const openedDeepLink = useRef('');
  const metadataPanelRef = useRef<View>(null);
  const contentPanelRef = useRef<View>(null);
  const assignPanelRef = useRef<View>(null);
  const metadataTriggerRef = useRef<View>(null);
  const contentTriggerRef = useRef<View>(null);
  const assignTriggerRef = useRef<View>(null);

  useEffect(() => { if (typeof params.query === 'string') setQuery(params.query); if (typeof params.subject === 'string') setSubject(params.subject); }, [params.query, params.subject]);

  const load = useCallback(async () => { setLoading(true); setError(''); try { const result = await getResourceLibrary(scope); setResources(result.resources); setUnavailable(result.unavailable); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Resources could not be loaded.'); } finally { setLoading(false); } }, [scope]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (scope !== 'community') return; void getSavedPublicResources().then((rows) => setSavedKeys(rows.map((row) => `${row.resource_kind}:${row.resource_id}`))).catch(() => setSavedKeys([])); }, [scope]);
  useFocusEffect(useCallback(() => { let active = true; void Promise.all([getTeacherConnections(), getProgramAssignmentTargets()]).then(([rows, targets]) => { if (!active) return; setConnections(rows.filter((row) => String(row.status) === 'active')); setProgramTargets(targets); }).catch(() => { if (active) { setConnections([]); setProgramTargets([]); } }); return () => { active = false; }; }, []));
  useEffect(() => { if (selected?.kind !== 'program' || !params.targetRosterId || !showAssign) return; const target = programTargets.find((row) => String(row.roster_student_id) === String(params.targetRosterId)); if (target) setConnectionIds((current) => current.length ? current : [String(target.id)]); }, [params.targetRosterId, programTargets, selected?.kind, showAssign]);
  useEffect(() => {
    setPage(1); setSelected(null); setDetail(null); setChosenIds([]); setGroupOpen(false); setVisibilityOpen(false); setBulkAssignOpen(false); setShareOpen(false); setPendingOralBatch(null);
  }, [kind, params.subject, scope]);
  const kindResources = useMemo(() => kind === 'professional' ? [] : resources.filter((item) => item.kind === kind), [kind, resources]);
  const subtypeOf = (item: PublicResource) => String(item.kind === 'plan' ? item.raw.lesson_purpose || '' : item.kind === 'worksheet' ? item.raw.worksheet_type || '' : '');
  const sourceOf = (item: PublicResource) => String(item.raw.source_type || item.raw.planner_mode || item.raw.generation_mode || '');
  const showCommunityFilters = scope === 'community' && (kind === 'plan' || kind === 'worksheet');
  const { subtype: resourceSubtype, source: resourceSource } = (showCommunityFilters && communityFilters[kind]) || DEFAULT_COMMUNITY_FILTERS;
  const updateCommunityFilter = (field: keyof CommunityFilters, value: string) => {
    setCommunityFilters((current) => ({
      ...current,
      [kind]: { ...(current[kind] || DEFAULT_COMMUNITY_FILTERS), [field]: value },
    }));
  };
  const subtypeOptions = [...new Set(['All types', ...kindResources.map(subtypeOf).filter(Boolean), resourceSubtype])];
  const sourceOptions = [...new Set(['All sources', ...kindResources.map(sourceOf).filter(Boolean), resourceSource])];
  const sharedFilterDefinitions = [
    { key: 'subject', value: subject, all: 'All subjects', setValue: setSubject, format: canonicalSubjectLabel },
    { key: 'stage', value: stage, all: 'All stages', setValue: setStage, format: learnerStageLabel },
    { key: 'level', value: level, all: 'All levels', setValue: setLevel, format: resourceLabel },
  ] as const;
  const sharedFacets = sharedFilterDefinitions.map(({ key, value, all, setValue, format }) => {
    const available = new Map<string, string>();
    const selectedKey = sharedFacetKey(key, value);
    for (const item of kindResources) {
      if (item[key]) available.set(sharedFacetKey(key, item[key]), item[key]);
    }
    if (value !== all && !available.has(selectedKey)) available.set(selectedKey, value);
    return {
      key,
      label: t(`resources.${key}`),
      value: value === all ? all : available.get(selectedKey) || value,
      allValue: all,
      allLabel: t(`resources.all${key[0].toUpperCase()}${key.slice(1)}s`),
      options: [...available.values()].sort((a, b) => a.localeCompare(b)).map((option) => ({ value: option, label: format(option, t) })),
      onChange: setValue,
    };
  });
  const filtered = useMemo(() => {
    const needle = normalizeFacet(query);
    const subjectKey = sharedFacetKey('subject', subject);
    const stageKey = sharedFacetKey('stage', stage);
    const levelKey = sharedFacetKey('level', level);
    return kindResources.filter((item) =>
      (!savedOnly || scope !== 'community' || savedKeys.includes(`${item.kind}:${item.id}`)) &&
      (subject === 'All subjects' || sharedFacetKey('subject', item.subject) === subjectKey) &&
      (stage === 'All stages' || sharedFacetKey('stage', item.stage) === stageKey) &&
      (level === 'All levels' || sharedFacetKey('level', item.level) === levelKey) &&
      (resourceSubtype === 'All types' || normalizeFacet(subtypeOf(item)) === normalizeFacet(resourceSubtype)) &&
      (resourceSource === 'All sources' || normalizeFacet(sourceOf(item)) === normalizeFacet(resourceSource)) &&
      (!needle || normalizeFacet([item.title, item.description, item.topic, item.subject, canonicalSubjectLabel(item.subject), item.stage, item.level, item.author, ...Object.values(item.raw).filter((value) => typeof value === 'string')].join(' ')).includes(needle)));
  }, [kindResources, level, query, resourceSource, resourceSubtype, savedKeys, savedOnly, scope, stage, subject]);
  const pages = Math.max(1, Math.ceil(filtered.length / 18));
  const currentPage = Math.min(page, pages);
  const visible = useMemo(() => filtered.slice((currentPage - 1) * 18, currentPage * 18), [filtered, currentPage]);
  const chosenResources = useMemo(() => kindResources.filter((item) => chosenIds.includes(item.id)), [chosenIds, kindResources]);
  const programBatch = chosenResources.length > 0 && chosenResources.every((row) => row.kind === 'program');
  const bulkTargets = programBatch ? programTargets : connections;
  const publicCount = chosenResources.filter((item) => item.raw.is_public === true || String(item.raw.is_public).toLowerCase() === 'true').length;
  const privateCount = chosenResources.length - publicCount;
  const visibilityAction = t(!chosenResources.length ? 'resources.changeVisibility' : publicCount === chosenResources.length ? 'resources.makePrivate' : privateCount === chosenResources.length ? 'resources.makePublic' : 'resources.chooseVisibility');
  const shareable = chosenResources.filter((item) => item.raw.is_public === true || String(item.raw.is_public).toLowerCase() === 'true').filter((item) => String(item.raw.status || 'active') !== 'archived');
  const shareLinks = shareable.map((item) => ({ title: item.title, url: `https://app.masterclassio.com/?resourceKind=${encodeURIComponent(item.kind)}&resourceId=${encodeURIComponent(item.id)}&audience=teacher` }));
  useEffect(() => setPage(1), [level, query, resourceSource, resourceSubtype, stage, subject]);
  useEffect(() => setConfirmBulkDelete(false), [chosenIds, kind, scope]);
  useEffect(() => { if (kind === 'professional') return; const missing = visible.filter((item) => !item.imageUrl && !hydratedImages.current.has(`${item.kind}:${item.id}`)); if (!missing.length) return; missing.forEach((item) => hydratedImages.current.add(`${item.kind}:${item.id}`)); void getResourcePreviewImages(kind, missing.map((item) => item.id)).then((images) => { if (!Object.keys(images).length) return; setResources((current) => current.map((item) => item.kind === kind && images[item.id] ? { ...item, imageUrl: images[item.id] } : item)); }); }, [kind, visible]);

  const openResource = useCallback(async (item: PublicResource, expandAssign = false) => { setSelected(item); setDetail(null); setDetailLoading(true); setCoverImageLoading(false); setCoverImageError(false); setMessage(''); setAssignmentFailures([]); setScoreRefreshPending(false); setRefinedContent(null); setRefinePrompt(''); setContentDraftDirty(false); setOralAuthorizationAcknowledged(false); setPreviewVariant(scope === 'community' ? 'student' : 'teacher'); setShowAssign(expandAssign); setConnectionIds([]); setShowEdit(false); setShowContentEdit(false); setConfirmDelete(false); setEditTitle(item.title); setEditTopic(item.topic); setEditSubject(item.subject); setEditStage(item.kind === 'program' || item.kind === 'plan' || item.kind === 'worksheet' || item.kind === 'exam' ? canonicalLearnerStageKey(item.stage) : item.stage); setEditLevel((item.kind === 'program' || item.kind === 'plan' || item.kind === 'worksheet' || item.kind === 'exam') && ACADEMIC_LEVELS.includes(`${item.level.toLowerCase()}_band`) ? `${item.level.toLowerCase()}_band` : item.level); try { const loadedDetail = await getResourceDetail(item.kind, item.id); setDetail(loadedDetail); const loadedImage = extractResourceImageUrl(loadedDetail); if (loadedImage) setSelected((current) => current?.id === item.id ? { ...current, imageUrl: loadedImage } : current); } catch (reason) { setMessageTone('error'); setMessage(reason instanceof Error ? reason.message : 'The resource detail could not be loaded.'); } finally { setDetailLoading(false); } }, [scope]);
  useEffect(() => {
    const resourceId = typeof params.resourceId === 'string' ? params.resourceId : '';
    const deepLink = `${scope}:${kind}:${resourceId}:${params.returnNonce || ''}`;
    if (!resourceId || loading || error || openedDeepLink.current === deepLink) return;
    openedDeepLink.current = deepLink;
    const match = resources.find((item) => item.kind === kind && String(item.id) === resourceId);
    if (match) void openResource(match, params.assign === '1');
    else if (scope === 'community' && ['program', 'plan', 'worksheet', 'exam', 'video'].includes(kind)) {
      void getPublicResourceDetail(kind as PublicResourceKind, resourceId)
        .then((item) => openResource(item, params.assign === '1'))
        .catch(() => { setMessageTone('error'); setMessage(t('resources.resourceUnavailable')); });
    }
  }, [error, kind, loading, openResource, params.resourceId, params.returnNonce, params.assign, resources, scope, t]);
  const toggleSavedPublic = useCallback(async (item: PublicResource) => {
    if (savingPublic) return;
    setSavingPublic(true); setMessage('');
    const key = `${item.kind}:${item.id}`;
    try {
      if (savedKeys.includes(key)) {
        await removeSavedPublicResource(item.kind, item.id);
        setSavedKeys((current) => current.filter((value) => value !== key));
        setMessage(exploreCopy.publicResourceRemoved);
      } else {
        await savePublicResource(item.kind, item.id);
        setSavedKeys((current) => current.includes(key) ? current : [...current, key]);
        setMessage(exploreCopy.publicResourceSaved);
      }
      setMessageTone('success');
    } catch {
      setMessageTone('error'); setMessage(exploreCopy.publicResourceSaveFailed);
    } finally { setSavingPublic(false); }
  }, [exploreCopy, savedKeys, savingPublic]);
  useEffect(() => {
    if (params.saveAfterSignIn !== '1' || scope !== 'community' || !selected || !detail ||
        selected.kind !== params.kind || selected.id !== params.resourceId) return;
    const key = `${selected.kind}:${selected.id}`;
    if (handoffAttempted.current === key) return;
    handoffAttempted.current = key;
    void getPublicResourceHandoff().then(async (pending) => {
      if (!pending || `${pending.kind}:${pending.id}` !== key) return;
      await savePublicResource(selected.kind, selected.id);
      setSavedKeys((current) => current.includes(key) ? current : [...current, key]);
      setMessageTone('success'); setMessage(exploreCopy.publicResourceSaved);
      await clearPublicResourceHandoff();
    }).catch(() => { setMessageTone('error'); setMessage(exploreCopy.publicResourceSaveFailed); });
  }, [detail, exploreCopy.publicResourceSaveFailed, exploreCopy.publicResourceSaved, params.kind, params.resourceId, params.saveAfterSignIn, scope, selected]);
  const changeState = async (updates: { is_public?: boolean; status?: string }) => { if (!selected) return; const resource = selected; setMessage(''); try { await updateResourceState(resource.kind, resource.id, updates); setMessageTone('success'); setMessage(updates.status === 'archived' ? 'Resource archived.' : updates.status === 'active' ? 'Resource restored.' : updates.is_public ? 'Resource is now public.' : 'Resource is now private.'); if (updates.is_public !== undefined) { setSelected((current) => current?.id === resource.id && current.kind === resource.kind ? { ...current, raw: { ...current.raw, is_public: updates.is_public } } : current); setDetail((current) => current ? { ...current, is_public: updates.is_public } : current); setResources((current) => current.map((item) => item.id === resource.id && item.kind === resource.kind ? { ...item, raw: { ...item.raw, is_public: updates.is_public } } : item)); return; } setSelected(null); setDetail(null); if (params.resourceId) { router.replace({ pathname: '/resources', params: { scope, kind } }); } await load(); } catch (reason) { setMessageTone('error'); setMessage(reason instanceof Error ? reason.message : 'The resource could not be updated.'); } };
  const isLanguageProgram = ['english', 'spanish', 'turkish'].includes(canonicalSubjectKey(selected?.subject || ''));
  const saveMetadata = async () => { if (!selected || !editTitle.trim() || editTitle.trim().length > 200 || editTopic.length > 200 || !editSubject.trim()) return setMessage(t('resources.titleRequired')); if ((selected.kind === 'program' || selected.kind === 'plan' || selected.kind === 'worksheet' || selected.kind === 'exam') && (!PROGRAM_STAGES.includes(editStage) || !(isLanguageProgram ? LANGUAGE_LEVELS : ACADEMIC_LEVELS).includes(editLevel))) return setMessage(t('resources.invalidStageLevel')); try { await updateResourceMetadata(selected.kind, selected.id, { title: editTitle, topic: selected.kind === 'program' ? undefined : editTopic, subject: selected.kind === 'program' || selected.kind === 'worksheet' || selected.kind === 'exam' ? undefined : editSubject, learnerStage: editStage, level: editLevel }); setMessageTone('success'); setMessage(t('resources.metadataSaved')); setShowEdit(false); setSelected({ ...selected, title: editTitle, topic: selected.kind === 'program' ? selected.topic : editTopic, subject: selected.kind === 'program' || selected.kind === 'worksheet' || selected.kind === 'exam' ? selected.subject : editSubject, stage: editStage, level: editLevel }); setDetail(await getResourceDetail(selected.kind, selected.id)); if (selected.kind === 'worksheet' || selected.kind === 'exam') { try { await refreshResourceScores(selected.kind, selected.id); setScoreRefreshPending(false); } catch { setScoreRefreshPending(true); setMessageTone('error'); setMessage(t('resources.contentSavedScoresPending')); } } } catch (reason) { setMessageTone('error'); setMessage(reason instanceof Error ? reason.message : t('resources.metadataSaveFailed')); } };
  const saveContent = async (content: Record<string, unknown>) => {
    if (!selected || !['plan', 'worksheet', 'exam'].includes(selected.kind) || savingContent) return;
    const resource = selected;
    setSavingContent(true); setMessage('');
    try {
      await updateResourceContent(resource.kind as 'plan' | 'worksheet' | 'exam', resource.id, (resource.kind === 'plan' || resource.kind === 'worksheet' || resource.kind === 'exam') && detail?.[resource.kind === 'plan' ? 'plan_json' : resource.kind === 'exam' ? 'exam_data' : 'worksheet_json'] && typeof detail[resource.kind === 'plan' ? 'plan_json' : resource.kind === 'exam' ? 'exam_data' : 'worksheet_json'] === 'object' ? resource.kind === 'exam' ? { ...content, exam_data: { ...(detail.exam_data as Record<string, unknown>), ...((content.exam_data as Record<string, unknown>) || {}), cover_image: (content.exam_data as Record<string, unknown>)?.cover_image || (detail.exam_data as Record<string, unknown>).cover_image } } : { ...(detail[resource.kind === 'plan' ? 'plan_json' : 'worksheet_json'] as Record<string, unknown>), ...content, cover_image: content.cover_image || (detail[resource.kind === 'plan' ? 'plan_json' : 'worksheet_json'] as Record<string, unknown>).cover_image } : content);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : t('resources.contentSaveFailed'));
      setSavingContent(false);
      return;
    }
    // The database write succeeded. Close the editor and refresh the detail
    // before attempting the independent, potentially slow score repair.
    setShowContentEdit(false); setContentDraftDirty(false); setRefinedContent(null); setGenerationFeedbackRevision((value) => value + 1);
    setMessageTone('success'); setMessage(t('resources.contentSaved'));
    try { setDetail(await getResourceDetail(resource.kind, resource.id)); }
    catch { setMessageTone('error'); setMessage(t('resources.contentSavedReloadFailed')); }
    if (resource.kind === 'worksheet' || resource.kind === 'exam') {
      try { await refreshResourceScores(resource.kind, resource.id); setScoreRefreshPending(false); }
      catch {
        setScoreRefreshPending(true);
        setMessageTone('error'); setMessage(t('resources.contentSavedScoresPending'));
      }
    }
    setSavingContent(false);
  };
  const retryScoreRefresh = async () => {
    if (!selected || (selected.kind !== 'worksheet' && selected.kind !== 'exam')) return;
    setScoreRefreshPending(false);
    try { await refreshResourceScores(selected.kind, selected.id); setMessageTone('success'); setMessage(t('resources.scoresRefreshed')); }
    catch { setScoreRefreshPending(true); setMessageTone('error'); setMessage(t('resources.contentSavedScoresPending')); }
  };
  const closePlanEditor = () => {
    if (!selected || !['plan', 'worksheet', 'exam', 'oral_presentation'].includes(selected.kind)) return;
    const dirtyMetadata = showEdit && (editTitle !== selected.title || editTopic !== selected.topic || editSubject !== selected.subject || editStage !== canonicalLearnerStageKey(selected.stage) || editLevel !== (ACADEMIC_LEVELS.includes(`${selected.level.toLowerCase()}_band`) ? `${selected.level.toLowerCase()}_band` : selected.level));
    const dirtyContent = showContentEdit && (contentDraftDirty || Boolean(refinePrompt.trim()) || Boolean(refinedContent));
    const close = () => { setShowEdit(false); setShowContentEdit(false); setContentDraftDirty(false); setRefinePrompt(''); setRefinedContent(null); };
    if (!dirtyMetadata && !dirtyContent) return close();
    if (Platform.OS === 'web') { if (globalThis.confirm(t('resources.discardUnsavedPrompt'))) close(); return; }
    Alert.alert(t('resources.unsavedChanges'), t('resources.discardUnsavedPrompt'), [{ text: t('resources.keepEditing'), style: 'cancel' }, { text: t('resources.discardChanges'), style: 'destructive', onPress: close }]);
  };
  const closePlanAssignment = () => {
    const close = () => { setShowAssign(false); setConnectionIds([]); setDueDate(''); setTeacherNote(''); };
    if (!connectionIds.length && !dueDate.trim() && !teacherNote.trim()) return close();
    if (Platform.OS === 'web') { if (globalThis.confirm(t('resources.discardUnsavedPrompt'))) close(); return; }
    Alert.alert(t('resources.unsavedChanges'), t('resources.discardUnsavedPrompt'), [{ text: t('resources.keepEditing'), style: 'cancel' }, { text: t('resources.discardChanges'), style: 'destructive', onPress: close }]);
  };
  useEffect(() => {
    if (Platform.OS !== 'web' || !['plan', 'worksheet', 'exam', 'oral_presentation'].includes(selected?.kind || '') || (!showEdit && !showContentEdit && !showAssign)) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if ([metadataTriggerRef, contentTriggerRef, assignTriggerRef].some((ref) => ref.current && (ref.current as unknown as HTMLElement).contains(target))) return;
      if ((showEdit && metadataPanelRef.current && (metadataPanelRef.current as unknown as HTMLElement).contains(target)) || (showContentEdit && contentPanelRef.current && (contentPanelRef.current as unknown as HTMLElement).contains(target)) || (showAssign && assignPanelRef.current && (assignPanelRef.current as unknown as HTMLElement).contains(target))) return;
      const dirty = (showEdit && (editTitle !== selected?.title || editTopic !== selected?.topic || editStage !== canonicalLearnerStageKey(selected?.stage || '') || editLevel !== selected?.level)) || (showContentEdit && (contentDraftDirty || Boolean(refinePrompt.trim()) || Boolean(refinedContent))) || (showAssign && (connectionIds.length > 0 || Boolean(dueDate.trim()) || Boolean(teacherNote.trim())));
      if (dirty) { event.preventDefault(); event.stopPropagation(); }
      if (showEdit && metadataPanelRef.current && !(metadataPanelRef.current as unknown as HTMLElement).contains(target)) closePlanEditor();
      if (showContentEdit && contentPanelRef.current && !(contentPanelRef.current as unknown as HTMLElement).contains(target)) closePlanEditor();
      if (showAssign && assignPanelRef.current && !(assignPanelRef.current as unknown as HTMLElement).contains(target)) closePlanAssignment();
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  });
  const generateCover = async () => { if (!selected || !['plan', 'worksheet', 'exam', 'oral_presentation'].includes(selected.kind) || !detail || generatingCover) return; setGeneratingCover(true); setMessage(''); try { const oral = detail.oral_data as Record<string, unknown> | undefined; const pictureCover = selected.kind === 'oral_presentation' && oral?.exercise_type === 'picture_description'; const cover = await generateLessonPlanCover(selected.id, selected.kind as 'plan' | 'worksheet' | 'exam' | 'oral_presentation', pictureCover ? 'picture' : 'cover'); if (selected.kind === 'oral_presentation') await updateGeneratedMaterial('oral_presentation', selected.id, { ...oral, cover_image: cover, ...(pictureCover ? { picture: cover } : {}) }); else await saveLessonPlanCover(selected.id, cover, selected.kind as 'plan' | 'worksheet' | 'exam'); setDetail(await getResourceDetail(selected.kind, selected.id)); if (typeof cover.image_data_url === 'string') { setCoverImageError(false); setSelected({ ...selected, imageUrl: cover.image_data_url }); } setMessageTone('success'); setMessage(t('planView.imageSaved')); } catch (reason) { setMessageTone('error'); setMessage(reason instanceof Error && reason.message === 'image_provider_credit' ? t('planView.imageProviderCredit') : reason instanceof Error ? reason.message : t('planView.imageFailed')); } finally { setGeneratingCover(false); } };
  const generateOralPicture = async () => { if (!selected || selected.kind !== 'oral_presentation' || !detail || generatingPicture) return; setGeneratingPicture(true); setMessage(''); try { const picture = await generateLessonPlanCover(selected.id, 'oral_presentation', 'picture'); await updateGeneratedMaterial('oral_presentation', selected.id, { ...(detail.oral_data as Record<string, unknown> || {}), picture, cover_image: picture }); setDetail(await getResourceDetail('oral_presentation', selected.id)); if (typeof picture.image_data_url === 'string') { setCoverImageError(false); setSelected({ ...selected, imageUrl: picture.image_data_url }); } setMessageTone('success'); setMessage(t('planView.imageSaved')); } catch (reason) { setMessageTone('error'); setMessage(reason instanceof Error ? reason.message : t('oral.pictureFailed')); } finally { setGeneratingPicture(false); } };
  const refineContent = async () => { if (!selected || !['plan', 'worksheet', 'exam'].includes(selected.kind) || !refinePrompt.trim() || refining) return; setRefining(true); setMessage(''); setRefinedContent(null); try { setRefinedContent(await refineResourceContent(selected.kind as 'plan' | 'worksheet' | 'exam' | 'exam', selected.id, refinePrompt.trim())); setRefinedRevision((value) => value + 1); setMessageTone('success'); setMessage(t('resources.proposalHelp')); } catch (reason) { setMessageTone('error'); setMessage(reason instanceof Error ? reason.message : 'Classio could not refine this resource.'); } finally { setRefining(false); } };
  const permanentlyDelete = async () => { if (!selected) return; if (!confirmDelete) return setConfirmDelete(true); try { await deleteResourcePermanently(selected.kind, selected.id); setMessageTone('success'); setMessage(t('resources.bulkDeleteSuccess', { count: 1 })); setSelected(null); setDetail(null); await load(); } catch (reason) { setMessageTone('error'); setMessage(reason instanceof Error ? reason.message : t('resources.deleteFailed')); } };
  const assignmentError = (reason: unknown) => {
    const code = reason instanceof Error ? reason.message : '';
    if (code === 'resources.alreadyAssigned' || (reason && typeof reason === 'object' && 'code' in reason && reason.code === '23505')) return t('resources.alreadyAssigned');
    if (code === 'resources.assignmentContentUnavailable') return t('resources.assignmentContentUnavailable');
    if (code === 'oral.pictureRequired') return t('oral.pictureRequired');
    if (code === 'oral.teacherAuthorizationRequired') return t('oral.teacherAuthorizationRequired');
    return code || t('resources.assignmentFailed');
  };
  const reportAssignments = ({ resourceCount, studentCount, failures }: Awaited<ReturnType<typeof runResourceAssignments>>) => {
    setAssignmentFailures(failures.map(({ resource, connection, reason, stage }) =>
      t('resources.assignmentFailureDetail', {
        resource: resource.title,
        student: connection.student_name,
        reason: stage === 'load' ? t('resources.resourceOpenFailed') : assignmentError(reason),
      }),
    ));
    setMessageTone(failures.length ? 'error' : 'success');
    const summary = t(resourceCount === 1 ? 'resources.assignmentSummaryOne' : 'resources.assignmentSummary', {
      resources: t(resourceCount === 1 ? 'resources.assignmentOneResource' : 'resources.assignmentResources', { count: resourceCount }),
      students: t(studentCount === 1 ? 'resources.assignmentOneStudent' : 'resources.assignmentStudents', { count: studentCount }),
    });
    setMessage(failures.length ? `${summary} · ${t('resources.assignmentFailures', { count: failures.length })}` : summary);
  };
  const assign = async () => {
    if (!selected || !detail || assigning) return;
    const targets = (selected.kind === 'program' ? programTargets : connections).filter((row) => connectionIds.includes(String(row.id)));
    if (selected.kind === 'oral_presentation' && !oralAuthorizationAcknowledged) return setMessage(t('oral.teacherAuthorizationRequired'));
    if (!targets.length) return setMessage(t('resources.chooseStudents'));
    if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return setMessage('Use a valid due date in YYYY-MM-DD format.');
    setAssigning(true);
    setAssignmentFailures([]);
    setMessage('');
    try {
      const result = await runResourceAssignments({
        resources: [selected],
        targets,
        loadDetail: async () => detail,
        sendAssignment: (input) => assignResource({ ...input, dueDate, teacherNote, oralAuthorizationAcknowledged }),
      });
      reportAssignments(result);
      if (!result.failures.length) { setShowAssign(false); setConnectionIds([]); setDueDate(''); setTeacherNote(''); }
    } finally { setAssigning(false); }
  };
  const requestBulkAssignment = () => {
    if (bulkBusy || bulkAssignmentInFlight.current || pendingOralBatch) return;
    const targets = bulkTargets.filter((row) => connectionIds.includes(String(row.id)));
    if (!chosenResources.length || !targets.length) {
      setMessageTone('error');
      setMessage(t('resources.chooseStudents'));
      return;
    }
    if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      setMessageTone('error');
      setMessage('Use a valid due date in YYYY-MM-DD format.');
      return;
    }
    const batch = { resources: chosenResources, targets, dueDate, teacherNote };
    if (batch.resources.some((row) => row.kind === 'oral_presentation')) setPendingOralBatch(batch);
    else void assignChosen(batch);
  };
  const assignChosen = async (batch: BulkAssignment, oralAuthorizationAcknowledged = false) => {
    if (bulkAssignmentInFlight.current) return;
    if (!oralAuthorizationAcknowledged && batch.resources.some((row) => row.kind === 'oral_presentation')) return;
    bulkAssignmentInFlight.current = true;
    setPendingOralBatch(null);
    setBulkBusy(true);
    setAssignmentFailures([]);
    setMessage('');
    try {
      const result = await runResourceAssignments({
        resources: batch.resources,
        targets: batch.targets,
        loadDetail: (resource) => getResourceDetail(resource.kind, resource.id),
        sendAssignment: (input) => assignResource({ ...input, dueDate: batch.dueDate, teacherNote: batch.teacherNote, oralAuthorizationAcknowledged }),
      });
      reportAssignments(result);
      if (!result.failures.length) { setChosenIds([]); setBulkAssignOpen(false); setConnectionIds([]); setTeacherNote(''); setDueDate(''); }
    } finally {
      bulkAssignmentInFlight.current = false;
      setBulkBusy(false);
    }
  };
  const updateChosen = async (updates: { is_public?: boolean; status?: string }) => {
    if (scope === 'community' || !chosenResources.length || bulkBusy) return;
    setBulkBusy(true); const failedIds: string[] = []; const failures: string[] = []; let succeeded = 0;
    try {
      for (const resource of chosenResources) {
        try { await updateResourceState(resource.kind, resource.id, updates); succeeded += 1; }
        catch (reason) { failedIds.push(resource.id); failures.push(`${resource.title}: ${reason instanceof Error ? reason.message : 'Update failed'}`); }
      }
      setMessageTone(failures.length ? 'error' : 'success'); setMessage(`${succeeded} resource${succeeded === 1 ? '' : 's'} updated.${failures.length ? ` ${failures.length} failed: ${failures.slice(0, 2).join('; ')}` : ''}`);
      setChosenIds(updates.status ? failedIds : chosenResources.map((item) => item.id));
      if (updates.status) { setBulkAssignOpen(false); setShareOpen(false); }
      await load();
    } finally { setBulkBusy(false); }
  };
  const permanentlyDeleteChosen = async () => {
    if (scope !== 'archive' || !confirmBulkDelete || bulkBusy || bulkDeleteInFlight.current || !chosenResources.length) return;
    bulkDeleteInFlight.current = true;
    setBulkBusy(true);
    setConfirmBulkDelete(false);
    setMessage('');
    const failed: PublicResource[] = [];
    try {
      for (const resource of chosenResources) {
        try { await deleteResourcePermanently(resource.kind, resource.id, { archivedOnly: true }); }
        catch { failed.push(resource); }
      }
      const count = chosenResources.length - failed.length;
      setMessageTone(failed.length ? 'error' : 'success');
      setMessage(failed.length
        ? t('resources.bulkDeletePartial', { count, failed: failed.length, names: failed.slice(0, 3).map((resource) => resource.title).join(', ') })
        : t('resources.bulkDeleteSuccess', { count }));
      setChosenIds(failed.map((resource) => resource.id));
      await load();
    } finally {
      bulkDeleteInFlight.current = false;
      setBulkBusy(false);
    }
  };
  const copyShareLinks = async () => {
    const value = shareLinks.map((item) => `${item.title}: ${item.url}`).join('\n');
    if (!value) return;
    try { if (!globalThis.navigator?.clipboard?.writeText) throw new Error('Copy is unavailable here.'); await globalThis.navigator.clipboard.writeText(value); setMessageTone('success'); setMessage(`${shareLinks.length} link${shareLinks.length === 1 ? '' : 's'} copied.`); }
    catch { setMessage('Copy is unavailable here. Select a link below to copy it manually.'); }
  };
  const copyOneLink = async (url: string) => {
    try { if (!globalThis.navigator?.clipboard?.writeText) throw new Error('Clipboard unavailable'); await globalThis.navigator.clipboard.writeText(url); setMessageTone('success'); setMessage('Resource link copied.'); }
    catch { setMessage('Copy is unavailable here. Select the link below to copy it manually.'); }
  };
  const shareTo = async (destination: 'facebook' | 'linkedin' | 'whatsapp' | 'gmail', item: { title: string; url: string }) => {
    const encodedUrl = encodeURIComponent(item.url); const encodedText = encodeURIComponent(`${item.title} ${item.url}`);
    const destinations = {
      facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
      linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
      whatsapp: `https://wa.me/?text=${encodedText}`,
      gmail: `https://mail.google.com/mail/?view=cm&fs=1&su=${encodeURIComponent(item.title)}&body=${encodedUrl}`,
    };
    try { await Linking.openURL(destinations[destination]); }
    catch { setMessage(`Could not open ${destination}. Copy the link instead.`); }
  };
  const shareSelectedLinks = async () => {
    const value = shareLinks.map((item) => `${item.title}: ${item.url}`).join('\n');
    if (!value) return;
    try { await Share.share({ message: value }); }
    catch { setMessage('Sharing is unavailable here. Copy the links instead.'); }
  };
  const downloadDocument = async (format: 'pdf' | 'docx', variant: 'full' | 'student' | 'teacher' | 'answers' = 'full') => { if (!selected || !detail) return; setMessageTone('success'); setMessage(t('common.preparing')); try { if (format === 'pdf') await downloadResourcePdf(selected.title, detail, language, variant); else await downloadResourceDocx(selected.title, detail, language, variant); setMessageTone('success'); setMessage(t('resources.downloaded')); } catch (reason) { setMessageTone('error'); setMessage(reason instanceof Error ? reason.message : t('resources.downloadFailed')); } };

  const createFromSearch = kind !== 'video' && kind !== 'professional' && scope !== 'archive' ? () => {
    router.push(resourceCreationHref(kind, {
      subject: subject === 'All subjects' ? undefined : subject,
      stage,
      level,
      topic: query,
      subtype: resourceSubtype === 'All types' ? undefined : resourceSubtype,
    }));
  } : undefined;

  if (selected) {
    const meta = KINDS[selected.kind]; const videoUrl = String(detail?.youtube_url || (detail?.video_id ? `https://www.youtube.com/watch?v=${detail.video_id}` : '') || selected.raw.youtube_url || '');
    const videoId = youtubeId(videoUrl) || String(detail?.video_id || selected.raw.video_id || '').match(/^[A-Za-z0-9_-]{6,}$/)?.[0] || '';
    const createFromPlan = (tool: 'oral_presentation' | 'worksheet' | 'exam') => {
      const plan = detail?.plan_json && typeof detail.plan_json === 'object' ? detail.plan_json as Record<string, unknown> : {};
      const oral = plan.oral_practice && typeof plan.oral_practice === 'object' ? plan.oral_practice as Record<string, unknown> : {};
      router.push(resourceCreationHref(tool, {
        subject: String(detail?.subject || selected.subject),
        customSubject: String(detail?.custom_subject_name || ''),
        topic: selected.topic || selected.title,
        stage: selected.stage,
        level: selected.level,
        objective: String((tool === 'oral_presentation' ? oral.objective : '') || plan.objective || selected.topic || selected.title),
        subtype: tool === 'oral_presentation' ? String(oral.exercise_type || '') : undefined,
      }));
    };
    const assignPanel = <>{showAssign ? <View ref={['plan', 'worksheet', 'exam', 'oral_presentation'].includes(selected.kind) ? assignPanelRef : undefined}><Panel style={styles.actionPanel}><View style={styles.inlineEditorHeader}><Text style={styles.actionTitle}>{t(selected.kind === 'program' ? 'resources.assignThisProgram' : 'resources.createAssignment')}</Text>{['plan', 'worksheet', 'exam', 'oral_presentation'].includes(selected.kind) ? <Pressable accessibilityRole="button" accessibilityLabel={t('resources.closeAssignment')} onPress={closePlanAssignment} style={styles.inlineClose}><Text style={styles.inlineCloseText}>×</Text></Pressable> : null}</View><Text style={styles.actionBody}>{t(selected.kind === 'program' ? 'resources.programAssignmentHint' : 'resources.assignmentScopeHint')}</Text><ConnectionMultiSelect connections={selected.kind === 'program' ? programTargets : connections} selectedIds={connectionIds} onChange={setConnectionIds} includeRoster={selected.kind === 'program'} />{selected.kind === 'oral_presentation' ? <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: oralAuthorizationAcknowledged }} onPress={() => setOralAuthorizationAcknowledged((value) => !value)} style={styles.authorizationRow}><Text style={styles.actionBody}>{oralAuthorizationAcknowledged ? '☑' : '☐'} {t('oral.teacherAuthorization')}</Text></Pressable> : null}<View style={styles.actionFields}><View style={styles.actionField}><Text style={styles.actionLabel}>{t(selected.kind === 'program' ? 'resources.targetCompletion' : 'resources.optionalDueDate')}</Text><Field value={dueDate} onChangeText={setDueDate} placeholder={today()} /></View><View style={styles.actionField}><Text style={styles.actionLabel}>{t('resources.teacherNote')}</Text><Field value={teacherNote} onChangeText={setTeacherNote} placeholder={t('resources.teacherNotePlaceholder')} /></View></View><View style={styles.actionButton}><Button disabled={assigning || connectionIds.length === 0} onPress={() => void assign()}>{assigning ? t('resources.assigning') : t('resources.assignCount', { count: connectionIds.length })}</Button></View>{assignmentFailures.length ? <View accessibilityRole="alert"><Text style={styles.actionTitle}>{t('resources.assignmentFailures', { count: assignmentFailures.length })}</Text>{assignmentFailures.map((failure, index) => <Text key={index} style={styles.actionBody}>• {failure}</Text>)}</View> : null}</Panel></View> : null}</>;
    const seasonEditor = detail && Object.hasOwn(detail,'season_override') ? (
      <SeasonEditor key={selected.kind+selected.id} kind={selected.kind} id={selected.id}
        initial={String(detail.season_override ?? 'auto')}
        onSaved={value=>setDetail(current=>current && String(current.id)===selected.id
          ? {...current,season_override:value} : current)} />
    ) : null;
    const metadataPanel = <>{showEdit && scope === 'mine' && selected.kind === 'video' && detail ? <Panel style={styles.actionPanel}><Text style={styles.actionTitle}>{t('resources.editResourceMetadata')}</Text>{seasonEditor}<EditVideoResource id={selected.id} detail={detail} onSaved={async () => { const updated = await getResourceDetail('video', selected.id); setDetail(updated); setSelected((current) => current?.id === selected.id ? { ...current, title: String(updated.title || current.title), topic: String(updated.topic || ''), subject: canonicalSubjectLabel(String(updated.custom_subject_name || updated.subject || '')), stage: String(updated.learner_stage || ''), level: String(updated.level_or_band || ''), raw: updated } : current); setShowEdit(false); setMessageTone('success'); setMessage(t('resources.metadataSaved')); await load(); }} /></Panel> : showEdit && scope === 'mine' ? <View ref={['plan', 'worksheet', 'exam', 'oral_presentation'].includes(selected.kind) ? metadataPanelRef : undefined}><Panel style={styles.actionPanel}><View style={styles.inlineEditorHeader}><Text style={styles.actionTitle}>{t('resources.editResourceMetadata')}</Text>{['plan', 'worksheet', 'exam', 'oral_presentation'].includes(selected.kind) ? <Pressable accessibilityRole="button" accessibilityLabel={t('resources.closeEditor')} onPress={closePlanEditor} style={styles.inlineClose}><Text style={styles.inlineCloseText}>×</Text></Pressable> : null}</View><View style={styles.actionFields}><View style={styles.actionField}><Text style={styles.actionLabel}>{t('resources.title')}</Text><Field value={editTitle} onChangeText={setEditTitle} /></View>{selected.kind === 'program' ? null : <View style={styles.actionField}><Text style={styles.actionLabel}>{t('resources.topic')}</Text><Field value={editTopic} onChangeText={setEditTopic} /></View>}<View style={styles.actionField}><Text style={styles.actionLabel}>{t('resources.subject')}</Text>{selected.kind === 'program' || selected.kind === 'plan' || selected.kind === 'worksheet' || selected.kind === 'exam' || selected.kind === 'oral_presentation' ? <Text style={styles.lockedValue}>{canonicalSubjectLabel(selected.subject, t)}</Text> : <Field value={editSubject} onChangeText={setEditSubject} />}</View><View style={styles.actionField}><Text style={styles.actionLabel}>{t('resources.learnerStage')}</Text>{selected.kind === 'program' || selected.kind === 'plan' || selected.kind === 'worksheet' || selected.kind === 'exam' || selected.kind === 'oral_presentation' ? <SelectField label={t('resources.learnerStage')} value={editStage} options={PROGRAM_STAGES.map((value) => ({ value, label: learnerStageLabel(value, t) }))} onChange={setEditStage} /> : <Field value={editStage} onChangeText={setEditStage} />}</View><View style={styles.actionField}><Text style={styles.actionLabel}>{t('resources.level')}</Text>{selected.kind === 'program' || selected.kind === 'plan' || selected.kind === 'worksheet' || selected.kind === 'exam' || selected.kind === 'oral_presentation' ? <SelectField label={t('resources.level')} value={editLevel} options={(isLanguageProgram ? LANGUAGE_LEVELS : ACADEMIC_LEVELS).map((value) => ({ value, label: t(`smart.option.${value.replace('_band', '').toLowerCase()}`) }))} onChange={setEditLevel} /> : <Field value={editLevel} onChangeText={setEditLevel} />}</View></View>{seasonEditor}<View style={styles.actionButton}><Button onPress={() => void saveMetadata()}>{t('resources.saveMetadata')}</Button></View></Panel></View> : null}</>;
    const oralContentPanel = selected.kind === 'oral_presentation' && scope === 'mine' && detail && showContentEdit ? <View ref={contentPanelRef}><Panel style={styles.actionPanel}>
      {(detail.oral_data as Record<string, unknown> | undefined)?.exercise_type === 'picture_description' && !String(((detail.oral_data as Record<string, unknown>)?.picture as Record<string, unknown> | undefined)?.image_data_url || '').startsWith('data:image/') ? <Button secondary disabled={generatingPicture} onPress={() => void generateOralPicture()}>{generatingPicture ? t('planView.generatingImage') : t('oral.retryPicture')}</Button> : null}
      <View style={styles.inlineEditorHeader}><Text style={styles.actionTitle}>{t('resources.editContentTitle')}</Text><Pressable accessibilityRole="button" accessibilityLabel={t('resources.closeEditor')} onPress={closePlanEditor} style={styles.inlineClose}><Text style={styles.inlineCloseText}>×</Text></Pressable></View>
      <ResourceEditor key={`oral-${selected.id}-${String(detail.updated_at || '')}`} onDirtyChange={setContentDraftDirty} document={(detail.oral_data as Record<string, unknown>) || {}} onApply={(next) => { void (async () => { try { await updateGeneratedMaterial('oral_presentation', selected.id, next); const updated = await getResourceDetail('oral_presentation', selected.id); setDetail(updated); setSelected((current) => current?.id === selected.id ? { ...current, title: String(updated.title || current.title) } : current); setContentDraftDirty(false); setShowContentEdit(false); setMessageTone('success'); setMessage(t('resources.contentSaved')); } catch (reason) { setMessageTone('error'); setMessage(reason instanceof Error ? reason.message : t('resources.contentSaveFailed')); } })(); }} />
    </Panel></View> : null;
    const contentPanel = <>{showContentEdit && scope === 'mine' && ['plan', 'worksheet', 'exam'].includes(selected.kind) ? <View ref={['plan', 'worksheet', 'exam'].includes(selected.kind) ? contentPanelRef : undefined}><Panel style={styles.actionPanel}><View style={styles.inlineEditorHeader}><Text style={styles.actionTitle}>{t('resources.editContentTitle')}</Text>{['plan', 'worksheet', 'exam', 'oral_presentation'].includes(selected.kind) ? <Pressable accessibilityRole="button" accessibilityLabel={t('resources.closeEditor')} onPress={closePlanEditor} style={styles.inlineClose}><Text style={styles.inlineCloseText}>×</Text></Pressable> : null}</View><Text style={styles.actionBody}>{t('resources.editContentHelp')}</Text>{savingContent ? <Text style={styles.actionBody}>{t('resources.savingContent')}</Text> : null}<Text style={styles.actionLabel}>{t('resources.refineWithAi')}</Text><Field value={refinePrompt} onChangeText={setRefinePrompt} multiline numberOfLines={3} placeholder={t('resources.refinePlaceholder')} /><View style={styles.actionButton}><Button secondary disabled={refining || !refinePrompt.trim()} onPress={() => void refineContent()}>{t(refining ? 'resources.refining' : 'resources.proposeChanges')}</Button></View>{refinedContent ? <View style={styles.refineProposal}><Text style={styles.actionTitle}>{t('resources.proposedRevision')}</Text><Text style={styles.actionBody}>{t('resources.proposalHelp')}</Text>{selected.kind === 'worksheet' && String(refinedContent.source_text || refinedContent.reading_passage || '').trim() ? <View style={{ backgroundColor: colors.violetSoft, borderRadius: 12, padding: 14, gap: 8 }}><Text style={{ color: colors.violet, fontWeight: '800' }}>{t('resources.proposedSourceText')}</Text><Text style={{ color: colors.violet, lineHeight: 21 }}>{String(refinedContent.source_text || refinedContent.reading_passage)}</Text></View> : null}<ResourceEditor examMode={selected.kind === 'exam'} worksheetType={selected.kind === 'worksheet' ? String(refinedContent.worksheet_type || detail?.worksheet_type || selected.raw.worksheet_type || '') : undefined} defaultOpen key={`refined-${selected.id}-${refinedRevision}`} recommendedLevels={selected.kind === 'plan' || selected.kind === 'worksheet' || selected.kind === 'exam' ? (isLanguageProgram ? LANGUAGE_LEVELS : ACADEMIC_LEVELS).map((value) => ({ value, label: resourceLabel(value, t) })) : undefined} document={refinedContent} onApply={(content) => { void saveContent(content); }} /><Button secondary onPress={() => setRefinedContent(null)}>{t('resources.discardProposal')}</Button></View> : null}<Text style={styles.actionLabel}>{t('resources.manualEdit')}</Text><ResourceEditor examMode={selected.kind === 'exam'} worksheetType={selected.kind === 'worksheet' ? String(detail?.worksheet_type || selected.raw.worksheet_type || '') : undefined} defaultOpen key={String(detail?.updated_at || selected.id)} recommendedLevels={selected.kind === 'plan' || selected.kind === 'worksheet' || selected.kind === 'exam' ? (isLanguageProgram ? LANGUAGE_LEVELS : ACADEMIC_LEVELS).map((value) => ({ value, label: resourceLabel(value, t) })) : undefined} onDirtyChange={setContentDraftDirty} document={selected.kind === 'exam' ? { exam_data: (detail?.exam_data as Record<string, unknown>) || {}, answer_key: (detail?.answer_key as Record<string, unknown>) || {} } : selected.kind === 'plan' ? (detail?.plan_json as Record<string, unknown>) || {} : (detail?.worksheet_json as Record<string, unknown>) || {}} onApply={(content) => { void saveContent(content); }} /></Panel></View> : null}</>;
    return <AppShell title={selected.title} eyebrow={`${t(scope === 'community' ? 'resources.community' : 'resources.myLibrary').toUpperCase()} ${t(meta.label).toUpperCase()}`}><BackLink label={t(fromStudentRecommendations ? 'resources.backToStudentRecommendations' : fromGeneration ? 'resources.backToGeneration' : fromExplorer ? 'resources.backToExplorer' : 'resources.backToResources')} onPress={() => { if (fromStudentRecommendations) backToStudentRecommendations(); else if (fromGeneration) backToGeneration(); else if (fromExplorer) backToExplorer(); else { setSelected(null); setDetail(null); router.replace({ pathname: '/resources', params: { scope, kind } }); } }} />{scope === 'community' ? <View style={styles.detailActions}><Button disabled={savingPublic} onPress={() => void toggleSavedPublic(selected)}>{savedKeys.includes(selected.kind + ':' + selected.id) ? exploreCopy.publicResourceUnsave : exploreCopy.publicResourceContinue}</Button></View> : null}<View style={styles.detailHero}>{(selected.kind === 'plan' || selected.kind === 'worksheet' || selected.kind === 'exam' || selected.kind === 'oral_presentation') ? <View style={styles.planImageWrap}>{selected.imageUrl && !coverImageError ? <><Image source={selected.imageUrl} style={styles.detailImage} contentFit="cover" onLoadStart={() => setCoverImageLoading(true)} onLoadEnd={() => setCoverImageLoading(false)} onError={() => { setCoverImageError(true); setCoverImageLoading(false); }} />{coverImageLoading || generatingCover ? <View style={styles.coverLoading}><ActivityIndicator color={colors.primary} /><Text style={styles.coverLoadingText}>{t(generatingCover ? 'planView.generatingImage' : 'planView.imageLoading')}</Text></View> : null}{scope === 'mine' && !coverImageLoading && !generatingCover ? <Pressable accessibilityRole="button" accessibilityLabel={t('planView.regenerateImage')} disabled={generatingCover || detailLoading} onPress={() => void generateCover()} style={styles.coverAction}><Text style={styles.coverActionIcon}>↻</Text></Pressable> : null}</> : <View style={[styles.detailImage, styles.coverPlaceholder]}>{detailLoading || generatingCover ? <><ActivityIndicator color={colors.primary} /><Text style={styles.coverLoadingText}>{t(detailLoading ? 'planView.imageLoading' : 'planView.generatingImage')}</Text></> : scope === 'mine' ? <Pressable accessibilityRole="button" accessibilityLabel={t('planView.generateImage')} onPress={() => void generateCover()} style={styles.coverGenerate}><Text style={styles.coverGenerateIcon}>＋</Text><Text style={styles.coverLoadingText}>{t('planView.generateImage')}</Text></Pressable> : <Text style={styles.detailIconText}>{meta.icon}</Text>}</View>}</View> : selected.imageUrl ? <Image source={selected.imageUrl} style={styles.detailImage} contentFit="cover" /> : <View style={[styles.detailIcon, { backgroundColor: meta.tint }]}><Text style={styles.detailIconText}>{meta.icon}</Text></View>}<View style={styles.detailCopy}><View style={styles.detailTitleRow}><Text style={styles.detailTitle}>{selected.title}</Text>{scope === 'mine' && (selected.kind === 'program' || selected.kind === 'plan' || selected.kind === 'worksheet' || selected.kind === 'exam' || selected.kind === 'oral_presentation') ? <View ref={['plan', 'worksheet', 'exam', 'oral_presentation'].includes(selected.kind) ? metadataTriggerRef : undefined}><EditIconButton accessibilityLabel={t('resources.editMetadata')} onPress={() => selected.kind === 'plan' || selected.kind === 'worksheet' || selected.kind === 'exam' || selected.kind === 'oral_presentation' ? (showContentEdit || showEdit ? closePlanEditor() : setShowEdit(true)) : setShowEdit((value) => !value)} /></View> : null}</View><Text style={styles.detailMeta}>{[canonicalSubjectLabel(selected.subject, t), learnerStageLabel(selected.stage, t), selected.level].filter(Boolean).join(' · ')}</Text></View></View>{selected.kind === 'plan' || selected.kind === 'worksheet' || selected.kind === 'exam' || selected.kind === 'oral_presentation' ? metadataPanel : null}{detailLoading ? <LoadingState /> : detail ? <><View style={styles.detailActions}>{selected.kind === 'video' && videoUrl ? <Button onPress={() => void Linking.openURL(videoUrl)}>{t('resources.playVideo')}</Button> : null}{selected.kind === 'program' && scope === 'mine' && !programReady(detail.program_data as Record<string, unknown>) ? <Button onPress={() => router.push({ pathname: '/smart-tools', params: { tool: 'program', resumeProgramId: selected.id } })}>{t('smart.continueProgramGeneration')}</Button> : null}{(selected.kind === 'program' ? scope === 'mine' : connections.length > 0) && (selected.kind !== 'program' || programReady(detail.program_data as Record<string, unknown>)) && selected.kind !== 'plan' && selected.kind !== 'worksheet' && selected.kind !== 'exam' && selected.kind !== 'oral_presentation' ? <Button onPress={() => setShowAssign((value) => !value)}>{t(showAssign ? 'resources.closeAssignment' : selected.kind === 'program' ? 'resources.assignProgram' : 'resources.assignToStudent')}</Button> : null}{scope === 'mine' ? <>{selected.kind === 'program' || selected.kind === 'plan' || selected.kind === 'worksheet' || selected.kind === 'exam' ? null : selected.kind === 'oral_presentation' ? null : <Button secondary onPress={() => setShowEdit((value) => !value)}>{t(showEdit ? 'resources.closeEditor' : 'resources.editMetadata')}</Button>}{selected.kind !== 'program' || programReady(detail.program_data as Record<string, unknown>) ? <Button secondary onPress={() => void changeState({ is_public: !Boolean(selected.raw.is_public) })}>{t(selected.raw.is_public ? 'resources.makePrivate' : 'resources.makePublic')}</Button> : null}<Button secondary onPress={() => void changeState({ status: 'archived' })}>{t('resources.archive')}</Button></> : null}{scope === 'archive' ? <><Button onPress={() => void changeState({ status: 'active' })}>{t('resources.restoreResource')}</Button><Button secondary onPress={() => void permanentlyDelete()}>{t(confirmDelete ? 'resources.confirmDelete' : 'resources.deletePermanently')}</Button></> : null}</View><ActionFeedback message={message} onDismiss={(shown) => setMessage((current) => current === shown ? '' : current)} tone={messageTone} />{scoreRefreshPending ? <Button secondary onPress={() => void retryScoreRefresh()}>{t('resources.retryScoreRefresh')}</Button> : null}{selected.kind !== 'plan' && selected.kind !== 'worksheet' && selected.kind !== 'exam' ? <>{selected.kind === 'oral_presentation' ? null : assignPanel}{selected.kind === 'oral_presentation' ? null : metadataPanel}{contentPanel}</> : null}{selected.kind === 'worksheet' ? <View style={styles.planContent}>{contentPanel}{scope === 'mine' ? <View ref={contentTriggerRef} style={styles.planContentTools}><EditIconButton accessibilityLabel={t('resources.editContent')} onPress={() => showEdit || showContentEdit ? closePlanEditor() : setShowContentEdit(true)} /></View> : null}<WorksheetView detail={detail} locale={language} /></View> : selected.kind === 'program' ? <LearningProgramView programId={selected.id} detail={detail} owner={scope === 'mine'} onSaved={(updated) => { setDetail(updated); setGenerationFeedbackRevision((value) => value + 1); }} /> : selected.kind === 'exam' ? <View style={styles.planContent}>{contentPanel}{scope === 'mine' ? <View ref={contentTriggerRef} style={styles.planContentTools}><EditIconButton accessibilityLabel={t('resources.editContent')} onPress={() => showEdit || showContentEdit ? closePlanEditor() : setShowContentEdit(true)} /></View> : null}<ExamView detail={detail} locale={language} /></View> : selected.kind === 'plan' ? <View style={styles.planContent}>{contentPanel}{scope === 'mine' ? <View ref={contentTriggerRef} style={styles.planContentTools}><EditIconButton accessibilityLabel={t('resources.editContent')} onPress={() => showEdit || showContentEdit ? closePlanEditor() : setShowContentEdit(true)} /></View> : null}<LessonPlanView detail={detail} locale={language} /></View> : selected.kind === 'oral_presentation' ? <View style={styles.planContent}>{oralContentPanel}{scope === 'mine' ? <View ref={contentTriggerRef} style={styles.planContentTools}><EditIconButton accessibilityLabel={t('resources.editContent')} onPress={() => showEdit || showContentEdit ? closePlanEditor() : setShowContentEdit(true)} /></View> : null}<Panel style={styles.contentPanel}><ResourceDetailContent kind={selected.kind} detail={detail} locale={language} variant={previewVariant} /></Panel></View> : selected.kind === 'video' ? <Panel style={styles.contentPanel}><View style={{ gap: 16 }}>{videoId ? <YoutubeVideo videoId={videoId} title={selected.title} /> : selected.imageUrl ? <Image source={selected.imageUrl} style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 16 }} contentFit="cover" /> : null}{detail.description ? <Text style={styles.contentText}>{String(detail.description)}</Text> : null}{videoUrl ? <Button onPress={() => void Linking.openURL(videoUrl)}>{t('resources.playVideo')}</Button> : <Text style={styles.contentText}>{t('resources.resourceUnavailable')}</Text>}</View></Panel> : <Panel style={styles.contentPanel}><ResourceDetailContent kind={selected.kind} detail={detail} locale={language} variant={previewVariant} /></Panel>}{selected.kind === 'worksheet' ? <View style={[styles.detailActions, styles.planFooter]}><Button secondary onPress={() => void downloadDocument('pdf', 'student')}>↓ {t('common.downloadStudentPdf')}</Button><Button secondary onPress={() => void downloadDocument('pdf', 'teacher')}>↓ {t('common.downloadTeacherPdf')}</Button><Button secondary onPress={() => void downloadDocument('docx', 'student')}>↓ {t('common.downloadStudentWord')}</Button><Button secondary onPress={() => void downloadDocument('docx', 'teacher')}>↓ {t('common.downloadTeacherWord')}</Button>{connections.length && scope === 'mine' ? <View ref={assignTriggerRef}><Button onPress={() => showEdit || showContentEdit ? closePlanEditor() : showAssign ? closePlanAssignment() : setShowAssign(true)}>{t('resources.assignToStudent')}</Button></View> : null}</View> : null}{selected.kind === 'exam' ? <View style={[styles.detailActions, styles.planFooter]}><Button secondary onPress={() => void downloadDocument('pdf', 'student')}>↓ {t('common.downloadStudentExam')}</Button><Button secondary onPress={() => void downloadDocument('pdf', 'answers')}>↓ {t('common.downloadAnswerKey')}</Button><Button secondary onPress={() => void downloadDocument('docx', 'student')}>↓ {t('common.downloadStudentWord')}</Button><Button secondary onPress={() => void downloadDocument('docx', 'teacher')}>↓ {t('common.downloadTeacherWord')}</Button>{connections.length && scope === 'mine' ? <View ref={assignTriggerRef}><Button onPress={() => showEdit || showContentEdit ? closePlanEditor() : showAssign ? closePlanAssignment() : setShowAssign(true)}>{t('resources.assignToStudent')}</Button></View> : null}</View> : null}{selected.kind === 'plan' ? <View style={[styles.detailActions, styles.planFooter]}><Button secondary onPress={() => void downloadDocument('pdf')}>↓ {t('common.downloadPdf')}</Button><Button secondary onPress={() => void downloadDocument('docx')}>↓ {t('common.downloadWord')}</Button>{scope === 'mine' ? <>
      <Button secondary onPress={() => createFromPlan('oral_presentation')}>+ {t('resources.createOralShort')}</Button>
      <Button secondary onPress={() => createFromPlan('worksheet')}>+ {t('smart.worksheet')}</Button>
      <Button secondary onPress={() => createFromPlan('exam')}>+ {t('smart.exam')}</Button>
    </> : null}{connections.length ? <View ref={assignTriggerRef}><Button onPress={() => showEdit || showContentEdit ? closePlanEditor() : showAssign ? closePlanAssignment() : setShowAssign(true)}>{t('resources.assignToStudent')}</Button></View> : null}</View> : null}{selected.kind === 'oral_presentation' ? <View style={[styles.detailActions, styles.planFooter]}><Button secondary onPress={() => void downloadDocument('pdf', 'student')}>↓ {t('common.downloadStudentPdf')}</Button><Button secondary onPress={() => void downloadDocument('docx', 'teacher')}>↓ {t('common.downloadTeacherWord')}</Button>{connections.length && scope === 'mine' ? <View ref={assignTriggerRef}><Button onPress={() => showEdit || showContentEdit ? closePlanEditor() : showAssign ? closePlanAssignment() : setShowAssign(true)}>{t('resources.assignToStudent')}</Button></View> : null}</View> : null}{selected.kind === 'plan' || selected.kind === 'worksheet' || selected.kind === 'exam' || selected.kind === 'oral_presentation' ? assignPanel : null}{scope === 'mine' && (selected.kind === 'plan' || selected.kind === 'worksheet' || selected.kind === 'exam' || selected.kind === 'oral_presentation') ? <GenerationIntentQuestion key={`${selected.kind}:${selected.id}`} resourceType={selected.kind} resourceId={selected.id} surface="resource_page" revision={generationFeedbackRevision} /> : null}</> : <EmptyState title={t('resources.resourceUnavailable')} body={message || t('resources.resourceOpenFailed')} />}</AppShell>;
  }

  if (params.resourceId) return <AppShell title={t('pages.resources')} eyebrow={t('pages.resourcesEyebrow')}>{fromStudentRecommendations ? <BackLink label={t('resources.backToStudentRecommendations')} onPress={backToStudentRecommendations} /> : fromGeneration ? <BackLink label={t('resources.backToGeneration')} onPress={backToGeneration} /> : fromExplorer ? <BackLink label={t('resources.backToExplorer')} onPress={backToExplorer} /> : null}{loading || !error && resources.some((item) => item.kind === kind && String(item.id) === String(params.resourceId)) ? <LoadingState /> : <EmptyState title={t('resources.resourceUnavailable')} body={error || t('resources.resourceOpenFailed')} />}</AppShell>;

  return <AppShell title={t('pages.resources')} eyebrow={t('pages.resourcesEyebrow')}>{fromStudentRecommendations ? <BackLink label={t('resources.backToStudentRecommendations')} onPress={backToStudentRecommendations} /> : fromGeneration ? <BackLink label={t('resources.backToGeneration')} onPress={backToGeneration} /> : fromExplorer ? <BackLink label={t('resources.backToExplorer')} onPress={backToExplorer} /> : null}<View style={styles.introRow}><View style={styles.introCopy}><Text style={styles.intro}>{t('resources.intro')}</Text><Text style={styles.count}>{t('resources.resourceCount', { count: resources.length })} {t('resources.inScope')} {t(SCOPES.find((item) => item.key === scope)?.label || '')}</Text></View><Button onPress={() => router.push('/smart-tools')}>+ {t('resources.createResource')}</Button></View><ActionFeedback message={message} onDismiss={(shown) => setMessage((current) => current === shown ? '' : current)} tone={messageTone} />
    <View style={styles.scopeGrid}>{SCOPES.map((item) => <Pressable key={item.key} onPress={() => setScope(item.key)} style={[styles.scopeCard, scope === item.key && styles.scopeActive]}><Text style={[styles.scopeTitle, scope === item.key && styles.scopeTitleActive]}>{t(item.label)}</Text><Text style={[styles.scopeBody, scope === item.key && styles.scopeBodyActive]}>{t(item.description)}</Text></Pressable>)}</View>
    <TabRail<ResourceViewKind> accessibilityLabel={t('pages.resources')} items={[...(Object.keys(KINDS) as PublicResourceKind[]).map((key) => ({ value: key, label: `${KINDS[key].icon} ${t(KINDS[key].label)}` })), ...(PROFESSIONAL_EXPO_ENABLED ? [{ value: 'professional' as const, label: `💼 ${t('professional.title')}` }] : [])]} value={kind} onChange={(value) => { setKind(value); setPage(1); }} />
    {kind === 'video' && scope === 'mine' ? <AddVideoResource onSaved={load} /> : null}
    {kind === 'professional' ? (scope === 'community' ? <EmptyState title={t('professional.privateTitle')} body={t('professional.privateBody')} /> : <ProfessionalLibrary archived={scope === 'archive'} />) : <>
    <ResourceFilters query={query} onQueryChange={setQuery} count={loading ? undefined : filtered.length} facets={sharedFacets} />
    {scope === 'community' ? <View style={styles.savedFilter}>
      <Text style={styles.savedFilterLabel}>{exploreCopy.publicResourceShowSaved}</Text>
      <Switch
        accessibilityLabel={exploreCopy.publicResourceShowSaved}
        value={savedOnly}
        onValueChange={(value) => { setSavedOnly(value); setPage(1); }}
        trackColor={{ false: colors.lineStrong, true: colors.primary }}
      />
    </View> : null}
    {showCommunityFilters ? <View style={styles.specialFilters}><View style={styles.filterCell}><Text style={styles.filterLabel}>{t('resources.typeFilter')}</Text><SelectField label={t('resources.typeFilter')} value={resourceSubtype} options={subtypeOptions.map((value) => ({ value, label: value === 'All types' ? t('resources.allTypes') : resourceLabel(value, t) }))} onChange={(value) => updateCommunityFilter('subtype', value)} /></View><View style={styles.filterCell}><Text style={styles.filterLabel}>{t('resources.sourceFilter')}</Text><SelectField label={t('resources.sourceFilter')} value={resourceSource} options={sourceOptions.map((value) => ({ value, label: value === 'All sources' ? t('resources.allSources') : resourceLabel(value, t) }))} onChange={(value) => updateCommunityFilter('source', value)} /></View></View> : null}
    {!loading && visible.length ? <View style={styles.bulkBar}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: groupOpen }} onPress={() => setGroupOpen((value) => !value)} style={styles.groupHeader}><View style={styles.groupHeaderCopy}><Text style={styles.groupTitle}>{t('resources.groupActions')}</Text><Text style={styles.groupSummary}>{chosenIds.length ? t('resources.selectionSummary', { count: chosenIds.length, public: publicCount, private: privateCount }) : t('resources.groupHint')}</Text></View><Text style={styles.groupToggle}>{groupOpen ? '−' : '+'}</Text></Pressable>
      {groupOpen ? <View style={styles.groupBody}>
        <View style={styles.bulkActions}><Pressable disabled={bulkBusy} onPress={() => setChosenIds((current) => Array.from(new Set([...current, ...visible.map((item) => item.id)])))}><Text style={styles.bulkLink}>{t('resources.selectPage')}</Text></Pressable><Pressable disabled={bulkBusy || !chosenIds.length} onPress={() => { setChosenIds([]); setBulkAssignOpen(false); setShareOpen(false); setVisibilityOpen(false); }}><Text style={[styles.bulkLink, !chosenIds.length && styles.bulkLinkDisabled]}>{t('resources.clear')}</Text></Pressable></View>
        <View style={styles.bulkActions}>
          {scope !== 'archive' ? <Button disabled={bulkBusy || !chosenIds.length || !bulkTargets.length} onPress={() => { setAssignmentFailures([]); setBulkAssignOpen((value) => !value); setShareOpen(false); setVisibilityOpen(false); }}>{t('resources.assignSelected')}</Button> : null}
          {scope === 'mine' ? <Button secondary disabled={bulkBusy || !chosenIds.length} onPress={() => { if (publicCount && privateCount) setVisibilityOpen((value) => !value); else void updateChosen({ is_public: privateCount > 0 }); }}>{visibilityAction}</Button> : null}
          {scope === 'mine' ? <Button secondary disabled={bulkBusy || !chosenIds.length} onPress={() => void updateChosen({ status: 'archived' })}>{t('resources.archive')}</Button> : null}
          {scope === 'archive' ? <>
            <Button disabled={bulkBusy || confirmBulkDelete || !chosenResources.length} onPress={() => void updateChosen({ status: 'active' })}>{t('resources.restore')}</Button>
            <Button secondary disabled={bulkBusy || confirmBulkDelete || !chosenResources.length} onPress={() => setConfirmBulkDelete(true)}>{t('resources.deletePermanently')}</Button>
          </> : null}
          {scope !== 'archive' ? <Button secondary disabled={bulkBusy || !chosenIds.length} onPress={() => { setShareOpen((value) => !value); setBulkAssignOpen(false); setVisibilityOpen(false); }}>{t('resources.shareLinks')}</Button> : null}
        </View>
        {scope === 'archive' && confirmBulkDelete && chosenResources.length ? <View style={styles.visibilityOptions}>
          <Text accessibilityRole="alert" style={styles.actionBody}>{t('resources.bulkDeleteWarning', { count: chosenResources.length })}</Text>
          <View style={styles.bulkActions}>
            <Button onPress={() => void permanentlyDeleteChosen()}>{t('resources.confirmDelete')}</Button>
            <Button secondary onPress={() => setConfirmBulkDelete(false)}>{t('common.cancel')}</Button>
          </View>
        </View> : null}
        {visibilityOpen && scope === 'mine' && publicCount > 0 && privateCount > 0 ? <View style={styles.visibilityOptions}><Text style={styles.actionBody}>{t('resources.mixedVisibilityHint')}</Text><View style={styles.bulkActions}><Button secondary disabled={bulkBusy} onPress={() => { setVisibilityOpen(false); void updateChosen({ is_public: true }); }}>{t('resources.makeAllPublic')}</Button><Button secondary disabled={bulkBusy} onPress={() => { setVisibilityOpen(false); void updateChosen({ is_public: false }); }}>{t('resources.makeAllPrivate')}</Button></View></View> : null}
      </View> : null}
    </View> : null}
    {shareOpen && chosenIds.length ? <Panel style={styles.actionPanel}>
      <Text style={styles.actionTitle}>{t('resources.sharePublic')}</Text>
      <Text style={styles.actionBody}>{t('resources.shareHint')}</Text>
      {chosenResources.length > shareLinks.length ? <Text style={styles.shareWarning}>{t('resources.privateExcluded', { count: chosenResources.length - shareLinks.length })}</Text> : null}
      {shareLinks.map((item) => <View key={item.url} style={styles.shareRow}><Text style={styles.shareTitle}>{item.title}</Text><Text selectable style={styles.shareUrl}>{item.url}</Text><View style={styles.shareDestinations}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Share ${item.title} on Facebook`} onPress={() => void shareTo('facebook', item)} style={[styles.shareIcon, styles.facebookIcon]}><Text style={styles.shareIconText}>f</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Share ${item.title} on LinkedIn`} onPress={() => void shareTo('linkedin', item)} style={[styles.shareIcon, styles.linkedinIcon]}><Text style={styles.shareIconText}>in</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Share ${item.title} on WhatsApp`} onPress={() => void shareTo('whatsapp', item)} style={[styles.shareIcon, styles.whatsappIcon]}><Text style={styles.shareIconText}>☎</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Share ${item.title} with Gmail`} onPress={() => void shareTo('gmail', item)} style={[styles.shareIcon, styles.gmailIcon]}><Text style={styles.shareIconText}>✉</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Copy link to ${item.title}`} onPress={() => void copyOneLink(item.url)} style={[styles.shareIcon, styles.copyIcon]}><Text style={styles.shareIconText}>🔗</Text></Pressable>
      </View></View>)}
      {shareLinks.length > 1 ? <View style={styles.bulkActions}><Button onPress={() => void copyShareLinks()}>{t('resources.copyAllLinks')}</Button><Button secondary onPress={() => void shareSelectedLinks()}>{t('resources.moreSharing')}</Button></View> : null}
    </Panel> : null}
    {bulkAssignOpen && chosenIds.length ? <Panel style={styles.actionPanel}><Text style={styles.actionTitle}>{t('resources.assignSelectedCount', { count: chosenIds.length })}</Text><Text style={styles.actionBody}>{t('resources.assignSubjectHint')}</Text><ConnectionMultiSelect connections={bulkTargets} includeRoster={programBatch} selectedIds={connectionIds} onChange={setConnectionIds} /><View style={styles.actionFields}><View style={styles.actionField}><Text style={styles.actionLabel}>{t('resources.optionalDueDate')}</Text><Field value={dueDate} onChangeText={setDueDate} placeholder="YYYY-MM-DD" /></View><View style={styles.actionField}><Text style={styles.actionLabel}>{t('resources.teacherNote')}</Text><Field value={teacherNote} onChangeText={setTeacherNote} placeholder={t('resources.teacherNotePlaceholder')} /></View></View><View style={styles.actionButton}><Button disabled={bulkBusy || !connectionIds.length} onPress={requestBulkAssignment}>{bulkBusy ? t('resources.assigning') : t('resources.assignCount', { count: connectionIds.length })}</Button></View>{assignmentFailures.length ? <View accessibilityRole="alert"><Text style={styles.actionTitle}>{t('resources.assignmentFailures', { count: assignmentFailures.length })}</Text>{assignmentFailures.map((failure, index) => <Text key={index} style={styles.actionBody}>• {failure}</Text>)}</View> : null}</Panel> : null}
    {pendingOralBatch ? <BulkOralAuthorizationDialog batch={pendingOralBatch} onCancel={() => setPendingOralBatch(null)} onConfirm={() => void assignChosen(pendingOralBatch, true)} /> : null}
    {loading ? <LoadingState /> : error ? <EmptyState title={t('resources.loadFailed')} body={error} action={<Button onPress={() => void load()}>{t('resources.tryAgain')}</Button>} /> : unavailable.includes(kind) ? <EmptyState title={t('resources.kindUnavailable', { kind: t(KINDS[kind].label) })} body={t('resources.kindUnavailableHint')} /> : visible.length === 0 ? <EmptyState title={t('resources.noKindHere', { kind: t(KINDS[kind].label).toLowerCase() })} body={t(scope === 'mine' ? 'resources.emptyMine' : scope === 'archive' ? 'resources.emptyArchive' : 'resources.emptyCommunity')} action={createFromSearch ? <Button onPress={createFromSearch}>+ {t('resources.createResource')}</Button> : undefined} /> : <View style={styles.grid}>{visible.map((item) => <ResourceCard key={`${item.kind}-${item.id}`} item={item} onOpen={() => void openResource(item)} chosen={chosenIds.includes(item.id)} onChoose={() => { if (bulkBusy) return; setGroupOpen(true); setChosenIds((current) => current.includes(item.id) ? current.filter((id) => id !== item.id) : [...current, item.id]); }} />)}</View>}
    <Pagination page={currentPage} totalPages={pages} totalItems={filtered.length} onPageChange={setPage} />
    </>}
  </AppShell>;
}

const styles = StyleSheet.create({
  authorizationOverlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20, backgroundColor: 'rgba(0, 0, 0, 0.6)' },
  authorizationDialog: { width: '100%', maxWidth: 560, maxHeight: '90%', backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: 16, padding: 20, gap: 12 },
  authorizationStudents: { flexGrow: 0, flexShrink: 1, maxHeight: 120 },
  authorizationRow: { paddingVertical: 8 }, inlineEditorHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }, inlineClose: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }, inlineCloseText: { color: colors.primary, fontSize: 25, lineHeight: 29 }, planImageWrap: { position: 'relative' }, coverPlaceholder: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft }, coverLoading: { position: 'absolute', inset: 0, borderRadius: 17, alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.surface }, coverLoadingText: { color: colors.primary, fontSize: 11, fontWeight: '700', textAlign: 'center' }, coverGenerate: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, padding: 10 }, coverGenerateIcon: { color: colors.primary, fontSize: 24, lineHeight: 28 }, coverAction: { position: 'absolute', top: 7, right: 7, width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: colors.surface }, coverActionIcon: { color: colors.primary, fontSize: 23, fontWeight: '700' }, planContent: { gap: 7 }, planContentTools: { alignItems: 'flex-end', marginBottom: 4 }, planFooter: { marginTop: 20, paddingTop: 8 },
  savedFilter: { flexDirection: 'row', alignSelf: 'flex-end', alignItems: 'center', gap: 10, marginBottom: 12 },
  savedFilterLabel: { color: colors.inkSecondary, fontSize: 13, fontWeight: '700' },
  introRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16, marginBottom: 20 }, introCopy: { flex: 1, minWidth: 280 }, intro: { color: colors.muted, fontSize: 16, lineHeight: 24, maxWidth: 720 }, count: { color: colors.subtle, fontSize: 12, marginTop: 6 }, message: { backgroundColor: colors.primarySoft, borderRadius: 12, padding: 13, marginBottom: 15 }, messageText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  scopeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16 }, scopeCard: { flex: 1, minWidth: 190, padding: 16, borderRadius: 15, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }, scopeActive: { backgroundColor: colors.primary, borderColor: colors.primary }, scopeTitle: { color: colors.ink, fontSize: 14, fontWeight: '800' }, scopeTitleActive: { color: colors.inverse }, scopeBody: { color: colors.muted, fontSize: 11, marginTop: 3 }, scopeBodyActive: { color: colors.inverseMuted },
  kinds: { gap: 8, paddingVertical: 10 }, choice: { borderRadius: 999, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface, paddingHorizontal: 13, paddingVertical: 8 }, choiceActive: { backgroundColor: colors.primary, borderColor: colors.primary }, choiceText: { color: colors.muted, fontSize: 11, fontWeight: '700', textTransform: 'capitalize' }, choiceTextActive: { color: colors.inverse }, searchRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 }, searchField: { flex: 1, minWidth: 250 }, resultCount: { color: colors.muted, fontSize: 11, fontWeight: '800' }, filters: { marginVertical: 12 }, filterGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, specialFilters: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 12, padding: 12, borderRadius: 13, backgroundColor: colors.surfaceSoft }, filterCell: { flex: 1, minWidth: 210, gap: 5 }, filterLabel: { color: colors.ink, fontSize: 10, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 }, resourceSlot: { flexGrow: 1, flexBasis: 320, minWidth: 280, maxWidth: 530, position: 'relative' }, resourceSlotChosen: { borderRadius: 16, outlineWidth: 2, outlineColor: colors.primary }, selectMark: { position: 'absolute', bottom: 9, right: 9, width: 22, height: 22, borderRadius: 5, borderWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }, selectMarkActive: { backgroundColor: colors.primary, borderColor: colors.primary }, selectMarkText: { color: colors.inverse, fontWeight: '900', fontSize: 14 }, selectMarkTextIdle: { color: colors.primary }, bulkBar: { marginBottom: 14, borderWidth: 1, borderColor: colors.line, borderRadius: 14, backgroundColor: colors.surface, overflow: 'hidden' }, groupHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, gap: 12 }, groupHeaderCopy: { flex: 1, gap: 4 }, groupTitle: { color: colors.ink, fontSize: 14, fontWeight: '900' }, groupSummary: { color: colors.muted, fontSize: 11 }, groupToggle: { color: colors.primary, fontSize: 22, fontWeight: '700' }, groupBody: { gap: 12, padding: 14, borderTopWidth: 1, borderTopColor: colors.line }, visibilityOptions: { gap: 8, padding: 12, borderRadius: 12, backgroundColor: colors.surfaceSoft }, bulkCount: { color: colors.ink, fontSize: 12, fontWeight: '800' }, bulkActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 }, bulkLink: { color: colors.primary, fontSize: 12, fontWeight: '800' }, bulkLinkDisabled: { color: colors.subtle }, shareWarning: { color: colors.warning, fontSize: 12, fontWeight: '700' }, shareRow: { paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: colors.line, gap: 4 }, shareTitle: { color: colors.ink, fontSize: 12, fontWeight: '800' }, shareUrl: { color: colors.primary, fontSize: 11 }, shareDestinations: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, paddingTop: 6 }, shareIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' }, shareIconText: { color: '#FFFFFF', fontSize: 17, fontWeight: '900' }, facebookIcon: { backgroundColor: '#1877F2' }, linkedinIcon: { backgroundColor: '#0A66C2' }, whatsappIcon: { backgroundColor: '#25D366' }, gmailIcon: { backgroundColor: '#EA4335' }, copyIcon: { backgroundColor: colors.primary }, card: { width: '31.9%', minWidth: 280, minHeight: 390, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderTopWidth: 4, borderRadius: 17, overflow: 'hidden' }, cardVisual: { height: 138, alignItems: 'center', justifyContent: 'center', position: 'relative' }, cardImage: { width: '100%', height: '100%' }, cardPlaceholder: { width: '100%', height: '100%', padding: 18, justifyContent: 'center', backgroundColor: colors.surfaceSoft }, cardPlaceholderTitle: { color: colors.ink, fontSize: 16, lineHeight: 21, fontWeight: '900', marginTop: 8 }, cardKind: { fontSize: 9, fontWeight: '900', letterSpacing: 0.6, textTransform: 'uppercase' }, cardOverlay: { position: 'absolute', top: 9, right: 9 }, cardContent: { flex: 1, padding: 17 }, visibility: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 5 }, visibilityText: { fontSize: 8, fontWeight: '900', letterSpacing: 0.7 }, cardTitle: { color: colors.ink, fontSize: 17, lineHeight: 22, fontWeight: '800', marginTop: 5 }, cardBody: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 10 }, tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 10 }, tag: { color: colors.muted, fontSize: 9, fontWeight: '700', backgroundColor: colors.surfaceSoft, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 4, textTransform: 'capitalize' }, cardFacts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }, cardFact: { color: colors.subtle, fontSize: 9, fontWeight: '700', textTransform: 'capitalize' }, cardButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 'auto', paddingTop: 14 },
  pagination: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginTop: 18 }, pageText: { color: colors.muted, fontSize: 11 }, detailHero: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 16, marginBottom: 20 }, detailImage: { width: 180, height: 108, borderRadius: 17, backgroundColor: colors.surfaceSoft }, detailIcon: { width: 58, height: 58, borderRadius: 17, alignItems: 'center', justifyContent: 'center' }, detailIconText: { fontSize: 30 }, detailCopy: { flex: 1, minWidth: 220 }, detailTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, lockedValue: { color: colors.inkSecondary, fontSize: 13, paddingVertical: 12 }, detailTitle: { flex: 1, minWidth: 0, color: colors.ink, fontSize: 26, lineHeight: 32, fontWeight: '900' }, detailMeta: { color: colors.muted, fontSize: 12, marginTop: 5, textTransform: 'capitalize' }, detailActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginBottom: 18 }, actionPanel: { backgroundColor: colors.primarySoft, borderColor: colors.lineStrong, marginBottom: 14, gap: 7 }, actionTitle: { color: colors.ink, fontSize: 16, fontWeight: '900' }, actionBody: { color: colors.muted, fontSize: 10 }, actionLabel: { color: colors.ink, fontSize: 9, fontWeight: '900', marginTop: 5 }, actionChoices: { gap: 6, paddingVertical: 3 }, connectionPicker: { gap: 7, maxWidth: 680 }, connectionSelect: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, borderWidth: 1, borderColor: colors.lineStrong, borderRadius: 12, backgroundColor: colors.surface }, connectionSelectOpen: { borderColor: colors.primary }, connectionSelectText: { color: colors.ink, fontSize: 13, fontWeight: '800', flex: 1 }, connectionSelectArrow: { color: colors.primary, fontSize: 14, fontWeight: '900' }, connectionSelectedNames: { color: colors.muted, fontSize: 11, lineHeight: 16 }, connectionMenu: { maxHeight: 240, borderWidth: 1, borderColor: colors.lineStrong, borderRadius: 12, backgroundColor: colors.surface }, connectionMenuContent: { padding: 6 }, connectionOption: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 10, borderRadius: 9 }, connectionOptionActive: { backgroundColor: colors.primarySoft }, connectionCheck: { width: 20, height: 20, borderWidth: 1, borderColor: colors.lineStrong, borderRadius: 5, alignItems: 'center', justifyContent: 'center' }, connectionCheckActive: { backgroundColor: colors.primary, borderColor: colors.primary }, connectionCheckText: { color: colors.inverse, fontSize: 12, fontWeight: '900' }, connectionOptionCopy: { flex: 1 }, connectionOptionName: { color: colors.ink, fontSize: 12, fontWeight: '800' }, connectionOptionDetail: { color: colors.muted, fontSize: 10, marginTop: 2 }, connectionEmpty: { color: colors.muted, fontSize: 12, padding: 13 }, actionFields: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 }, actionField: { flex: 1, minWidth: 210, gap: 4 }, actionButton: { alignSelf: 'flex-start', marginTop: 7 }, refineProposal: { marginTop: 12, padding: 14, borderWidth: 1, borderColor: colors.lineStrong, borderRadius: 14, backgroundColor: colors.surface, gap: 8 }, contentPanel: { gap: 10, padding: 24 }, structuredContent: { gap: 12 }, documentSection: { gap: 7, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line }, documentVisual: { width: "100%", height: 280, borderRadius: 8, backgroundColor: colors.surfaceSoft }, documentRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' }, gridFrame: { position: 'relative', alignSelf: 'flex-start', backgroundColor: '#FFFFFF' }, gridWatermark: { position: 'absolute', width: '100%', height: '100%', opacity: 0.1 }, gridRow: { flexDirection: 'row' }, gridCell: { textAlign: 'center', textAlignVertical: 'center', borderWidth: 0.5, borderColor: '#94A3B8', color: '#0F172A', fontSize: 12, fontWeight: '700' }, overviewPanel: { gap: 6, padding: 16, borderRadius: 14, backgroundColor: colors.primarySoft }, overviewText: { color: colors.muted, fontSize: 12, lineHeight: 19 }, structuredTitle: { color: colors.ink, fontSize: 17, fontWeight: '900' }, topicDetail: { gap: 4, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line }, topicDetailTitle: { color: colors.ink, fontSize: 13, fontWeight: '800' }, contentSection: { gap: 7, marginVertical: 6 }, contentHeading: { color: colors.ink, fontSize: 16, fontWeight: '900', marginTop: 5 }, contentLine: { gap: 3, paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: colors.line }, contentLabel: { color: colors.subtle, fontSize: 9, fontWeight: '900', letterSpacing: 0.6 }, contentText: { color: colors.ink, fontSize: 13, lineHeight: 20 }, bullet: { color: colors.ink, fontSize: 13, lineHeight: 20, paddingLeft: 5 }, nestedCard: { padding: 14, gap: 5, backgroundColor: colors.canvas },
});
