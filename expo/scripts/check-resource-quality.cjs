const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/server/resource-quality.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const moduleRef = { exports: {} };
new Function('module', 'exports', 'require', compiled)(moduleRef, moduleRef.exports, (name) => {
  if (name !== './answer-key' && name !== '../lib/exam-generation-rules') throw new Error(`Unexpected fixture import: ${name}`);
  const source = fs.readFileSync(path.join(__dirname, `../src/${name === './answer-key' ? 'server/answer-key.ts' : 'lib/exam-generation-rules.ts'}`), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const loaded = { exports: {} };
  new Function('module', 'exports', code)(loaded, loaded.exports);
  return loaded.exports;
});
const { worksheetQualityIssues, examQualityIssues, programQualityIssues } = moduleRef.exports;

const worksheet = { worksheet_type: 'reading_comprehension', reading_passage: 'A short passage.', questions: ['Why?', 'How?'], answer_key: '1. Because of the weather.' };
assert.match(worksheetQualityIssues(worksheet).join(' '), /one answer per item/);
worksheet.answer_key = '1. Because of the weather.\n2. By walking.';
assert.deepEqual(worksheetQualityIssues(worksheet), []);
worksheet.reading_passage = '';
assert.match(worksheetQualityIssues(worksheet).join(' '), /reading_passage/);
const choice = { worksheet_type: 'multiple_choice', multiple_choice_items: [{ stem: 'Choose.', options: ['como', 'comí', 'comía'], answer: 'comía' }], answer_key: 'comí' };
assert.match(worksheetQualityIssues(choice).join(' '), /answer and key disagree/);
choice.answer_key = 'comía';
assert.deepEqual(worksheetQualityIssues(choice), []);
choice.multiple_choice_items[0].answer = 'comaba';
assert.match(worksheetQualityIssues(choice).join(' '), /answer is not an option/);
const correction = { worksheet_type: 'error_correction', questions: ['Yo comía.', 'Ella comen.', 'Tú comiste.'], answer_key: 'Yo comía.\nElla come.\nTú comías.' };
assert.match(worksheetQualityIssues(correction).join(' '), /no correction/);

const exam = { sections: [{ type: 'table_interpretation', questions: ['1', '2', '3', '4', '5'], table_data: { columns: ['Year'], rows: [['2025']] } }] };
assert.match(examQualityIssues(exam, 'medium').join(' '), /2 columns and 2 rows/);
exam.sections[0].table_data = { columns: ['Year', 'Count'], rows: [['2025', '4'], ['2026', '5']] };
assert.deepEqual(examQualityIssues(exam, 'medium'), []);
assert.match(examQualityIssues(exam, 'medium', ['multiple_choice']).join(' '), /must use multiple_choice/);
assert.match(examQualityIssues(exam, 'medium', ['table_interpretation']).join(' '), /one nonempty answer per question/);
exam.sections[0].answers = ['A', 'B', 'C', 'D', 'E'];
assert.deepEqual(examQualityIssues(exam, 'medium', ['table_interpretation']), []);

const vocabularySection = {
  type: 'vocabulary',
  questions: [{ word: 'communal', task: 'Give a synonym.' }, 'Define perspective.', { stem: 'Use remote in a sentence.' }, { word: 'volunteer', task: 'Define the verb.' }],
  answers: ['shared', 'a point of view', 'We visited a remote village.', 'Offer to help.'],
};
const vocabularyExam = { sections: [vocabularySection] };
assert.deepEqual(examQualityIssues(vocabularyExam, 'short', ['vocabulary']), []);
vocabularySection.questions[0] = { word: ' ', task: '', answer: 'shared' };
assert.match(examQualityIssues(vocabularyExam, 'short', ['vocabulary']).join(' '), /visible prompt for every question/);

const program = { units: [{ title: 'Unit 1', topics: [{ title: 'Topic 1', student_summary: 'We will practice.' }] }] };
assert.match(programQualityIssues(program, 2, 2).join(' '), /2 units/);
assert.deepEqual(programQualityIssues(program, 1, 1), []);
process.stdout.write('Resource quality fixtures passed.\n');
