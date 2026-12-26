const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const generationId = '11111111-1111-4111-8111-111111111111';
const rows = {
  lesson_plans: [{ id: '8', user_id: 'teacher-1', is_public: false, status: 'active', source_type: 'ai', created_at: '2026-10-23T00:01:00Z', updated_at: '2026-10-23T00:01:00Z' }],
  classio_ai_operations: [{ operation_id: generationId, actor_user_id: 'teacher-1', source: 'expo', status: 'success', feature_name: 'generate_plan', modality: 'text', started_at: '2026-10-23T00:00:00Z', finished_at: '2026-10-23T00:00:50Z' }],
  classio_provider_attempts: [{ operation_id: generationId, status: 'success', model_reported: 'fixture-model' }],
  classio_generation_resources: [{ generation_id: generationId, actor_user_id: 'teacher-1', resource_type: 'plan', resource_id: '8', edited_at: null }],
  classio_generation_intent_feedback: [],
  resource_exposures: [{ exposure_id: 'exposure-1', teacher_id: 'teacher-1', viewer_user_id: 'teacher-1', student_id: 'student-1', resource_type: 'plan', resource_id: '8', exposure_type: 'teacher_resource_recommendation', learning_program_topic_id: 4, context_json: { recommendation_id: 'need-1' } }],
  classio_teacher_relevance_feedback: [],
};
const written = [];
const helper = {
  authorizeQualityFeedback: async () => ({ base: 'test', serverKey: 'test', userId: 'teacher-1' }),
  feedbackJson: (value, status = 200) => Response.json(value, { status }),
  readRows: async (_base, _key, table, filters = {}) => (rows[table] || []).filter((row) => Object.entries(filters).every(([key, value]) => value.startsWith('eq.') ? String(row[key]) === value.slice(3) : value.startsWith('in.(') ? value.slice(4, -1).split(',').includes(String(row[key])) : value.startsWith('gte.') ? String(row[key]) >= value.slice(4) : true)),
  upsertRow: async (_base, _key, table, _conflict, value) => { written.push({ table, value }); return { id: 7, ...value }; },
  insertRow: async (_base, _key, table, value) => { written.push({ table, value }); },
};
function load(route) {
  const source = fs.readFileSync(path.join(__dirname, '../src/app/api', route), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const moduleRef = { exports: {} };
  new Function('module', 'exports', 'require', compiled)(moduleRef, moduleRef.exports, () => helper);
  return moduleRef.exports;
}
const generation = load('generation-feedback+api.ts');
const relevance = load('teacher-relevance-feedback+api.ts');
const post = (body) => new Request('https://classio.test/api/quality', { method: 'POST', body: JSON.stringify(body) });

async function main() {
  let result = await generation.GET(new Request('https://classio.test/api/generation-feedback?resourceType=plan&resourceId=8'));
  assert.deepEqual(await result.json(), { eligible: true, generationId, satisfied: null, reason: null });
  result = await generation.POST(post({ generationId, satisfied: false, surface: 'resource_page', reason: 'level' }));
  assert.equal(result.status, 200);
  assert.equal(written.find((item) => item.table === 'classio_generation_intent_feedback').value.feedback_surface, 'resource_page');
  assert.equal(written.find((item) => item.table === 'classio_generation_intent_feedback_events').value.reason, 'level');
  const oralGenerationId = '22222222-2222-4222-8222-222222222222';
  rows.oral_presentations = [{ id: '19', user_id: 'teacher-1', created_at: '2026-10-23T00:03:00Z', updated_at: '2026-10-23T00:03:00Z' }];
  rows.classio_ai_operations.push({ operation_id: oralGenerationId, actor_user_id: 'teacher-1', source: 'expo', status: 'success', feature_name: 'generate_oral_presentation', modality: 'text', started_at: '2026-10-23T00:02:00Z', finished_at: '2026-10-23T00:02:50Z' });
  rows.classio_generation_resources.push({ generation_id: oralGenerationId, actor_user_id: 'teacher-1', resource_type: 'oral_presentation', resource_id: '19', edited_at: null });
  assert.deepEqual(await (await generation.GET(new Request('https://classio.test/api/generation-feedback?resourceType=oral_presentation&resourceId=19'))).json(), { eligible: true, generationId: oralGenerationId, satisfied: null, reason: null });
  assert.equal((await generation.POST(post({ generationId: oralGenerationId, satisfied: true, surface: 'generation_preview' }))).status, 200);
  rows.classio_generation_resources.pop();
  assert.deepEqual(await (await generation.GET(new Request('https://classio.test/api/generation-feedback?resourceType=oral_presentation&resourceId=19'))).json(), { eligible: false });
  rows.classio_ai_operations.pop();
  rows.classio_generation_resources[0].edited_at = '2026-10-23T00:05:00Z';
  assert.deepEqual(await (await generation.GET(new Request('https://classio.test/api/generation-feedback?resourceType=plan&resourceId=8'))).json(), { eligible: false });
  assert.equal((await generation.POST(post({ generationId, satisfied: true, surface: 'generation_preview' }))).status, 409);
  rows.classio_generation_resources[0].edited_at = null;
  assert.equal((await generation.POST(post({ action: 'bind', generationId, resourceType: 'plan', resourceId: '8' }))).status, 200);
  rows.classio_generation_resources.length = 0;
  assert.deepEqual(await (await generation.GET(new Request('https://classio.test/api/generation-feedback?resourceType=plan&resourceId=8'))).json(), { eligible: true, generationId, satisfied: null, reason: null });
  assert.equal(written.filter((item) => item.table === 'classio_generation_resources').length, 2);
  rows.lesson_plans[0].updated_at = '2026-10-23T01:00:00Z';
  assert.deepEqual(await (await generation.GET(new Request('https://classio.test/api/generation-feedback?resourceType=plan&resourceId=8'))).json(), { eligible: false });
  rows.lesson_plans[0].updated_at = rows.lesson_plans[0].created_at;
  rows.classio_ai_operations.length = 0;
  assert.deepEqual(await (await generation.GET(new Request('https://classio.test/api/generation-feedback?resourceType=plan&resourceId=8'))).json(), { eligible: true, generationId: 'legacy:plan:8', satisfied: null, reason: null });
  assert.equal((await generation.POST(post({ generationId: 'legacy:plan:8', satisfied: false, surface: 'resource_page', reason: 'content' }))).status, 200);
  assert.equal(written.find((item) => item.table === 'classio_legacy_generation_intent_feedback').value.reason, 'content');
  assert.equal((await generation.POST(post({ generationId: 'legacy:plan:8', satisfied: true, surface: 'generation_preview' }))).status, 400);
  result = await relevance.POST(post({ exposureId: 'exposure-1', action: 'reject', reason: 'wrong_topic' }));
  assert.equal(result.status, 200);
  const feedback = written.find((item) => item.table === 'classio_teacher_relevance_feedback').value;
  assert.equal(feedback.context_key, 'student-1:topic:4:plan:8');
  assert.equal(feedback.reason, 'wrong_topic');
  assert.equal(written.find((item) => item.table === 'classio_teacher_relevance_feedback_events').value.action, 'rejected');
  rows.oral_presentations[0].is_public = true;
  rows.resource_exposures.push({
    ...rows.resource_exposures[0], exposure_id: 'exposure-oral', resource_type: 'oral_presentation', resource_id: '19',
  });
  const oralResult = await relevance.POST(post({ exposureId: 'exposure-oral', action: 'reject', reason: 'wrong_topic' }));
  assert.equal(oralResult.status, 200);
  assert.equal((await oralResult.json()).contextKey, 'student-1:topic:4:oral_presentation:19');
  const oralFeedback = written.find((item) => item.table === 'classio_teacher_relevance_feedback' && item.value.resource_type === 'oral_presentation').value;
  rows.classio_teacher_relevance_feedback.push({ ...oralFeedback, id: 8 });
  const hidden = await relevance.GET(new Request('https://classio.test/api/teacher-relevance-feedback?studentId=student-1'));
  assert.equal((await hidden.json()).rows[0].context_key, oralFeedback.context_key);
  assert.equal((await relevance.POST(post({ exposureId: 'exposure-oral', action: 'undo' }))).status, 200);
  assert.equal(written.at(-1).value.action, 'undone');
  assert.equal(written.at(-2).value.active, false);
  rows.resource_exposures.push({ ...rows.resource_exposures.at(-1), exposure_id: 'foreign-oral', teacher_id: 'teacher-2' });
  assert.equal((await relevance.POST(post({ exposureId: 'foreign-oral', action: 'reject', reason: 'wrong_topic' }))).status, 404);

  const sample = { teacher_id: 'teacher-1', resource_kind: 'oral_presentation', resource_record_id: '19', created_at: new Date().toISOString() };
  rows.classio_teacher_topic_negative_samples = [sample, { ...sample, teacher_id: 'teacher-2' }];
  const negatives = await relevance.GET(new Request('https://classio.test/api/teacher-relevance-feedback?mode=topic-negative-samples&teacherId=teacher-2'));
  assert.equal(negatives.status, 200);
  assert.deepEqual((await negatives.json()).rows, [sample], 'the authenticated teacher scopes the sample read');
  console.log('Quality feedback route fixtures passed.');
}
void main();
