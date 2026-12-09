const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function load(relativePath, aliases = {}) {
  const source = fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function('module', 'exports', 'require', compiled)(module, module.exports, (name) => aliases[name] || require(name));
  return module.exports;
}

const subjects = load('src/lib/subjects.ts');
const recommendations = load('src/services/student-smart-plan-recommendations.ts', { '@/lib/subjects': subjects });
const semantic = load('src/services/student-recommendation-semantic.ts');
const missions = load('src/services/student-smart-plan-missions.ts', {
  '@/lib/subjects': subjects,
  '@/services/student-smart-plan-recommendations': recommendations,
  '@/services/student-recommendation-ranking': { scoreStudentRecommendationCandidates: (rows) => rows.map((resource) => ({ resource })) },
  '@/services/student-recommendation-safety': { buildStudentRecommendationEligibility: () => () => true },
  '@/services/student-recommendation-semantic': semantic,
});
const exclusions = load('src/services/student-recommendation-exclusions.ts');
const resources = [
  { id: '11', kind: 'worksheet', subject: 'Spanish', title: 'Ordering at a restaurant', topic: 'Ordering at a restaurant', description: '' },
  { id: '12', kind: 'exam', subject: 'Spanish', title: 'Restaurant exam', topic: 'Ordering at a restaurant', description: '' },
  { id: '13', kind: 'worksheet', subject: 'Spanish', title: 'Restaurant vocabulary', topic: 'Food vocabulary', description: 'Ordering at a restaurant' },
];
const selected = missions.smartPlanMissionResources(resources, 'spanish', { title: 'Ordering at a Restaurant' }, 'general_practice');
assert.deepEqual(selected.map((row) => row.id), ['11', '12']);
assert.deepEqual(missions.smartPlanMissionResources([
  { id: '21', kind: 'worksheet', subject: 'English', title: 'Shopping for Food', topic: 'Shopping for Food', description: '' },
], 'english', { title: 'Topic 4: Shopping for Food', detail: 'Learn to ask for food items when you go shopping.' }, 'general_practice').map((row) => row.id), ['21']);
assert.ok(missions.missionTopicFit({ title: 'Tema 1: Ordering at a Restaurant' }, resources[0]) >= 0.6);
assert.ok(missions.missionTopicFit({ title: 'Tema 1: Ordering at a Restaurant' }, resources[2]) < 0.6);
const workspace = {
  assignments: [{ id: 71, assignment_type: 'worksheet', source_record_id: 11, status: 'assigned' }],
  sessions: [{ source_type: 'worksheet', source_id: 71, status: 'completed', score_pct: 85 }, { source_type: 'exam', source_id: 12, status: 'completed', score_pct: 60 }],
};
assert.ok(exclusions.recommendationExcludedIds(workspace).has('worksheet:11'));
assert.ok(exclusions.recommendationExcludedIds(workspace).has('exam:12'));
const passed = missions.passedMissionResourceIds(workspace);
assert.ok(passed.has('worksheet:11'));
assert.ok(!passed.has('exam:12'));
assert.equal(missions.smartPlanMissionComplete(selected, passed), false);
workspace.sessions[1].score_pct = 72;
assert.equal(missions.smartPlanMissionComplete(selected, missions.passedMissionResourceIds(workspace)), true);
assert.equal(missions.smartPlanMissionComplete([], passed), false);
const oralWorkspace = { assignments: [{ id: 91, assignment_type: 'oral_presentation', source_record_id: 501, title: 'Shopping for Food conversation', topic: 'Shopping for Food', subject_key: 'english', status: 'submitted', score_pct: null }], sessions: [] };
const oralMission = missions.smartPlanMissionResources([], 'english', { title: 'Topic 4: Shopping for Food' }, 'improve_speaking', oralWorkspace);
assert.equal(oralMission.length, 1);
assert.deepEqual(missions.smartPlanMissionResources([], 'english', { title: 'Topic 4: Shopping for Food' }, 'general_practice', oralWorkspace), []);
assert.equal(oralMission[0].kind, 'oral_presentation');
assert.equal(oralMission[0].raw.assignmentId, '91');
assert.equal(missions.smartPlanMissionComplete(oralMission, missions.passedMissionResourceIds(oralWorkspace)), false);
oralWorkspace.assignments[0].status = 'graded'; oralWorkspace.assignments[0].score_pct = 82;
assert.equal(missions.smartPlanMissionComplete(oralMission, missions.passedMissionResourceIds(oralWorkspace)), true);
assert.deepEqual(missions.smartPlanMissionResources([{ id: '501', kind: 'oral_presentation', title: 'Shopping for Food', topic: 'Shopping for Food', subject: 'English' }], 'english', { title: 'Shopping for Food' }, 'improve_speaking').map((row) => row.kind), []);
console.log('Student mission and completed-resource fixtures passed.');

const { speakingAssignmentsByTopic } = load('src/services/student-assigned-topics.ts', {
  '@/lib/subjects': subjects,
  '@/services/student-recommendation-semantic': semantic,
});
const lessonTopic = { id: 101, assignment_type: 'lesson_plan_topic', teacher_id: 'teacher', subject_key: 'spanish', topic: 'Ordering at a restaurant', title: 'Restaurant dialogue', status: 'assigned' };
const speaking = { id: 201, assignment_type: 'oral_presentation', teacher_id: 'teacher', subject_key: 'spanish', topic: 'Ordering at a Restaurant!', title: 'Role-play with the waiter', status: 'assigned' };
const byTopic = speakingAssignmentsByTopic([
  { ...lessonTopic, id: 102, teacher_id: 'another-teacher' },
  lessonTopic,
  { ...lessonTopic, id: 103, topic: 'Travel plans', title: 'Travel plans', learning_program_topic_id: 42, learning_program_assignment_id: 10 },
  speaking,
  { ...speaking, id: 202, learning_program_topic_id: 42, learning_program_assignment_id: 10 },
  { ...speaking, id: 203, subject_key: 'english' },
  { ...speaking, id: 204, status: 'archived' },
  { ...speaking, id: 205, topic: 'Ordering at a restaurant in Spanish' },
  { ...speaking, id: 206, topic: 'Multiplication', title: 'Times tables' },
]);
assert.deepEqual([...byTopic].map(([id, rows]) => [id, rows.map((row) => row.id)]), [
  ['101', [201, 205]],
  ['103', [202]],
]);
console.log('Speaking assignments are grouped under their matching lesson topics.');
