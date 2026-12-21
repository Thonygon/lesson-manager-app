const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/services/resource-assignment-batch.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const batchModule = { exports: {} };
new Function('module', 'exports', compiled)(batchModule, batchModule.exports);
const { runResourceAssignments } = batchModule.exports;

async function test() {
  // IDs can overlap across resource tables.
  const worksheet = { id: '42', kind: 'worksheet', title: 'Vocabulary' };
  const exam = { id: '42', kind: 'exam', title: 'Midterm' };
  const video = { id: '42', kind: 'video', title: 'Interview' };
  const first = { id: 'link-1', student_id: 'account-1', student_name: 'Maya' };
  const second = { id: 'roster:15', roster_student_id: 15, student_name: 'Lina' };
  const third = { id: 'roster:16', roster_student_id: 16, student_name: 'Lina' };
  const loadDetail = async () => ({ title: 'Loaded resource' });
  const sendAssignment = async () => {};

  assert.deepEqual(await runResourceAssignments({
    resources: [worksheet, exam], targets: [first], loadDetail, sendAssignment,
  }), { resourceCount: 2, studentCount: 1, failures: [] });

  assert.deepEqual(await runResourceAssignments({
    resources: [worksheet], targets: [first, second, third], loadDetail, sendAssignment,
  }), { resourceCount: 1, studentCount: 3, failures: [] });

  const duplicate = new Error('resources.alreadyAssigned');
  const missing = new Error('Details unavailable');
  const loaded = [];
  const sent = [];
  const result = await runResourceAssignments({
    resources: [worksheet, video, exam],
    targets: [first, second],
    loadDetail: async (resource) => {
      loaded.push(resource.kind);
      if (resource === video) throw missing;
      return { title: resource.title };
    },
    sendAssignment: async ({ resource, detail, connection }) => {
      assert.equal(detail.title, resource.title);
      sent.push([resource.kind, connection.id]);
      if (connection === second) throw duplicate;
    },
  });
  assert.deepEqual(loaded, ['worksheet', 'video', 'exam']);
  assert.deepEqual(sent, [
    ['worksheet', 'link-1'], ['worksheet', 'roster:15'],
    ['exam', 'link-1'], ['exam', 'roster:15'],
  ]);
  assert.deepEqual(result, {
    resourceCount: 2,
    studentCount: 1,
    failures: [
      { resource: worksheet, connection: second, reason: duplicate, stage: 'assign' },
      { resource: video, connection: first, reason: missing, stage: 'load' },
      { resource: video, connection: second, reason: missing, stage: 'load' },
      { resource: exam, connection: second, reason: duplicate, stage: 'assign' },
    ],
  });

  assert.deepEqual(await runResourceAssignments({
    resources: [exam], targets: [first], loadDetail,
    sendAssignment: async () => { throw duplicate; },
  }), {
    resourceCount: 0, studentCount: 0,
    failures: [{ resource: exam, connection: first, reason: duplicate, stage: 'assign' }],
  });

  console.log('Resource assignment counts and per-student failures passed.');
}

test().catch((error) => { console.error(error); process.exitCode = 1; });
