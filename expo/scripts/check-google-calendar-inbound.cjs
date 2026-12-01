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
const { mergeGoogleCalendarEvents, googleEventMatchesClassioLesson } = load('src/services/calendar-workspace.ts');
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
const db = { from(table) { return {
  select() {
    const query = {
      eq() { return query; },
      limit() {
        if (table === 'classio_google_calendar_credentials') return { async maybeSingle() { return { data: { tokens: { token: 'fixture-access', refresh_token: 'fixture-refresh', expires_at: Date.now() + 600_000 } } }; } };
        return Promise.resolve({ data: calendarRows[table] });
      },
    };
    return query;
  },
  upsert(payload) { writes.push([table, 'upsert', payload]); return Promise.resolve({ error: null }); },
  delete() { return { eq(column, value) { writes.push([table, 'delete', column, value]); return Promise.resolve({ error: null }); } }; },
  update(payload) { return { eq(column, value) { writes.push([table, 'update', payload, column, value]); return Promise.resolve({ error: null }); } }; },
}; } };
const { saveTokens, syncGoogleCalendar } = load('src/server/google-calendar.ts', (name) => name === '@supabase/supabase-js' ? { createClient: () => db } : require(name));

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
  await checkOutboundConflicts();
  console.log('Google Calendar sync fixtures passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });
