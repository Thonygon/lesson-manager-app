const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/services/teacher-students.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const calls = [];
const uuid = 'f07db4e6-6810-46fb-b70e-476abb5d7b10';
const archivedUuid = '5599f768-8295-407b-b362-ba72f020d5ac';
const examSnapshotId = '22ade8b8-e911-4ba8-8fe0-5c1fccb126cf';
const examSourceId = 'be341267-572a-4973-9d49-3432479dbc91';
const assignments = [
  { id: 1, assignment_type: 'lesson_plan_topic', source_record_id: null, content_snapshot: { id: uuid }, status: 'assigned' },
  { id: 2, assignment_type: 'lesson_plan_topic', source_record_id: 42, status: 'completed' },
  { id: 3, assignment_type: 'lesson_plan_topic', source_record_id: null, content_snapshot: { id: archivedUuid }, status: 'archived' },
  { id: 4, assignment_type: 'lesson_plan_topic', source_record_id: null, status: 'assigned' },
  { id: 5, assignment_type: 'video', source_record_id: 42, status: 'assigned' },
  { id: 6, assignment_type: 'exam', source_record_id: null, content_snapshot: { id: examSnapshotId }, status: 'assigned' },
  { id: 7, assignment_type: 'exam', source_record_id: examSourceId, status: 'graded' },
  { id: 8, assignment_type: 'exam', source_record_id: 42, status: 'assigned' },
  { id: 9, assignment_type: 'exam', source_record_id: null, content_snapshot: { id: archivedUuid }, status: 'archived' },
];
const client = {
  auth: {
    getUser: async () => ({ data: { user: { id: 'teacher-1' } }, error: null }),
    getSession: async () => ({ data: { session: null }, error: null }),
  },
  from(table) {
    const call = { table, filters: [], limit: 0, columns: '' }; calls.push(call);
    const result = () => ({
      data: table === 'teacher_assignments' ? assignments.map(({ content_snapshot, ...row }) => ({
        ...row,
        ...(call.columns.split(',').includes('snapshot_resource_id:content_snapshot->>id')
          ? { snapshot_resource_id: content_snapshot?.id ?? null }
          : {}),
      })) : [],
      error: null,
    });
    const query = {
      select: (columns) => { call.columns = columns; return query; },
      eq: (column, value) => { call.filters.push([column, value]); return query; },
      is: () => query,
      in: () => query,
      gte: () => query,
      order: () => query,
      limit: (value) => { call.limit = value; return Promise.resolve(result()); },
      then: (resolve) => Promise.resolve(result()).then(resolve),
    };
    return query;
  },
};
const loaded = { exports: {} };
new Function('module', 'exports', 'require', compiled)(loaded, loaded.exports, (name) => {
  if (name === '@/lib/supabase') return { requireSupabase: () => client };
  if (name === '@/lib/subjects') return { canonicalSubjectKey: (value) => value, canonicalSubjectLabel: (value) => value };
  if (name === '@/lib/roster-match' || name === '@/lib/hosting-api-url') return {};
  return require(name);
});

(async () => {
  const { getAssignedResourceKeys, getStudentLearningWorkspace } = loaded.exports;
  const workspace = await getStudentLearningWorkspace('  Ana  ', 'student-1');
  assert.equal(workspace.assignments.length, assignments.length);
  assert.deepEqual(getAssignedResourceKeys(workspace.assignments), new Set([
    `plan:${uuid}`, 'plan:42', 'video:42', `exam:${examSnapshotId}`, `exam:${examSourceId}`, 'exam:42',
  ]));
  assert.ok(!calls[0].columns.split(',').includes('content_snapshot'));
  assert.deepEqual(calls.map(({ table, filters }) => [table, filters]), [
    ['teacher_assignments', [['teacher_id', 'teacher-1'], ['student_id', 'student-1']]],
    ['teacher_review_requests', [['teacher_id', 'teacher-1'], ['student_id', 'student-1']]],
    ['learning_program_assignments', [['teacher_id', 'teacher-1'], ['student_user_id', 'student-1']]],
    ['learning_program_assignments', [['teacher_id', 'teacher-1'], ['student_name', 'Ana']]],
    ['teacher_assignment_attempts', [['teacher_id', 'teacher-1']]],
    ['learning_program_recommendation_events', [['teacher_id', 'teacher-1'], ['student_id', 'student-1']]],
  ]);
  assert.ok(calls.filter(({ table }) => table !== 'teacher_assignment_attempts').every((call) => call.limit > 0 && call.limit <= 2000));
  calls.length = 0;
  await getStudentLearningWorkspace('Ana');
  assert.deepEqual(calls.map((call) => call.table), ['learning_program_assignments']);
  assert.deepEqual(calls[0].filters, [['teacher_id', 'teacher-1'], ['student_name', 'Ana']]);
  process.stdout.write('Teacher student-workspace scoped reads fixture passed.\n');
})().catch((error) => { console.error(error); process.exitCode = 1; });
