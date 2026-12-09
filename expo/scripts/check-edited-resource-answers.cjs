const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function compile(file, imports = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function('module', 'exports', 'require', code)(module, module.exports, (name) => imports[name] || {});
  return module.exports;
}

const normalization = compile('../src/services/student-practice-answer-normalization.ts');
const practice = compile('../src/services/student-practice.ts', {
  '@/services/student-practice-answer-normalization': normalization,
  '@/services/student-practice-progress': { practiceSessionScorePct: (correct, total) => Math.round(correct / total * 100) },
  '@/services/public-data': { extractResourceImageUrl: () => '' },
});

const worksheet = practice.materialFromAssignment({
  id: 31, assignment_type: 'worksheet', source_record_id: 7,
  content_snapshot: { worksheet_json: { worksheet_type: 'multiple_choice', multiple_choice_items: [{ stem: 'Choose', options: ['A) old', 'B) new'], answer: 'A' }], answer_key: '1. B' } },
});
assert.equal(worksheet.questions[0].answer, 'B) new', 'edited worksheet answer key must override stale inline answers');
assert.equal(practice.gradePractice(worksheet, { 0: 'B) new' }).score, 100);

const exam = practice.materialFromAssignment({
  id: 32, assignment_type: 'exam', source_record_id: 8,
  content_snapshot: { exam_data: { sections: [{ type: 'true_false', questions: [{ text: 'Statement', answer: 'F' }], answers: ['F'] }] }, answer_key: { sections: [{ answers: ['V'] }] } },
});
assert.equal(exam.questions[0].answer, 'V', 'edited exam key must override stale section and question answers');
assert.equal(practice.gradePractice(exam, { 0: 'Verdadero' }).score, 100);

const assignedExam = practice.materialFromAssignment({
  id: 33, assignment_type: 'exam', source_record_id: 9,
  content_snapshot: { exam_data: { sections: [
    { type: 'true_false', questions: [{ text: 'El verbo expresa una costumbre.' }], answers: ['V'] },
    { type: 'multiple_choice', questions: [{ question: '¿Qué forma expresa un hábito?', options: ['iba', 'fui', 'iré'] }], answers: ['iba'] },
    { type: 'fill_in_blank', questions: [{ sentence: 'Antes yo ___ al colegio.' }], answers: ['iba'] },
  ] } },
});
assert.deepEqual(assignedExam.questions.map((item) => item.prompt), [
  'El verbo expresa una costumbre.', '¿Qué forma expresa un hábito?', 'Antes yo ___ al colegio.',
]);
assert.equal(practice.hasUsablePracticeQuestions(assignedExam), true);
assert.equal(practice.hasUsablePracticeQuestions(practice.materialFromAssignment({ assignment_type: 'exam', content_snapshot: { exam_data: { sections: [{ type: 'multiple_choice', questions: [{ options: ['A', 'B'] }] }] } } })), false);

const closeChoices = ['terminas', 'termines', 'terminarás', 'terminaras', 'terminarás'];
const closeChoiceExam = practice.materialFromAssignment({
  assignment_type: 'exam',
  content_snapshot: { exam_data: { sections: [{
    type: 'multiple_choice',
    questions: [{ stem: '¿Qué harás en cuanto ___ la universidad?', options: closeChoices }],
    answers: ['C'],
  }] } },
});
assert.equal(closeChoiceExam.questions[0].answer, 'terminarás');
assert.equal(normalization.choiceOptionIndex('terminarás', closeChoices), 2);
assert.equal(normalization.choiceOptionIndex('terminaras', closeChoices), 3);
assert.equal(practice.gradePractice(closeChoiceExam, { 0: 'terminarás' }).score, 100);
assert.equal(practice.gradePractice(closeChoiceExam, { 0: 'terminaras' }).score, 0);
const savedExam = practice.materialFromSession({ exercise_data: practice.exerciseDataForMaterial(closeChoiceExam) });
assert.equal(practice.gradePractice(savedExam, { 0: 'terminarás' }).score, 100);

const numericWorksheet = practice.materialFromAssignment({
  assignment_type: 'worksheet',
  content_snapshot: { worksheet_json: {
    worksheet_type: 'multiple_choice',
    multiple_choice_items: [{ stem: 'Select the value', options: ['5', '2.5', '2', '4'] }],
    answer_key: '2.5',
  } },
});
assert.equal(numericWorksheet.questions[0].answer, '2.5');
assert.equal(practice.gradePractice(numericWorksheet, { 0: '2.5' }).score, 100);
assert.equal(practice.gradePractice(numericWorksheet, { 0: '2' }).score, 0);

const matching = practice.materialFromAssignment({
  assignment_type: 'exam',
  content_snapshot: { exam_data: { sections: [{
    type: 'matching',
    questions: [
      { left: 'Future', right: 'terminarás' },
      { left: 'Imperfect subjunctive', right: 'terminaras' },
      { left: 'Two', right: '2' },
      { left: 'Half', right: '1/2' },
    ],
    answers: ['A', 'B', '2', 'Option 4'],
  }] } },
});
assert.deepEqual(matching.questions.map((question) => question.answer), ['terminarás', 'terminaras', '2', '1/2']);
const matches = { 0: 'terminarás', 1: 'terminaras', 2: '2', 3: '1/2' };
assert.equal(practice.gradePractice(matching, matches).score, 100);
assert.equal(practice.gradePractice(matching, { ...matches, 0: 'terminaras' }).score, 75);
const savedMatching = practice.materialFromSession({ exercise_data: practice.exerciseDataForMaterial(matching) });
assert.equal(practice.gradePractice(savedMatching, matches).score, 100);

console.log('Edited resource answer precedence, choice identity, and rescoring: OK');
