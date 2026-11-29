import type { Href } from 'expo-router';

import { requireSupabase } from '@/lib/supabase';
import { ORAL_AUDIO_REVIEW_WARNING_DAYS, oralAudioExpiresSoon } from '@/lib/oral-audio-expiry';

export type AppNotification = {
  key: string;
  icon: string;
  titleKey: string;
  titleText?: string;
  titleParams?: Record<string, string | number>;
  detail?: string;
  href: Href;
};

type Row = Record<string, unknown>;
const value = (item: unknown) => String(item ?? '');
const recent = (item: unknown, days: number) => {
  const time = Date.parse(value(item));
  return Number.isFinite(time) && time >= Date.now() - days * 86400000;
};

async function helpReportUpdates(userId: string): Promise<AppNotification[]> {
  const result = await requireSupabase().from('classio_help_tickets').select('id,ticket_number,title,status,updated_at,response').eq('reporter_id', userId).not('response', 'is', null).order('updated_at', { ascending: false }).limit(20);
  if (result.error) return [];
  return ((result.data || []) as Row[]).filter((row) => recent(row.updated_at, 14)).map((row) => ({
    key: `help:reply:${value(row.id)}:${value(row.updated_at)}`, icon: '💬', titleKey: 'help.reportUpdated',
    detail: `#${value(row.ticket_number)} · ${value(row.title)}`, href: { pathname: '/help', params: { ticket: value(row.id) } },
  }));
}

async function incomingHelpReports(): Promise<AppNotification[]> {
  const table = requireSupabase().from('classio_help_tickets');
  const [result, sensitive, overdueCases] = await Promise.all([
    table.select('id,ticket_number,title,kind,status,created_at').in('status', ['open', 'triaged', 'in_progress']).order('created_at', { ascending: false }).limit(50),
    requireSupabase().from('classio_help_tickets').select('id,ticket_number,title,kind,status,created_at').in('status', ['open', 'triaged', 'in_progress']).in('kind', ['privacy_rights', 'security_incident']).order('created_at', { ascending: false }).limit(50),
    requireSupabase().from('classio_security_incident_cases').select('ticket_id,next_review_at,severity').is('resolved_at', null).lte('next_review_at', new Date().toISOString()).order('next_review_at', { ascending: true }).limit(50),
  ]);
  if (result.error || sensitive.error) return [];
  const rows = [...((sensitive.data || []) as Row[]), ...((result.data || []) as Row[])];
  const unique = [...new Map(rows.map((row) => [value(row.id), row])).values()];
  const notifications: AppNotification[] = unique.map((row) => ({
    key: `help:incoming:${value(row.id)}`, icon: '🛟', titleKey: 'help.developer.alert',
    detail: `#${value(row.ticket_number)} · ${value(row.title)}`,
    href: { pathname: '/developer-workspace', params: { tab: 'support', ticket: value(row.id) } },
  }));
  if (!overdueCases.error) notifications.unshift(...((overdueCases.data || []) as Row[]).map((row) => ({
    key: `help:incident-review:${value(row.ticket_id)}:${value(row.next_review_at)}`, icon: '⚠️', titleKey: 'help.incident.reviewDue',
    detail: value(row.severity), href: { pathname: '/developer-workspace', params: { tab: 'support', ticket: value(row.ticket_id) } } as Href,
  })));
  return notifications;
}

export async function loadAppNotifications(userId: string, role: string, canHandleHelp = false): Promise<AppNotification[]> {
  const client = requireSupabase();
  const incomingHelp = canHandleHelp ? await incomingHelpReports() : [];
  if (role === 'student') {
    const [assignmentResult, reviewResult, attemptResult] = await Promise.all([
      client.from('teacher_assignments').select('id,title,assignment_type,status,score_pct,due_at,assigned_at,created_at,graded_at,updated_at').eq('student_id', userId).neq('status', 'archived').order('created_at', { ascending: false }).limit(200),
      client.from('teacher_review_requests').select('id,assignment_id,practice_session_id,source_type,title,status,teacher_feedback,reviewed_at').eq('student_id', userId).eq('status', 'reviewed').order('reviewed_at', { ascending: false }).limit(50),
      client.from('teacher_assignment_attempts').select('assignment_id,practice_session_id,teacher_feedback,graded_at,created_at').eq('student_id', userId).in('status', ['graded', 'completed']).order('graded_at', { ascending: false, nullsFirst: false }).limit(500),
    ]);
    if (assignmentResult.error || reviewResult.error || attemptResult.error) throw assignmentResult.error ?? reviewResult.error ?? attemptResult.error;
    const assignments = (assignmentResult.data ?? []) as Row[];
    const reviews = ((reviewResult.data ?? []) as Row[]).filter((row) => recent(row.reviewed_at, 14));
    const reviewedAssignments = new Set(reviews.map((row) => value(row.assignment_id)).filter(Boolean));
    const latestAttemptByAssignment = new Map<string, Row>();
    for (const row of (attemptResult.data ?? []) as Row[]) {
      const id = value(row.assignment_id);
      if (id && !latestAttemptByAssignment.has(id)) latestAttemptByAssignment.set(id, row);
    }
    const items: AppNotification[] = [];
    for (const row of assignments) {
      const id = value(row.id);
      const status = value(row.status);
      const due = Date.parse(value(row.due_at));
      const kind = value(row.assignment_type);
      const href: Href = kind === 'oral_presentation'
        ? { pathname: '/oral-assignment', params: { assignmentId: id } }
        : kind === 'lesson_plan_topic'
        ? { pathname: '/student-lesson-topic' as never, params: { assignmentId: id } }
        : { pathname: '/student-practice', params: { assignmentId: id, kind: kind || 'worksheet', returnTo: 'student-assignments' } };
      const detail = value(row.title);
      if (['assigned', 'started', 'overdue'].includes(status) && Number.isFinite(due) && due < Date.now()) {
        items.push({ key: `student:overdue:${id}:${value(row.due_at)}`, icon: '⚠️', titleKey: 'student.notificationOverdue', titleParams: { count: 1 }, detail, href });
      } else if (['assigned', 'started'].includes(status) && Number.isFinite(due) && due <= Date.now() + 2 * 86400000) {
        items.push({ key: `student:due:${id}:${value(row.due_at)}`, icon: '⏰', titleKey: 'student.notificationDue', titleParams: { count: 1 }, detail, href });
      } else if (status === 'assigned' && recent(row.assigned_at || row.created_at, 7)) {
        items.push({ key: `student:new:${id}:${value(row.assigned_at || row.created_at)}`, icon: '🗂️', titleKey: 'student.notificationNew', titleParams: { count: 1 }, detail, href });
      }
      if (status === 'graded' && recent(row.graded_at, 14) && !reviewedAssignments.has(id)) {
        const attempt = latestAttemptByAssignment.get(id);
        const sessionId = value(attempt?.practice_session_id);
        const hasComment = Boolean(value(attempt?.teacher_feedback).trim());
        const notice = hasComment ? 'review' : 'grade';
        items.push({ key: `student:${hasComment ? 'comment' : 'graded'}:${id}:${value(row.graded_at)}`, icon: hasComment ? '💬' : '📊', titleKey: hasComment ? 'student.notificationComment' : 'student.notificationGraded', titleParams: { count: 1 }, detail, href: kind === 'oral_presentation' ? href : sessionId ? { pathname: '/student-practice', params: { reviewSessionId: sessionId, assignmentId: id, kind: kind || 'worksheet', notice, returnTo: 'student-assignments' } } : { pathname: '/student-practice', params: { assignmentId: id, kind: kind || 'worksheet', gradeScore: value(row.score_pct), notice, returnTo: 'student-assignments' } } });
      }
    }
    for (const row of reviews) {
      const assignment = assignments.find((item) => value(item.id) === value(row.assignment_id));
      const sessionId = value(row.practice_session_id);
      const assignmentId = value(row.assignment_id);
      if (!sessionId && !assignmentId) continue;
      const kind = value(assignment?.assignment_type || row.source_type) || 'worksheet';
      const reviewHref: Href = sessionId
        ? { pathname: '/student-practice', params: { reviewSessionId: sessionId, reviewId: value(row.id), ...(assignmentId ? { assignmentId } : {}), kind, notice: 'review', returnTo: assignmentId ? 'student-assignments' : 'student-home' } }
        : { pathname: '/student-practice', params: { assignmentId, kind, reviewId: value(row.id), notice: 'review', returnTo: 'student-assignments' } };
      items.push({ key: `student:review:${value(row.id)}:${value(row.reviewed_at)}`, icon: '💬', titleKey: 'student.notificationReview', titleParams: { count: 1 }, detail: value(assignment?.title || row.title), href: reviewHref });
    }
    return [...items, ...await helpReportUpdates(userId), ...incomingHelp];
  }
  if (role === 'teacher' || role === 'school_admin') {
    const now = Date.now();
    const [reviewResult, practiceResult, oralResult, expiringOralResult] = await Promise.all([
      client.from('teacher_review_requests').select('id,student_id,assignment_id,status,requested_at').eq('teacher_id', userId).eq('status', 'requested').order('requested_at', { ascending: false }).limit(100),
      client.from('learning_program_progress').select('id,assignment_id,topic_id,updated_at,program_assignment:learning_program_assignments!inner(student_user_id,teacher_id)').eq('program_assignment.teacher_id', userId).eq('teacher_done', true).eq('student_done', true).order('updated_at', { ascending: false }).limit(100),
      client.from('teacher_assignments').select('id,title,submitted_at').eq('teacher_id', userId).eq('assignment_type', 'oral_presentation').eq('status', 'submitted').order('submitted_at', { ascending: false }).limit(100),
      client.from('classio_oral_recordings')
        .select('id,assignment_id,expires_at,assignment:teacher_assignments!inner(title,status),attempt:teacher_assignment_attempts!inner(status)')
        .eq('teacher_id', userId).eq('status', 'submitted').eq('assignment.status', 'submitted').eq('attempt.status', 'submitted')
        .gt('expires_at', new Date(now).toISOString())
        .lte('expires_at', new Date(now + ORAL_AUDIO_REVIEW_WARNING_DAYS * 86400000).toISOString())
        .order('expires_at', { ascending: true }).limit(500),
    ]);
    if (reviewResult.error || practiceResult.error || oralResult.error || expiringOralResult.error) throw reviewResult.error ?? practiceResult.error ?? oralResult.error ?? expiringOralResult.error;
    const reviews = ((reviewResult.data ?? []) as Row[]).map((row): AppNotification => ({
      key: `teacher:review:${value(row.id)}:${value(row.requested_at)}`,
      icon: '📋', titleKey: 'dashboard.reviewNotification', titleParams: { count: 1 },
      href: { pathname: '/assignments', params: { ...(row.assignment_id ? { assignment: value(row.assignment_id) } : {}), review: value(row.id) } },
    }));
    const practice = ((practiceResult.data ?? []) as Row[]).map((row): AppNotification => {
      const assignment = Array.isArray(row.program_assignment) ? row.program_assignment[0] : row.program_assignment;
      const studentId = value((assignment as Row | undefined)?.student_user_id);
      return { key: `teacher:practice:${value(row.id)}:${value(row.updated_at)}`, icon: '🧩', titleKey: 'dashboard.practiceNotification', titleParams: { count: 1 }, href: { pathname: '/students', params: { section: 'progress', learningTab: 'programs', student: studentId, programAssignment: value(row.assignment_id), programTopic: value(row.topic_id) } } };
    });
    const expiringRows = ((expiringOralResult.data ?? []) as Row[]).filter((row) => oralAudioExpiresSoon(row.expires_at, now));
    const expiringAssignmentIds = new Set(expiringRows.map((row) => value(row.assignment_id)));
    const expiringOral = expiringRows.map((row): AppNotification => {
      const assignment = Array.isArray(row.assignment) ? row.assignment[0] : row.assignment;
      return { key: `teacher:oral-expiring:${value(row.id)}:${value(row.expires_at)}`, icon: '⏰', titleKey: 'oral.expiryNotification',
        detail: value((assignment as Row | undefined)?.title),
        href: { pathname: '/oral-assignment', params: { assignmentId: value(row.assignment_id) } } };
    });
    const oral = ((oralResult.data ?? []) as Row[]).filter((row) => !expiringAssignmentIds.has(value(row.id))).map((row): AppNotification => ({
      key: `teacher:oral:${value(row.id)}:${value(row.submitted_at)}`, icon: '🎙️', titleKey: 'oral.reviewNotification', detail: value(row.title),
      href: { pathname: '/oral-assignment', params: { assignmentId: value(row.id) } },
    }));
    return [...expiringOral, ...oral, ...reviews, ...practice, ...await helpReportUpdates(userId), ...incomingHelp];
  }
  return [...await helpReportUpdates(userId), ...incomingHelp];
}
