const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function load(relativePath, requireModule = () => ({})) {
  const source = fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const moduleRef = { exports: {} };
  new Function('module', 'exports', 'require', compiled)(moduleRef, moduleRef.exports, requireModule);
  return moduleRef.exports;
}

const { inboundDateRange, eventOverlapsLocalRange } = load('src/server/google-calendar-inbound.ts');
const { buildCalendarEvents, mergeGoogleCalendarEvents, googleEventMatchesClassioLesson } = load('src/services/calendar-workspace.ts');
assert.deepEqual(inboundDateRange('2026-11-01', '2026-11-30'), { first: '2026-11-01T00:00:00.000Z', lastExclusive: '2026-12-01T00:00:00.000Z' });
assert.throws(() => inboundDateRange('2026-02-30', '2026-03-01'), /valid|63 days/);
assert.throws(() => inboundDateRange('2026-01-01', '2026-04-01'), /63 days/);
assert.equal(eventOverlapsLocalRange({ start_at: '2026-11-26T22:00:00Z', end_at: '2026-11-26T23:00:00Z', all_day: false, date_key: '' }, '2026-11-27', '2026-11-27', 'Australia/Brisbane'), true, 'UTC+10 morning event belongs to the selected local day');
assert.equal(eventOverlapsLocalRange({ start_at: '2026-11-28T06:00:00Z', end_at: '2026-11-28T07:00:00Z', all_day: false, date_key: '' }, '2026-11-27', '2026-11-27', 'America/Los_Angeles'), true, 'UTC-8 evening event belongs to the selected local day');
assert.equal(eventOverlapsLocalRange({ start_at: '2026-11-28T06:00:00Z', end_at: '2026-11-28T07:00:00Z', all_day: false, date_key: '' }, '2026-11-28', '2026-11-28', 'America/Los_Angeles'), false, 'the same event must not spill into the next local day');
assert.equal(eventOverlapsLocalRange({ start_at: '2026-11-27T00:00:00Z', end_at: '2026-11-28T00:00:00Z', all_day: true, date_key: '2026-11-27' }, '2026-11-28', '2026-11-28', 'Australia/Brisbane'), false, 'all-day end dates are exclusive');

const classio = [{ key: 'local', student: 'Alice', date: '2026-11-27', time: '10:00', duration: 60, source: 'weekly', note: '' }];
const google = [
  { calendarId: 'primary', id: 'overlap', title: 'Google lesson', startAt: '2026-11-27T10:00:00Z', endAt: '2026-11-27T11:00:00Z', allDay: false, dateKey: '', status: 'confirmed', htmlLink: '', studentId: 1, student: 'Alice', etag: '' },
  { calendarId: 'primary', id: 'day', title: 'Holiday', startAt: '2026-11-27T00:00:00Z', endAt: '2026-11-28T00:00:00Z', allDay: true, dateKey: '2026-11-27', status: 'confirmed', htmlLink: '', studentId: null, student: '', etag: '' },
];
const events = mergeGoogleCalendarEvents(classio, google, '2026-11-27', '2026-11-28');
assert.equal(events.filter((event) => event.date === '2026-11-27').length, 3, 'overlapping events must remain separate');
assert.equal(events.filter((event) => event.date === '2026-11-28').length, 0, 'exclusive midnight end must not render the next day');
assert.equal(events.filter((event) => event.source === 'google').length, 2);
assert.equal(classio.length, 1, 'external events must not change Classio schedules');
const localStart = new Date('2026-11-27T10:00:00');
const localGoogle = { ...google[0], startAt: localStart.toISOString(), endAt: new Date(localStart.getTime() + 60 * 60_000).toISOString() };
assert.equal(googleEventMatchesClassioLesson(classio, localGoogle, 'Alice'), true, 'same student and local start time should warn');
assert.equal(googleEventMatchesClassioLesson(classio, localGoogle, 'Bob'), false, 'another student is not a duplicate');
assert.equal(googleEventMatchesClassioLesson(classio, { ...localGoogle, startAt: new Date(localStart.getTime() + 15 * 60_000).toISOString() }, 'Alice'), false, 'overlap alone should not warn');
assert.equal(googleEventMatchesClassioLesson(classio, { ...localGoogle, allDay: true }, 'Alice'), false, 'all-day events cannot become linked lessons');
const istanbulSeries = { id: 21, student: 'Ada', weekday: 0, time: '10:00:00', timezone: 'Europe/Istanbul', start_date: '2026-03-20' };
const earlySeries = { ...istanbulSeries, id: 22, time: '00:30', start_date: '2026-03-30', end_date: '2026-03-30' };
const travelWorkspace = { schedules: [istanbulSeries], overrides: [], freezes: [] };
const madrid = 'Europe/Madrid';
const agendaRows = (workspace, start, end, zone = madrid) => buildCalendarEvents(workspace, start, end, zone)
  .map(({ date, time, originalDate }) => [date, time, originalDate]);

assert.deepEqual(agendaRows(travelWorkspace, '2026-03-23', '2026-04-06'), [
  ['2026-03-23', '08:00', '2026-03-23'],
  ['2026-03-30', '09:00', '2026-03-30'],
  ['2026-04-06', '09:00', '2026-04-06'],
], 'recurring Istanbul lessons convert on every date and follow Spanish daylight saving');
assert.deepEqual(agendaRows(travelWorkspace, '2026-03-30', '2026-03-30', 'Europe/Istanbul'),
  [['2026-03-30', '10:00', '2026-03-30']]);
assert.deepEqual(agendaRows(travelWorkspace, '2026-03-30', '2026-03-30', 'Atlantic/Canary'),
  [['2026-03-30', '08:00', '2026-03-30']]);

const midnightWorkspace = { ...travelWorkspace, schedules: [earlySeries] };
assert.deepEqual(agendaRows(midnightWorkspace, '2026-03-29', '2026-03-29'),
  [['2026-03-29', '23:30', '2026-03-30']], 'include a source occurrence just outside the display range');
const cancellation = { id: 23, student: 'Ada', original_date: '2026-03-30', status: 'cancelled' };
assert.deepEqual(agendaRows({ ...midnightWorkspace, overrides: [cancellation] }, '2026-03-29', '2026-03-29'), []);
assert.deepEqual(agendaRows({ ...midnightWorkspace, freezes: [{ student: 'Ada', start_date: '2026-03-30', end_date: '2026-03-30' }] }, '2026-03-29', '2026-03-29'), []);
assert.deepEqual(agendaRows({ ...midnightWorkspace, overrides: [
  { ...cancellation, status: 'scheduled', new_datetime: '2026-03-29T14:00:00Z' },
] }, '2026-03-29', '2026-03-29'), [['2026-03-29', '16:00', undefined]]);

const legacy = { ...travelWorkspace, schedules: [{ ...istanbulSeries, timezone: null }] };
assert.deepEqual(agendaRows(legacy, '2026-03-30', '2026-03-30'), [['2026-03-30', '10:00', '2026-03-30']]);
const daylight = { ...travelWorkspace, schedules: [{ ...istanbulSeries, weekday: 6, time: '02:30', timezone: madrid }] };
assert.deepEqual(agendaRows(daylight, '2026-03-29', '2026-03-29'), [['2026-03-29', '03:30', '2026-03-29']]);
const [repeated] = buildCalendarEvents(daylight, '2026-10-25', '2026-10-25', madrid);
assert.equal(repeated.startsAt, Date.parse('2026-10-25T00:30:00Z'));
assert.equal(googleEventMatchesClassioLesson([repeated], { startAt: '2026-10-25T00:30:00Z' }, 'Ada'), true);
assert.equal(googleEventMatchesClassioLesson([repeated], { startAt: '2026-10-25T01:30:00Z' }, 'Ada'), false);
assert.equal(mergeGoogleCalendarEvents([], [google[0]], '2026-11-27', '2026-11-27', madrid)[0].time, '11:00');

const writes = [];
const uid = '3aa1f47f-5f0f-4ce6-bcf4-9d6a35992561';
const eventPrefix = `c${uid.replace(/-/g, '')}s`;
const schedules = [1, 2, 3].map((id) => ({ id, student: `Student ${id}`, weekday: 1, time: '10:00', start_date: '2026-12-01', timezone: 'Europe/Istanbul' }));
const calendarRows = {
  schedules,
  calendar_overrides: [{ id: 4, status: 'cancelled', gcal_event_id: 'legacydeleted' }],
  student_schedule_freezes: [],
  students: [],
};
process.env.SUPABASE_URL = 'https://fixture.example';
process.env.SUPABASE_SECRET_KEY = 'fixture-key';
const validTokens = { token: 'fixture-access', refresh_token: 'fixture-refresh', expires_at: Date.now() + 600_000 };
let storedTokens = validTokens;
const db = { from(table) { return {
  select() {
    const query = {
      eq() { return query; },
      limit() {
        if (table === 'classio_google_calendar_credentials') return { async maybeSingle() { return { data: { tokens: storedTokens } }; } };
        return Promise.resolve({ data: calendarRows[table] });
      },
    };
    return query;
  },
  upsert(payload) { writes.push([table, 'upsert', payload]); return Promise.resolve({ error: null }); },
  delete() { return { eq(column, value) { writes.push([table, 'delete', column, value]); return Promise.resolve({ error: null }); } }; },
  update(payload) { return { eq(column, value) { writes.push([table, 'update', payload, column, value]); return Promise.resolve({ error: null }); } }; },
}; } };
const connection = load('src/lib/google-calendar-connection.ts');
const { accessToken, saveTokens, syncGoogleCalendar } = load('src/server/google-calendar.ts', (name) => {
  if (name === '@supabase/supabase-js') return { createClient: () => db };
  if (name === '@/lib/google-calendar-connection') return connection;
  return require(name);
});

async function checkTokenRecovery() {
  const originalFetch = globalThis.fetch;
  storedTokens = { ...validTokens, expires_at: 0 };
  const before = writes.length;
  globalThis.fetch = async () => Response.json({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }, { status: 400 });
  try {
    await assert.rejects(accessToken(uid), connection.GoogleCalendarReconnectRequired);
    assert.equal(writes.length, before, 'rejected credentials must leave cached events and selected calendars intact');

    const reconnectApi = load('src/app/api/google-calendar+api.ts', (name) => name === '@/lib/google-calendar-connection' ? connection : { authorizedUser: async () => uid, syncGoogleCalendar });
    const response = await reconnectApi.POST(new Request('https://fixture.example/api/google-calendar', { method: 'POST', body: JSON.stringify({ action: 'sync' }) }));
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, connection.GOOGLE_CALENDAR_RECONNECT_REQUIRED);

    globalThis.fetch = async () => Response.json({ error: 'temporarily_unavailable' }, { status: 503 });
    await assert.rejects(accessToken(uid), (error) => !(error instanceof connection.GoogleCalendarReconnectRequired) && /temporarily_unavailable/.test(error.message));
    assert.equal(writes.length, before);

    globalThis.fetch = async () => Response.json({ access_token: 'renewed-access', refresh_token: 'renewed-refresh', expires_in: 3600 });
    assert.equal(await accessToken(uid), 'renewed-access');
    assert.equal(writes[before][2].tokens.refresh_token, 'renewed-refresh');
    assert.equal(JSON.parse(writes[before + 1][2].gcal_tokens).refresh_token, 'renewed-refresh');

    globalThis.fetch = async () => Response.json({ access_token: 'next-access', expires_in: 3600 });
    assert.equal(await accessToken(uid), 'next-access');
    assert.equal(writes[before + 2][2].tokens.refresh_token, validTokens.refresh_token);
  } finally {
    storedTokens = validTokens;
    globalThis.fetch = originalFetch;
  }
}

async function checkOutboundConflicts() {
  const liveId = `${eventPrefix}1`;
  const deletedId = `${eventPrefix}2`;
  const replacementId = `${deletedId}r1`;
  const lastId = `${eventPrefix}3`;
  const events = new Map([
    [liveId, { id: liveId, extendedProperties: { private: { classio_owner: uid, classio_hash: 'old' } } }],
    [deletedId, { id: deletedId, status: 'cancelled' }],
  ]);
  const writes = [];
  let listedEvents = false;
  let rejectUpdates = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, { method, body }) => {
    const path = new URL(url).pathname.split('/events')[1];
    const id = path.slice(1);
    if (method === 'GET' && !id) {
      const items = listedEvents ? [...events.values()].filter((event) => event.status !== 'cancelled') : [];
      listedEvents = true;
      return Response.json({ items });
    }
    if (method === 'GET') return Response.json(events.get(id) || {}, { status: events.has(id) ? 200 : 404 });
    if (method === 'DELETE') {
      if (id === 'legacydeleted') return new Response(null, { status: 410 });
      assert.equal(id, replacementId, 'cleanup must remove only the cancelled Classio replacement');
      events.delete(id);
      return new Response(null, { status: 204 });
    }
    const event = JSON.parse(body);
    writes.push([method, event.id]);
    if (method === 'POST' && events.has(event.id)) return Response.json({}, { status: 409 });
    if (method === 'PUT') {
      assert.equal(id, liveId, 'the event missing from the list must be updated in place');
      if (rejectUpdates) return Response.json({}, { status: 409 });
    }
    events.set(event.id, event);
    return Response.json(event);
  };
  try {
    assert.deepEqual(await syncGoogleCalendar(uid), { synced: 3, removed: 0 });
    assert.deepEqual(writes, [['POST', liveId], ['PUT', liveId], ['POST', deletedId], ['POST', replacementId], ['POST', lastId]]);
    assert.deepEqual(await syncGoogleCalendar(uid), { synced: 0, removed: 0 });
    assert.equal(writes.length, 5, 'repeated sync must reuse the replacement without writing again');
    schedules[1].active = false;
    assert.deepEqual(await syncGoogleCalendar(uid), { synced: 0, removed: 1 });
    assert.equal(events.has(replacementId), false);

    rejectUpdates = true;
    schedules[0].time = '11:00';
    schedules.push({ ...schedules[2], id: 5 });
    await assert.rejects(syncGoogleCalendar(uid), /409 for 1 lesson/);
    assert.equal(events.has(`${eventPrefix}5`), true, 'an unresolved conflict must still allow later lessons to sync');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

(async () => {
  const tokens = { token: 'access', refresh_token: 'refresh', expires_at: 1800000000000 };
  await saveTokens('fixture-user', tokens);
  assert.equal(writes[0][0], 'classio_google_calendar_credentials');
  assert.equal(writes[1][0], 'profiles');
  assert.deepEqual(JSON.parse(writes[1][2].gcal_tokens), tokens, 'Streamlit must receive Expo credentials');
  await saveTokens('fixture-user', null);
  assert.equal(writes[2][1], 'delete');
  assert.equal(writes[3][2].gcal_tokens, null, 'disconnect must clear legacy credentials');
  await checkTokenRecovery();
  await checkOutboundConflicts();
  console.log('Google Calendar sync fixtures passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });
