const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function load(file, aliases = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src/lib', file), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const fixtureModule = { exports: {} };
  new Function('module', 'exports', 'require', compiled)(fixtureModule, fixtureModule.exports, (name) => aliases[name] || require(name));
  return fixtureModule.exports;
}

const { resourceCreationHref } = load('resource-creation.ts', {
  '@/lib/learner-stages': load('learner-stages.ts'),
  '@/lib/subjects': load('subjects.ts'),
});

const filters = { subject: 'Español', stage: 'Adults', level: 'a2', topic: '  pretérito perfecto  ' };
for (const tool of ['plan', 'worksheet', 'exam', 'program']) {
  const { pathname, params } = resourceCreationHref(tool, filters);
  assert.equal(pathname, '/smart-tools');
  assert.equal(params.tool, tool);
  assert.equal(params.subject, 'Spanish');
  assert.equal(params.stage, 'adult_stage');
  assert.equal(params.level, 'A2');
  assert.equal(params.topic, 'pretérito perfecto');
}
assert.equal(resourceCreationHref('program', filters).params.notes, 'pretérito perfecto');
assert.equal(resourceCreationHref('plan', { ...filters, subtype: 'review_topic' }).params.lessonPurpose, 'review_topic');
assert.equal(resourceCreationHref('worksheet', { ...filters, subtype: 'matching' }).params.worksheetType, 'matching');

const objective = 'Describe recent experiences using the present perfect.';
const followUp = { ...filters, objective, subtype: 'picture_description' };
assert.deepEqual(resourceCreationHref('oral_presentation', followUp), {
  pathname: '/oral-presentations',
  params: {
    subject: 'Spanish', customSubject: undefined, topic: 'pretérito perfecto', stage: 'adult_stage', level: 'A2',
    objective, oralExerciseType: 'picture_description',
  },
});
assert.equal(resourceCreationHref('worksheet', followUp).params.notes, objective);
assert.equal(resourceCreationHref('exam', followUp).params.notes, objective);

const custom = resourceCreationHref('worksheet', { subject: 'Other', customSubject: 'Astronomy', level: 'Beginner Band' }).params;
assert.equal(custom.subject, 'Other');
assert.equal(custom.customSubject, 'Astronomy');
assert.equal(custom.level, 'beginner_band');
const defaults = resourceCreationHref('plan', { stage: 'All stages', level: 'All levels' }).params;
assert.equal(defaults.subject, undefined);
assert.equal(defaults.stage, undefined);
assert.equal(defaults.level, undefined);
assert.equal(defaults.topic, '');
console.log('Resource generator routes and context prefills passed.');
