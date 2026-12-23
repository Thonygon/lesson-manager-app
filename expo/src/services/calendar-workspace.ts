import { requireSupabase } from '@/lib/supabase';
import type { ClassioRecord } from '@/services/classio-data';
import type { GoogleCalendarEvent } from '@/server/google-calendar-inbound';

export type CalendarWorkspace = { schedules: ClassioRecord[]; overrides: ClassioRecord[]; freezes: ClassioRecord[] };
export type CalendarEvent = { key: string; student: string; date: string; time: string; duration: number; source: 'weekly' | 'override' | 'google'; note: string; scheduleId?: string; originalDate?: string; startsAt?: number; overrideId?: string; google?: GoogleCalendarEvent; title?: string; allDay?: boolean };
function dateKey(date: Date) { const y = date.getFullYear(); const m = String(date.getMonth() + 1).padStart(2, '0'); const d = String(date.getDate()).padStart(2, '0'); return `${y}-${m}-${d}`; }
function isWithin(date: string, start: unknown, end: unknown) { return (!start || String(start).slice(0, 10) <= date) && (!end || String(end).slice(0, 10) >= date); }

export async function getCalendarWorkspace(): Promise<CalendarWorkspace> {
  const client = requireSupabase(); const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData.user) throw userError ?? new Error('Your session has expired.'); const uid = userData.user.id;
  const [schedules, overridesWithGoogleId, freezes] = await Promise.all([
    client.from('schedules').select('id,student,weekday,time,duration_minutes,active,timezone,start_date,end_date').eq('user_id', uid).order('weekday').limit(1000),
    client.from('calendar_overrides').select('id,student,original_date,new_datetime,duration_minutes,status,note,gcal_event_id').eq('user_id', uid).order('original_date', { ascending: false }).limit(2000),
    client.from('student_schedule_freezes').select('id,student,start_date,end_date,reason,note,active,created_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(500),
  ]);
  const overrides = overridesWithGoogleId.error
    ? await client.from('calendar_overrides').select('id,student,original_date,new_datetime,duration_minutes,status,note').eq('user_id', uid).order('original_date', { ascending: false }).limit(2000)
    : overridesWithGoogleId;
  const error = schedules.error ?? overrides.error ?? freezes.error; if (error) throw error;
  return { schedules: (schedules.data ?? []) as unknown as ClassioRecord[], overrides: (overrides.data ?? []) as unknown as ClassioRecord[], freezes: (freezes.data ?? []) as unknown as ClassioRecord[] };
}

function zonedFormatter(timeZone: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
}

function zonedDateTime(date: Date, formatter: Intl.DateTimeFormat) {
  const { year, month, day, hour, minute, second } = Object.fromEntries(
    formatter.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return `${year}-${month}-${day}T${hour}:${minute}:${second}`;
}

export function calendarDateInTimezone(date: Date, timezone: string): string {
  try {
    return zonedDateTime(date, zonedFormatter(timezone)).slice(0, 10);
  } catch {
    return dateKey(date);
  }
}

export function shiftCalendarDay(date: string, days: number) {
  const utcDate = new Date(`${date}T00:00:00Z`);
  utcDate.setUTCDate(utcDate.getUTCDate() + days);
  return utcDate.toISOString().slice(0, 10);
}

const DAY_MS = 86_400_000;

function occurrenceInstant(date: string, time: string, formatter: Intl.DateTimeFormat) {
  const wallTime = Date.parse(`${date}T${time}:00Z`);
  const offsets = new Set([-DAY_MS, 0, DAY_MS].map((delta) => {
    const sample = wallTime + delta;
    return Date.parse(`${zonedDateTime(new Date(sample), formatter)}Z`) - sample;
  }));
  const candidates = [...offsets].map((offset) => wallTime - offset).sort((a, b) => a - b);
  // Pick the earlier instant for repeated times and advance by the gap for skipped times.
  const projected = candidates.map((instant) => ({ instant, wall: Date.parse(`${zonedDateTime(new Date(instant), formatter)}Z`) }));
  return projected.find((candidate) => candidate.wall === wallTime)?.instant
    ?? projected.filter((candidate) => candidate.wall > wallTime).sort((a, b) => a.wall - b.wall)[0]?.instant
    ?? candidates[0];
}

export function buildCalendarEvents(
  workspace: CalendarWorkspace,
  startDate: string,
  endDate: string,
  displayTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
): CalendarEvent[] {
  const display = zonedFormatter(displayTimezone);
  const formatters = new Map([[displayTimezone, display]]);
  const scheduleZone = (value: unknown) => {
    const zone = typeof value === 'string' ? value.trim() : '';
    if (!zone) return display;
    const existing = formatters.get(zone);
    if (existing) return existing;
    let formatter = display;
    try { formatter = zonedFormatter(zone); } catch { /* Older schedules may lack a valid zone. */ }
    formatters.set(zone, formatter);
    return formatter;
  };
  const schedules = workspace.schedules.filter((row) => row.active !== false);
  const overrideKeys = new Set(workspace.overrides.map((row) => `${String(row.student)}|${String(row.original_date).slice(0, 10)}`));
  const activeFreezes = workspace.freezes.filter((row) => row.active !== false);
  const paused = (student: string, date: string) => activeFreezes.some((row) => String(row.student) === student && isWithin(date, row.start_date, row.end_date));
  const events: CalendarEvent[] = [];

  // The source calendar day can be on either side of the visible dates.
  const lastSourceDate = shiftCalendarDay(endDate, 2);
  for (let originalDate = shiftCalendarDay(startDate, -2); originalDate <= lastSourceDate; originalDate = shiftCalendarDay(originalDate, 1)) {
    const weekday = (new Date(`${originalDate}T00:00:00Z`).getUTCDay() + 6) % 7;
    for (const row of schedules) {
      const student = String(row.student || 'Student');
      if (Number(row.weekday) !== weekday || !isWithin(originalDate, row.start_date, row.end_date) || paused(student, originalDate) || overrideKeys.has(`${student}|${originalDate}`)) continue;
      const wallTime = String(row.time || '').slice(0, 5);
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(wallTime)) continue;
      const startsAt = occurrenceInstant(originalDate, wallTime, scheduleZone(row.timezone));
      const local = zonedDateTime(new Date(startsAt), display);
      const date = local.slice(0, 10);
      if (date < startDate || date > endDate) continue;
      events.push({
        key: `s-${row.id}-${originalDate}`, student, date, time: local.slice(11, 16), startsAt, originalDate,
        duration: Number(row.duration_minutes || 60), source: 'weekly', note: '', scheduleId: String(row.id),
      });
    }
  }

  for (const row of workspace.overrides) {
    if (String(row.status || '').toLowerCase() !== 'scheduled' || !row.new_datetime) continue;
    const parsed = new Date(String(row.new_datetime));
    if (Number.isNaN(parsed.valueOf())) continue;
    const local = zonedDateTime(parsed, display);
    const date = local.slice(0, 10);
    const student = String(row.student || 'Student');
    if (date < startDate || date > endDate || paused(student, date)) continue;
    events.push({ key: `o-${row.id}`, student, date, time: local.slice(11, 16), startsAt: parsed.valueOf(), duration: Number(row.duration_minutes || 60), source: 'override', note: String(row.note || ''), overrideId: String(row.id) });
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.student.localeCompare(b.student));
}

/** Keep external events separate from schedule overrides, including overlaps. */
export function mergeGoogleCalendarEvents(classio: CalendarEvent[], google: GoogleCalendarEvent[], startDate: string, endDate: string, displayTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'): CalendarEvent[] {
  const display = zonedFormatter(displayTimezone);
  const merged = [...classio];
  for (const event of google) {
    const start = new Date(event.startAt); const end = new Date(event.endAt);
    if (Number.isNaN(start.valueOf()) || Number.isNaN(end.valueOf()) || end <= start) continue;
    const localStart = zonedDateTime(start, display);
    const firstDate = event.allDay && event.dateKey ? event.dateKey : localStart.slice(0, 10);
    const lastDate = event.allDay ? new Date(end.getTime() - 1).toISOString().slice(0, 10) : zonedDateTime(new Date(end.getTime() - 1), display).slice(0, 10);
    const from = firstDate < startDate ? startDate : firstDate;
    const to = lastDate > endDate ? endDate : lastDate;
    if (from > to) continue;
    for (let day = from; day <= to; day = shiftCalendarDay(day, 1)) {
      merged.push({
        key: `g-${event.calendarId}-${event.id}-${day}`, date: day,
        time: event.allDay ? '' : day === firstDate ? localStart.slice(11, 16) : '00:00',
        duration: Math.max(1, Math.round((end.getTime() - start.getTime()) / 60000)), source: 'google',
        student: event.student, title: event.title, note: '', google: event, allDay: event.allDay,
      });
    }
  }
  return merged.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.key.localeCompare(b.key));
}

/** Only flag an exact start-time match after the teacher has chosen a student. */
export function googleEventMatchesClassioLesson(classio: CalendarEvent[], google: GoogleCalendarEvent, student: string): boolean {
  if (!student.trim() || google.allDay) return false;
  const start = Date.parse(google.startAt);
  if (!Number.isFinite(start)) return false;
  const normalizedStudent = student.trim().toLocaleLowerCase();
  return classio.some((event) => {
    if (event.source === 'google' || event.student.trim().toLocaleLowerCase() !== normalizedStudent) return false;
    const eventStart = event.startsAt ?? Date.parse(`${event.date}T${event.time}`);
    return Number.isFinite(eventStart) && Math.floor(eventStart / 60_000) === Math.floor(start / 60_000);
  });
}

async function userId() { const { data, error } = await requireSupabase().auth.getUser(); if (error || !data.user) throw error ?? new Error('Your session has expired.'); return data.user.id; }
export async function addCalendarOverride(input: { student: string; originalDate: string; newDateTime?: string; durationMinutes: number; status: 'scheduled' | 'cancelled'; note?: string }) { const client = requireSupabase(); const uid = await userId(); const newDate = input.status === 'scheduled' && input.newDateTime ? new Date(input.newDateTime) : null; if (newDate && Number.isNaN(newDate.valueOf())) throw new Error('Enter a valid date and time.'); const { error } = await client.from('calendar_overrides').insert({ user_id: uid, student: input.student.trim(), original_date: input.originalDate, new_datetime: newDate?.toISOString() || null, duration_minutes: input.durationMinutes, status: input.status, note: input.note?.trim() || '' }); if (error) throw error; }
export async function updateCalendarOverride(id: string | number, input: { student: string; originalDate: string; newDateTime?: string; durationMinutes: number; status: 'scheduled' | 'cancelled'; note?: string }) { const client = requireSupabase(); const uid = await userId(); const newDate = input.status === 'scheduled' && input.newDateTime ? new Date(input.newDateTime) : null; if (newDate && Number.isNaN(newDate.valueOf())) throw new Error('Enter a valid date and time.'); const { error } = await client.from('calendar_overrides').update({ student: input.student.trim(), original_date: input.originalDate, new_datetime: newDate?.toISOString() || null, duration_minutes: input.durationMinutes, status: input.status, note: input.note?.trim() || '' }).eq('id', id).eq('user_id', uid); if (error) throw error; }
export async function deleteCalendarOverride(id: string | number) { const client = requireSupabase(); const uid = await userId(); const { error } = await client.from('calendar_overrides').delete().eq('id', id).eq('user_id', uid); if (error) throw error; }
export async function addScheduleFreeze(input: { student: string; startDate: string; endDate?: string; reason?: string; note?: string }) { const client = requireSupabase(); const uid = await userId(); const { error } = await client.from('student_schedule_freezes').insert({ user_id: uid, student: input.student.trim(), start_date: input.startDate, end_date: input.endDate || null, reason: input.reason?.trim() || '', note: input.note?.trim() || '', active: true }); if (error) throw error; }
export async function updateScheduleFreeze(id: string | number, input: { student: string; startDate: string; endDate?: string; reason?: string; note?: string; active: boolean }) { const client = requireSupabase(); const uid = await userId(); const { error } = await client.from('student_schedule_freezes').update({ student: input.student.trim(), start_date: input.startDate, end_date: input.endDate || null, reason: input.reason?.trim() || '', note: input.note?.trim() || '', active: input.active }).eq('id', id).eq('user_id', uid); if (error) throw error; }
export async function resumeScheduleFreeze(id: string | number) { const client = requireSupabase(); const uid = await userId(); const { error } = await client.from('student_schedule_freezes').update({ active: false }).eq('id', id).eq('user_id', uid); if (error) throw error; }
export async function deleteScheduleFreeze(id: string | number) { const client = requireSupabase(); const uid = await userId(); const { error } = await client.from('student_schedule_freezes').delete().eq('id', id).eq('user_id', uid); if (error) throw error; }
