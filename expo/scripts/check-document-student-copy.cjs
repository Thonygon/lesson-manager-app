const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/services/document-exports.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const loaded = { exports: {} };
const platform = { OS: 'web' };
const files = new Map();
const shared = [];
let sharingAvailable = true;
let sharingError;
class Directory {
  constructor(root, name) { this.uri = `${root}/${name}`; }
  create() {}
  delete() {
    for (const uri of files.keys()) {
      if (uri.startsWith(`${this.uri}/`)) files.delete(uri);
    }
  }
}
class File {
  constructor(directory, filename) { this.uri = `${directory.uri}/${filename}`; }
  write(bytes) { files.set(this.uri, Buffer.from(bytes)); }
}
new Function('module', 'exports', 'require', compiled)(loaded, loaded.exports, (name) => {
  if (name === 'react-native') return { Platform: platform };
  if (name === 'expo-crypto') return { randomUUID: require('node:crypto').randomUUID };
  if (name === 'expo-file-system') return { Directory, File, Paths: { cache: 'file:///cache' } };
  if (name === 'expo-sharing') return {
    isAvailableAsync: async () => sharingAvailable,
    shareAsync: async (uri, options) => {
      if (sharingError) throw sharingError;
      shared.push({ uri, options, bytes: files.get(uri) });
    },
  };
  if (name === '@/lib/hosting-api-url') return { hostingApiUrl: (path) => `https://app.masterclassio.com${path}` };
  if (name === '@/services/branding') return { getBrandingSettings: async () => { throw new Error('Use default branding'); } };
  if (name === '@/services/document-export-events') return { recordedDocumentExport: (_format, _kind, _variant, prepare) => prepare() };
  if (name === '@/lib/exam-generation-rules') return require('../src/lib/exam-generation-rules.ts');
  if (name === '@/lib/subjects') return { canonicalSubjectKey: (value) => value };
  if (name === '@/lib/learner-stages') return { canonicalLearnerStageKey: (value) => value };
  if (name === '@/lib/lesson-purpose') return { lessonPurposeKey: (value) => value };
  if (name === '@/lib/supabase') return { requireSupabase() { throw new Error('Not needed by this fixture'); } };
  if (name === './source-document-labels.json') return require('../src/services/source-document-labels.json');
  if (name === './word-search-grid') {
    const source = fs.readFileSync(path.join(__dirname, '../src/services/word-search-grid.ts'), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const loadedGrid = { exports: {} };
    new Function('module', 'exports', compiled)(loadedGrid, loadedGrid.exports);
    return loadedGrid.exports;
  }
  return require(name);
});

const exam = {
  title: 'Science exam',
  exam_data: {
    sections: [{ title: 'Matter', questions: [{ id: 1, prompt: 'Name a solid.', correct_answer: 'Frozen water', is_correct: true, explanation: 'It holds its shape.', teacher_feedback: 'Accept snow.', marking_guide: 'One mark.', options: ['A solid', 'A gas'] }] }],
    answer_key: [{ id: 1, answer: 'Frozen water', rationale: 'It holds its shape.' }],
  },
  answer_key: { sections: [{ answers: ['Frozen water'] }] },
};
const student = JSON.stringify(loaded.exports.resourceSections(exam, 'student'));
const teacher = JSON.stringify(loaded.exports.resourceSections(exam, 'teacher'));
const keyOnly = JSON.stringify(loaded.exports.resourceSections(exam, 'answers'));
for (const answer of ['Frozen water', 'It holds its shape.', 'Accept snow.', 'One mark.']) {
  assert.ok(!student.includes(answer), `Student document exposed ${answer}`);
  assert.ok(teacher.includes(answer), `Teacher document lost ${answer}`);
}
assert.ok(student.includes('Name a solid.'));
assert.ok(student.includes('A gas'));
assert.ok(!student.includes('Is Correct'));
const labelledExam = loaded.exports.resourceSections({ exam_data: { sections: [{ type: 'multiple_choice', questions: [{ prompt: 'Choose one.', options: ['a) alegre', '(B) tranquilo', 'C. enfadado'] }] }] } }, 'student');
assert.deepEqual(labelledExam[0].lines.filter((line) => /^\s+[A-C]\)/.test(line)), ['   A) alegre', '   B) tranquilo', '   C) enfadado']);
assert.ok(keyOnly.includes('Frozen water'));
assert.ok(!keyOnly.includes('Name a solid.'));
assert.ok(teacher.includes('Matter'));

const legacy = {
  exam_data: { instructions: 'Show your work.', sections: [{ type: 'multiple_choice', title: 'Vocabulary', questions: [{ stem: 'Choose the word.', options: ['A', 'B'] }] }] },
  answer_key: { sections: [{ title: 'Vocabulary', answers: ['B'] }] },
};
const legacyStudent = JSON.stringify(loaded.exports.resourceSections(legacy, 'student'));
const legacyTeacher = JSON.stringify(loaded.exports.resourceSections(legacy, 'teacher'));
const legacyAnswers = JSON.stringify(loaded.exports.resourceSections(legacy, 'answers'));
assert.ok(legacyStudent.includes('Choose the word.'));
assert.ok(!legacyStudent.includes('Answer key'));
assert.ok(legacyTeacher.includes('Answer key'));
assert.ok(legacyAnswers.includes('1. B'));
assert.ok(!legacyAnswers.includes('Choose the word.'));
const oralImage = 'data:image/png;base64,AAAA';
for (const exerciseType of ['monologue', 'picture_description', 'read_aloud', 'role_play']) {
  const pictureDescription = exerciseType === 'picture_description';
  const oral = { oral_data: {
    exercise_type: exerciseType,
    student_instructions: 'Record your response.',
    stimulus: 'Exercise source material.',
    expected_response: 'Teacher model response.',
    success_criteria: ['Teacher criteria.'],
    rubric: [{ label: 'Teacher rubric item.', max_score: 4 }],
    teacher_notes: 'Internal teacher notes.',
    max_duration_seconds: 180,
    ...(pictureDescription ? { picture: { image_data_url: oralImage } } : {}),
  } };
  const student = loaded.exports.resourceSections(oral, 'student');
  const studentLines = student.flatMap((section) => section.lines);
  assert.ok(studentLines.includes('Record your response.'));
  assert.equal(studentLines.includes('Exercise source material.'), !pictureDescription);
  assert.deepEqual(student.flatMap((section) => section.visuals || []), pictureDescription ? [oralImage] : []);
  assert.ok(studentLines.every((line) => !line.includes('Teacher') && !line.includes('Internal')));
  const teacher = loaded.exports.resourceSections(oral, 'teacher').flatMap((section) => section.lines);
  assert.ok(teacher.includes('Exercise source material.'));
  assert.ok(teacher.includes('Teacher model response.'));
  assert.ok(teacher.includes('Teacher criteria.'));
  assert.ok(teacher.includes('Teacher rubric item.: 4'));
}

const vocabularyExam = { exam_data: { sections: [{
  type: 'vocabulary',
  title: 'Vocabulary',
  instructions: 'Complete each item.',
  questions: [{ word: 'communal', task: 'Give a synonym.' }, 'Define perspective.', { stem: 'Use remote in a sentence.' }],
  answers: ['shared', 'a point of view', 'We visited a remote village.'],
}] } };
const vocabularyStudent = loaded.exports.resourceSections(vocabularyExam, 'student')[0];
assert.ok(vocabularyStudent.lines.includes('1. communal: Give a synonym.'));
assert.ok(vocabularyStudent.lines.includes('2. Define perspective.'));
assert.ok(vocabularyStudent.lines.includes('3. Use remote in a sentence.'));
assert.ok(!vocabularyStudent.lines.some((line) => line.includes('shared')));
const vocabularyAnswers = [
  '1. communal: Give a synonym. — shared',
  '2. Define perspective. — a point of view',
  '3. Use remote in a sentence. — We visited a remote village.',
];
assert.deepEqual(loaded.exports.resourceSections(vocabularyExam, 'answers')[0].lines, vocabularyAnswers);
assert.deepEqual(loaded.exports.resourceSections(vocabularyExam, 'teacher').at(-1).lines, vocabularyAnswers);

const editorSource = fs.readFileSync(path.join(__dirname, '../src/components/resource-editor.tsx'), 'utf8');
const editorCode = ts.transpileModule(editorSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const editor = { exports: {} };
const editorStates = [];
let stateIndex = 0;
new Function('module', 'exports', 'require', editorCode)(editor, editor.exports, (name) => {
  if (name === 'react/jsx-runtime') return require(name);
  if (name === 'react') return {
    useMemo: (compute) => compute(),
    useState: (initial) => {
      const index = stateIndex++;
      if (!(index in editorStates)) editorStates[index] = typeof initial === 'function' ? initial() : initial;
      return [editorStates[index], (next) => { editorStates[index] = next; }];
    },
  };
  if (name === 'react-native') return { StyleSheet: { create: (value) => value }, Text: 'Text', View: 'View' };
  if (name === '@/components/ui') return { Button: 'Button', Disclosure: 'Disclosure', Field: 'Field' };
  if (name === '@/providers/app-preferences') return { useAppPreferences: () => ({ language: 'en', t: (key) => key }) };
  if (name === '@/theme') return { colors: {} };
  throw new Error(`Unexpected editor dependency: ${name}`);
});
let editedVocabulary;
const renderEditor = () => {
  stateIndex = 0;
  return editor.exports.ResourceEditor({ document: vocabularyExam, examMode: true, onApply: (value) => { editedVocabulary = value; } });
};
function editorNode(tree, type, value) {
  if (Array.isArray(tree)) return tree.map((node) => editorNode(node, type, value)).find(Boolean);
  if (!tree?.props) return undefined;
  if (tree.type === type && (value === undefined || tree.props.value === value)) return tree;
  return editorNode(tree.props.children, type, value);
}
editorNode(renderEditor(), 'Field', 'communal').props.onChangeText('collective');
editorNode(renderEditor(), 'Field', 'Give a synonym.').props.onChangeText('Provide a synonym.');
editorNode(renderEditor(), 'Button').props.onPress();
assert.deepEqual(editedVocabulary.exam_data.sections[0].questions[0], { word: 'collective', task: 'Provide a synonym.' });
assert.equal(vocabularyExam.exam_data.sections[0].questions[0].word, 'communal');
assert.equal(loaded.exports.resourceSections(editedVocabulary, 'answers')[0].lines[0], '1. collective: Provide a synonym. — shared');

const responseSpace = loaded.exports.resourceSections({ exam_data: { duration_minutes: 45, sections: [{ type: 'short_answer', title: 'Short response', questions: ['Explain the result.'] }, { type: 'writing_prompt', title: 'Writing', questions: ['Write a paragraph.'] }, { type: 'fill_in_blank', title: 'Complete', questions: ['The result is ___.'] }] } }, 'student');
assert.equal(responseSpace[0].lines.filter((line) => line === '_'.repeat(50)).length, 2);
assert.equal(responseSpace[1].lines.filter((line) => line === '_'.repeat(50)).length, 5);
assert.ok(responseSpace[2].lines.includes('1. The result is ______________.'));
const transformation = { exam_data: { sections: [{ type: 'sentence_transformation', title: 'Transformación de Oraciones', questions: [
  { original: 'Usted es de México.', prompt: 'Haz una pregunta cerrada.' },
  { original: 'Ellos tienen treinta años.', prompt: 'Haz una pregunta abierta.' },
] }] } };
for (const variant of ['student', 'teacher']) {
  const lines = loaded.exports.resourceSections(transformation, variant, 'es')[0].lines;
  assert.ok(lines.includes('1. Usted es de México. — Haz una pregunta cerrada.'));
  assert.ok(lines.includes('2. Ellos tienen treinta años. — Haz una pregunta abierta.'));
}

const worksheet = { worksheet_json: { title: 'Practice', sections: [{ questions: [{ prompt: 'Write a greeting.', is_correct: true, feedback: 'Teacher hint' }] }], answer_key: 'Hello' } };
const worksheetStudent = JSON.stringify(loaded.exports.resourceSections(worksheet, 'student'));
const worksheetTeacher = JSON.stringify(loaded.exports.resourceSections(worksheet, 'teacher'));
assert.ok(worksheetStudent.includes('Write a greeting.'));
assert.ok(!worksheetStudent.includes('Teacher hint'));
assert.ok(!worksheetStudent.includes('Is Correct'));
assert.ok(!worksheetStudent.includes('Hello'));
assert.ok(worksheetTeacher.includes('Hello'));
const labelledWorksheet = loaded.exports.resourceSections({ worksheet_json: { worksheet_type: 'multiple_choice', multiple_choice_items: [{ prompt: 'Choose one.', options: ['A) red', 'b. blue'] }] } }, 'student');
assert.deepEqual(labelledWorksheet[0].lines.filter((line) => /^\s+[A-B]\)/.test(line)), ['   A) red', '   B) blue']);
const matching = { worksheet_json: { worksheet_type: 'matching', instructions: 'Connect each pair.', matching_pairs: [{ left: 'Hola', right: 'Hello' }, { left: 'Adiós', right: 'Goodbye' }], answer_key: '1. Hola → Hello\n2. Adiós → Goodbye' } };
const matchingStudent = loaded.exports.resourceSections(matching, 'student');
const matchingTeacher = loaded.exports.resourceSections(matching, 'teacher');
assert.ok(matchingStudent.some((section) => section.table?.some((row) => row.includes('a) Goodbye'))));
assert.ok(!JSON.stringify(matchingStudent).includes('Hola → Hello'));
assert.ok(JSON.stringify(matchingTeacher).includes('Hola → Hello'));
assert.deepEqual(matchingStudent.find((section) => section.heading === 'Match the items').table[0], ['1. Hola', '[   ]', 'a) Goodbye']);
const prelabelledMatching = loaded.exports.resourceSections({ worksheet_json: { worksheet_type: 'matching', matching_pairs: [{ left: '1. 1) Ir al parque', right: 'A. (A) Go to the park' }, { left: '2. Leer', right: 'B) Read' }] } }, 'student');
assert.deepEqual(prelabelledMatching.find((section) => section.heading === 'Match the items').table, [
  ['1. Ir al parque', '[   ]', 'a) Read'],
  ['2. Leer', '[   ]', 'b) Go to the park'],
]);
const mappedMatching = loaded.exports.resourceSections({ worksheet_json: { worksheet_type: 'matching', matching_pairs: [{ left: { Cat: 'Gato' }, right: { value: 'Animal' } }, { left: '{"key":"Dog"}', right: { value: 'Pet' } }] } }, 'student');
assert.deepEqual(mappedMatching.find((section) => section.heading === 'Match the items').table[0], ['1. Cat', '[   ]', 'a) Pet']);
const mappedExam = loaded.exports.resourceSections({ exam_data: { sections: [{ type: 'matching', title: 'Match', questions: [{ left: { key: 'A' }, right: { value: 'One' } }, { left: { key: 'B' }, right: { value: 'Two' } }] }] } }, 'student');
assert.deepEqual(mappedExam.find((section) => section.heading === 'Match').table[0], ['1. A', '[   ]', 'a) Two']);
const prelabelledExam = loaded.exports.resourceSections({ exam_data: { sections: [{ type: 'matching', title: 'Match', questions: [{ left: '1. Apple', right: 'A) Manzana' }, { left: '2) Pear', right: '(B) Pera' }] }] } }, 'student');
assert.deepEqual(prelabelledExam.find((section) => section.heading === 'Match').table, [
  ['1. Apple', '[   ]', 'a) Pera'],
  ['2. Pear', '[   ]', 'b) Manzana'],
]);
const directExam = loaded.exports.resourceSections({ sections: [{ type: 'matching', title: 'Direct exam', questions: [{ left: { key: 'A' }, right: { value: 'One' } }] }] }, 'student');
assert.deepEqual(directExam.find((section) => section.heading === 'Direct exam').table[0], ['1. A', '[   ]', 'a) One']);
const trueFalse = loaded.exports.resourceSections({ worksheet_json: { worksheet_type: 'true_false', source_text: 'Water can freeze.', true_false_statements: ['Water can become ice.'], answer_key: '1. True' } }, 'student');
assert.deepEqual(trueFalse.find((section) => section.heading === 'Questions').table[0], ['1. Water can become ice.', '[ ] T  [ ] F']);
const dialogue = loaded.exports.resourceSections({ worksheet_json: { worksheet_type: 'reading_comprehension', reading_passage: 'Ana: Hello.\nBen: Welcome.', text_kind: 'dialogue', text_blocks: [{ type: 'turn', speaker: 'Ana', text: 'Hello.' }, { type: 'turn', speaker: 'Ben', text: 'Welcome.' }], questions: ['Who speaks first?'], answer_key: 'Ana' } }, 'student');
assert.deepEqual(dialogue.find((section) => section.heading === 'Reading passage').lines, ['Ana: Hello.', 'Ben: Welcome.']);
const email = loaded.exports.resourceSections({ worksheet_json: { worksheet_type: 'reading_comprehension', reading_passage: 'From: Ana\nTo: Ben\nSubject: Our trip\n\nHello Ben,\n\nWe will travel next week.', text_kind: 'email', questions: ['When?'] } }, 'student');
assert.deepEqual(email.find((section) => section.heading === 'Reading passage').sourceStyles, ['header', 'header', 'header', 'body', 'body']);
const titledPassage = loaded.exports.resourceSections({ worksheet_json: { worksheet_type: 'reading_comprehension', text_title: 'A short story', reading_passage: 'Maya visited the city.\nShe learned something new.', questions: ['What did Maya learn?'] } }, 'student');
assert.deepEqual(titledPassage.find((section) => section.heading === 'Reading passage').sourceStyles, ['title', 'body', 'body']);
const wordSearch = loaded.exports.resourceSections({ worksheet_json: { worksheet_type: 'word_search_vocab', vocabulary_bank: ['CLASS', 'LEARN'], instructions: 'Find the words.' } }, 'student');
assert.ok(wordSearch.some((section) => section.heading === 'Word search' && section.lines.length >= 10));
assert.equal(wordSearch.find((section) => section.heading === 'Word search').grid.length, 10);
const art = `data:image/png;base64,${fs.readFileSync(path.join(__dirname, '../public/logo_classio_light.png')).toString('base64')}`;
const watermarkedSearch = loaded.exports.resourceSections({ worksheet_json: { worksheet_type: 'word_search_vocab', vocabulary_bank: ['CLASS'], visual_supports: [{ status: 'ready', image_data_url: art }, { status: 'failed', image_data_url: art }] } }, 'student');
assert.equal(watermarkedSearch.find((section) => section.grid).watermark, art);
assert.equal(watermarkedSearch.flatMap((section) => section.visuals || []).length, 0);
const examSearch = loaded.exports.resourceSections({ exam_data: { sections: [{ type: 'word_search', title: 'Find the words', vocabulary_bank: ['CLASS', 'LEARN'], visual_support: { status: 'ready', image_data_url: art } }] } }, 'student');
assert.equal(examSearch[0].grid.length, 10);
assert.equal(examSearch[0].watermark, art);
assert.ok(examSearch[0].lines.some((line) => line.includes('CLASS')));
assert.equal(loaded.exports.resourceSections({ exam_data: { sections: [{ type: 'word_search', grid: [['A', 'B'], ['C', 'D']] }] } }, 'student')[0].grid[1][1], 'D');
const illustratedWorksheet = loaded.exports.resourceSections({ worksheet_json: { worksheet_type: 'reading_comprehension', instructions: 'Look at the picture.', visual_supports: [{ status: 'ready', image_data_url: art }, { status: 'failed', image_data_url: art }] } }, 'student');
assert.deepEqual(illustratedWorksheet.flatMap((section) => section.visuals || []), [art]);
const illustratedExam = loaded.exports.resourceSections({ exam_data: { sections: [{ type: 'diagram_questions', title: 'Diagram', visual_support: { status: 'ready', image_data_url: art }, questions: ['Name the part.'] }] } }, 'student');
assert.deepEqual(illustratedExam[0].visuals, [art]);
const instructedExam = loaded.exports.resourceSections({ exam_data: { sections: [{ type: 'reading_comprehension', title: 'Reading', instructions: 'Read the anecdote first.', source_text: 'A journey to Seville.', visual_support: { status: 'ready', image_data_url: art }, questions: ['Where did Marco travel?'] }] } }, 'student');
assert.equal(instructedExam[0].visualAfterLines, 1);
assert.equal(instructedExam[0].lines[0], 'Read the anecdote first.');
assert.equal(instructedExam[0].lines[1], 'A journey to Seville.');
const imageOnlyExam = loaded.exports.resourceSections({ exam_data: { sections: [{ type: 'diagram_questions', title: 'Label the diagram', instructions: 'Study the image first.', visual_support: { status: 'ready', image_data_url: art }, questions: ['Name the labeled part.'] }] } }, 'student');
assert.equal(imageOnlyExam[0].visualAfterLines, 1);
assert.equal(imageOnlyExam[0].lines[0], 'Study the image first.');
const previousTz = process.env.TZ;
try {
  process.env.TZ = 'Europe/Istanbul';
  assert.equal(loaded.exports.localDocumentDate(new Date('2026-11-04T22:30:00Z')), '2026-11-05');
  process.env.TZ = 'America/New_York';
  assert.equal(loaded.exports.localDocumentDate(new Date('2026-11-05T01:00:00Z')), '2026-11-04');
} finally {
  if (previousTz === undefined) delete process.env.TZ;
  else process.env.TZ = previousTz;
}
assert.equal(loaded.exports.resourceSections({ exam_data: { sections: [{ type: 'diagram_questions', visual_support: { status: 'ready', image_data_url: art }, questions: ['Name the part.'] }] } }, 'answers').flatMap((section) => section.visuals || []).length, 0);
assert.equal(loaded.exports.resourceSections({ exam_data: { sections: [{ type: 'word_search', visual_support: { status: 'ready', image_data_url: art }, questions: ['Find CAT'] }] } }, 'student')[0].visuals, undefined);

const cvSections = loaded.exports.resourceSections({ full_name: 'Ada Teacher', role: 'teacher', email: 'ada@example.test', professional_summary: 'Experienced educator.', subjects: ['Spanish'], education: ['BA Education'] }, 'full', 'es');
assert.deepEqual(cvSections.map((section) => section.heading).filter(Boolean), ['Resumen profesional', 'Asignaturas', 'Formación']);
assert.ok(cvSections.some((section) => section.lines.includes('ada@example.test')));
const letterSections = loaded.exports.resourceSections({ cover_letter: 'Dear school,\n\nI teach Spanish.\n\nSincerely, Ada', target_employer: 'Colegio Norte' }, 'full', 'en');
assert.deepEqual(letterSections[0].lines, ['Dear school,', 'I teach Spanish.', 'Sincerely, Ada']);
process.stdout.write('Student document answer-exclusion fixture passed.\n');

async function checkNativeDocuments() {
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    const parsed = new URL(url);
    assert.equal(parsed.origin, 'https://app.masterclassio.com');
    return new Response(fs.readFileSync(path.join(__dirname, '../public', parsed.pathname)));
  };
  try {
    platform.OS = 'android';
    await loaded.exports.downloadResourcePdf('Science exam', exam, 'es', 'student');
    assert.match(shared[0].uri, /science-exam-student[.]pdf$/);
    assert.equal(shared[0].options.mimeType, 'application/pdf');
    assert.equal(shared[0].bytes.subarray(0, 5).toString(), '%PDF-');

    platform.OS = 'ios';
    await loaded.exports.downloadResourceDocx('Science exam', exam, 'tr', 'student');
    assert.match(shared[1].uri, /science-exam-student[.]docx$/);
    assert.equal(shared[1].options.UTI, 'org.openxmlformats.wordprocessingml.document');
    assert.equal(shared[1].bytes.readUInt32LE(0), 0x04034b50);
    assert.equal(files.size, 0, 'Export files should be removed after every share');

    sharingError = new Error('Sharing failed');
    await assert.rejects(loaded.exports.downloadResourceDocx('Science exam', exam), /Sharing failed/);
    assert.equal(files.size, 0, 'Failed shares should not leave documents in the cache');

    sharingAvailable = false;
    await assert.rejects(loaded.exports.downloadResourcePdf('Science exam', exam), /File sharing is unavailable/);
    assert.equal(files.size, 0);
  } finally {
    global.fetch = originalFetch;
  }
}
checkNativeDocuments().then(() => console.log('Native PDF and Word handoff fixtures passed.')).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
