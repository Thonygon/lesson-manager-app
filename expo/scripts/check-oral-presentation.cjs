const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = path.resolve(__dirname, '../src/shared/oral-presentation.ts');
const javascript = ts.transpileModule(fs.readFileSync(source, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2022 },
}).outputText;
const moduleRecord = { exports: {} };
vm.runInNewContext(javascript, {
  exports: moduleRecord.exports,
  module: moduleRecord,
  require: (name) => {
    assert.equal(name, './oral-exercises.json');
    return require('../src/shared/oral-exercises.json');
  },
  Set,
  Number,
  Error,
});
const oral = moduleRecord.exports;

assert.equal(oral.oralFamily('English'), 'language');
assert.equal(oral.oralFamily('Mathematics'), 'mathematics');
assert.equal(oral.oralFamily('Science'), 'science');
assert.ok(oral.oralExercises('language').includes('read_aloud'));
assert.ok(!oral.oralExercises('mathematics').includes('read_aloud'));
assert.equal(oral.oralTemplateAvailable('read_aloud'), false);
assert.equal(oral.oralTemplateAvailable('monologue'), true);

const document = oral.oralTemplate({ subject: 'English', topic: 'Travel', objective: 'Explain a travel plan', exerciseType: 'monologue', maxDurationSeconds: 180, planLanguage: 'en', studentLanguage: 'es' });
assert.equal(document.student_material_language, 'es');
assert.equal(document.rubric.length, 5);
assert.equal(oral.oralDocumentIssues(document, 'language', 'monologue').length, 0);
assert.ok(oral.oralDocumentIssues({ ...document, rubric: [{ ...document.rubric[0], id: document.rubric[1].id }, ...document.rubric.slice(1)] }, 'language', 'monologue').some((issue) => issue.includes('unique')));
assert.ok(oral.oralDocumentIssues({ ...document, max_duration_seconds: 601 }, 'language', 'monologue').some((issue) => issue.includes('duration')));
assert.throws(() => oral.oralTemplate({ subject: 'Mathematics', topic: 'Fractions', objective: 'Explain', exerciseType: 'read_aloud', maxDurationSeconds: 180, planLanguage: 'en', studentLanguage: 'en' }));

const expirySource = path.resolve(__dirname, '../src/lib/oral-audio-expiry.ts');
const expiryModule = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(expirySource, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: expiryModule.exports, module: expiryModule, Date, Number });
const now = Date.parse('2026-11-21T12:00:00Z');
const expires = (days) => new Date(now + days * 86400000).toISOString();
assert.equal(expiryModule.exports.oralAudioExpiresSoon(expires(5), now), true);
assert.equal(expiryModule.exports.oralAudioExpiresSoon(expires(5.01), now), false);
assert.equal(expiryModule.exports.oralAudioExpiresSoon(expires(-1), now), false);
assert.equal(expiryModule.exports.oralAudioExpiresSoon('invalid', now), false);

const service = { exports: {} };
const serviceSource = fs.readFileSync(path.resolve(__dirname, '../src/services/oral-presentations.ts'), 'utf8');
const code = ts.transpileModule(serviceSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
let teacherReads = 0;
new Function('module', 'exports', 'require', code)(service, service.exports, (name) => {
  if (name === '@/shared/oral-presentation') return oral;
  if (name === 'expo-file-system') return {};
  if (name === '@/lib/supabase') return { requireSupabase: () => ({
    rpc: async (name, args) => {
      assert.equal(name, 'classio_oral_assignment_teacher_document');
      assert.deepEqual(args, { p_assignment_id: 25 });
      teacherReads += 1;
      return { data: document, error: null };
    },
  }) };
  throw new Error(`Unexpected import: ${name}`);
});
async function verifyStudentAndTeacherSnapshots() {
  const { loadOralAssignmentDocument } = service.exports;
  const learnerData = { title: document.title, student_instructions: document.student_instructions, exercise_type: 'monologue', max_duration_seconds: 180, stimulus: 'A useful scenario.' };
  assert.equal(await loadOralAssignmentDocument({ oral_data: { ...learnerData, max_duration_seconds: 0 } }, '25', false), null);
  assert.deepEqual(await loadOralAssignmentDocument({ oral_data: learnerData }, '25', false), { ...learnerData, picture: undefined });
  const oldSnapshot = { oral_data: { ...document, exercise_type: 'picture_description', stimulus: 'Image generation brief.', picture: { image_data_url: 'data:image/png;base64,AAAA', operation_id: 'internal' } } };
  const student = await loadOralAssignmentDocument(oldSnapshot, '25', false);
  assert.equal(student.expected_response, undefined);
  assert.equal(student.rubric, undefined);
  assert.equal(student.stimulus, '');
  assert.deepEqual(student.picture, { image_data_url: 'data:image/png;base64,AAAA' });
  assert.equal(teacherReads, 0);
  assert.equal(await loadOralAssignmentDocument({ oral_data: document }, '25', true), document);
  assert.equal(teacherReads, 0);
  assert.equal(await loadOralAssignmentDocument({ oral_data: learnerData }, '25', true), document);
  assert.equal(teacherReads, 1);
}
verifyStudentAndTeacherSnapshots().then(() => {
  process.stdout.write('Oral taxonomy, template, validation, expiry, and assignment access checks passed.\n');
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
