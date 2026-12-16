import { hostingApiUrl } from '@/lib/hosting-api-url';
import { requireSupabase } from '@/lib/supabase';
import type { ClassioRecord } from '@/services/classio-data';
import { extractResourceImageUrl, type PublicResource } from '@/services/public-data';
import { invalidateStudentRecommendationFeedback } from '@/services/student-data';
import { aggregatePracticeProgress, practiceSessionScorePct } from '@/services/student-practice-progress';
import { canonicalTrueFalse, choiceOptionIndex, matchesExpandedModelAnswer, normalizePracticeAnswer } from '@/services/student-practice-answer-normalization';

export type WordSearchPlacement = { word: string; coords: [number, number][] };
export type PracticeQuestion = { prompt: string; options: string[]; answer: string; acceptedAnswers?: string[]; exerciseIndex: number; questionIndex: number; exerciseType: string; sectionTitle: string; instructions: string; sourceText: string; visualSupportUrl?: string; vocabularyBank?: string[]; grid?: string[][]; words?: string[]; placements?: WordSearchPlacement[] };
export type PracticeMaterial = { title: string; sourceType: 'worksheet' | 'exam'; sourceId: string; assignmentId?: string; teacherId?: string; learningProgramAssignmentId?: number; subject: string; topic: string; stage: string; level: string; raw: Record<string, unknown>; questions: PracticeQuestion[] };
export type PracticeResult = { sessionId: string; total: number; correct: number; score: number; xp: number; bestStreak: number; evaluatedCount: number; pendingCount: number; evaluationStatus: 'final' | 'pending_teacher' | 'unassessed'; answerEvaluations?: Record<string, { status: string; correct: boolean }> };
export type VideoPracticeInput = { id: string; watchEventId: string; assignmentId?: string; teacherId?: string; title: string; subject: string; topic: string; stage: string; level: string; url: string };

function record(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === 'string' && value.trim().startsWith('{')) { try { const parsed = JSON.parse(value); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}; } catch { return {}; } }
  return {};
}
function list(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }
function text(value: unknown) { return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''; }
const normalized = normalizePracticeAnswer;
function strictCorrection(value: unknown) { return text(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[—–]/g, '-').replace(/\s+/g, ' ').replace(/\s+([,;:.!?])/g, '$1').replace(/[.!?]+$/g, '').trim(); }
const STOP_WORDS = new Set(['a','an','the','is','are','was','were','be','been','being','it','its','to','of','in','on','at','for','and','or','but','by','as','with','from','that','this','also','very','than','not','no','do','does','did','has','have','had','will','can','could','would','should','may','might']);
function answerWords(value: unknown) { return new Set((normalized(value).match(/[a-z0-9]+/g) ?? []).filter((word) => !STOP_WORDS.has(word))); }
export function evaluateWritingPrompt(student: string, expected: string) {
  const studentNorm = normalized(student);
  if (!studentNorm) return { isCorrect: false, score: 0, feedbackKeys: ['writing_feedback_missing_response'] };
  const expectedWords = answerWords(expected);
  const studentWords = new Set((studentNorm.match(/[a-z0-9]+/g) ?? []).filter((word) => expectedWords.has(word)));
  const overlap = expectedWords.size ? studentWords.size / expectedWords.size : 0;
  const words = (student.match(/[\p{L}\p{N}_]+/gu) ?? []).length;
  const sentences = student.split(/[.!?]+/).filter((part) => part.trim()).length;
  const content = overlap >= 0.75 ? 0.6 : overlap >= 0.5 ? 0.45 : overlap >= 0.3 ? 0.3 : overlap > 0 ? 0.15 : 0;
  const development = words >= 45 || sentences >= 3 ? 0.25 : words >= 25 || sentences >= 2 ? 0.15 : words >= 10 ? 0.05 : 0;
  const structure = sentences >= 3 ? 0.15 : sentences >= 2 ? 0.1 : words >= 12 ? 0.05 : 0;
  const score = Math.round(Math.min(1, content + development + structure) * 100) / 100;
  return { isCorrect: score >= 0.6, score, feedbackKeys: [
    overlap >= 0.6 ? 'writing_feedback_content_strong' : overlap >= 0.3 ? 'writing_feedback_content_partial' : 'writing_feedback_content_missing',
    words >= 25 ? 'writing_feedback_length_good' : words >= 10 ? 'writing_feedback_length_ok' : 'writing_feedback_length_short',
    sentences >= 2 ? 'writing_feedback_structure_good' : 'writing_feedback_structure_needs',
  ] };
}
function displayAnswer(value: unknown) { if (Array.isArray(value)) return value.map(text).filter(Boolean).join(', '); const row = record(value); if (Object.keys(row).length) return text(row.text || row.answer || row.value || row.right || value); return text(value); }
function stableShuffle(values: string[], seed: string) { const result = [...new Set(values.filter(Boolean))]; let state = [...seed].reduce((hash, char) => ((hash << 5) - hash + char.charCodeAt(0)) | 0, 2166136261); const random = () => { state = Math.imul(state ^ (state >>> 15), 1 | state); state ^= state + Math.imul(state ^ (state >>> 7), 61 | state); return ((state ^ (state >>> 14)) >>> 0) / 4294967296; }; for (let index = result.length - 1; index > 0; index -= 1) { const swap = Math.floor(random() * (index + 1)); [result[index], result[swap]] = [result[swap], result[index]]; } return result; }
function normalizeWords(value: unknown) { const values = Array.isArray(value) ? value : text(value).split(','); return [...new Set(values.map((word) => text(word).replace(/^[\s\[\]"'\\]+|[\s\[\]"'\\]+$/g, '').replace(/\s+/g, '').toUpperCase()).filter(Boolean))]; }
function wordSearchWords(value: unknown): string[] {
  if (Array.isArray(value)) return [...new Set(value.flatMap((item) => wordSearchWords(item)))];
  if (value && typeof value === 'object') {
    const row = record(value);
    return wordSearchWords(row.found_words || row.found || row.words || []);
  }
  const raw = text(value);
  if (!raw) return [];
  if (raw.startsWith('[') || raw.startsWith('{') || raw.startsWith('"')) {
    try { const parsed = JSON.parse(raw); if (parsed !== raw) return wordSearchWords(parsed); } catch { /* fall through to legacy comma/newline parsing */ }
  }
  return normalizeWords(raw.split(/[,;|\n]/));
}
function firstNonEmptyList(...values: unknown[]) { return values.map(list).find((items) => items.length) ?? []; }
function generateWordSearch(input: string[], seed: string) {
  const words = normalizeWords(input).filter((word) => word.length <= 15).slice(0, 12); const size = Math.max(10, Math.min(15, Math.max(...words.map((word) => word.length), 8) + 2)); let state = [...seed].reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619), 2166136261) >>> 0; const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296); const grid = Array.from({ length: size }, () => Array.from({ length: size }, () => '')); const directions = [[0,1],[1,0],[1,1],[1,-1],[0,-1],[-1,0],[-1,-1],[-1,1]]; const placements: WordSearchPlacement[] = [];
  for (const word of words) { let placed = false; for (let attempt = 0; attempt < 220 && !placed; attempt += 1) { const [dr, dc] = directions[Math.floor(random() * directions.length)]; const row = Math.floor(random() * size); const col = Math.floor(random() * size); const endRow = row + dr * (word.length - 1); const endCol = col + dc * (word.length - 1); if (endRow < 0 || endRow >= size || endCol < 0 || endCol >= size) continue; const coords = [...word].map((_, index) => [row + dr * index, col + dc * index] as [number, number]); if (coords.some(([r, c], index) => grid[r][c] && grid[r][c] !== word[index])) continue; coords.forEach(([r, c], index) => { grid[r][c] = word[index]; }); placements.push({ word, coords }); placed = true; } }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'; grid.forEach((row) => row.forEach((letter, col) => { if (!letter) row[col] = alphabet[Math.floor(random() * alphabet.length)]; })); return { grid, words: placements.map((item) => item.word), placements };
}
function answerItems(value: unknown, count: number) {
  if (Array.isArray(value)) return value.map((item) => Array.isArray(item) ? JSON.stringify(item.map(displayAnswer).filter(Boolean)) : displayAnswer(item));
  const raw = text(value); if (!raw) return [];
  const indexed = [...raw.matchAll(/(?:^|\s|,)\d+[.):\-]\s*([^,;|\n]+?)(?=\s+\d+[.):\-]|[,;|\n]|$)/g)].map((match) => match[1].trim());
  if (count > 1 && indexed.length === count) return indexed;
  const tokens = raw.trim().split(/\s+/);
  if (count > 1 && tokens.length === count && tokens.every((item) => /^(?:[A-D]|[FVT]|true|false|verdader[oa]|fals[oa])$/i.test(item))) return tokens;
  const lines = raw.split(/\n|;|\||,(?=\s*(?:\d+|[A-Za-z])[.):\-])/).map((item) => item.replace(/^\s*(?:answer\s+)?\d+[.)\-:]\s+/i, '').trim()).filter(Boolean);
  if (lines.length >= count) return lines;
  return raw.split(/\s*,\s*/).map((item) => item.trim()).filter(Boolean);
}
function promptFor(kind: string, value: unknown) {
  const row = record(value);
  const prompt = text(row.stem || row.text || row.question || row.sentence || row.statement || row.prompt || row.task || row.original || row.question_text || value);
  if (kind === 'matching') return text(row.left) || prompt;
  if (kind === 'vocabulary') return [row.word, row.task || prompt].map(text).filter(Boolean).join(': ') || prompt;
  if (kind === 'sentence_transformation') return [row.original, row.prompt].map(text).filter(Boolean).join(' · ') || prompt;
  return prompt;
}
function optionsFor(kind: string, value: unknown) {
  const row = record(value);
  if (kind === 'true_false') return ['True', 'False'];
  return list(row.options || row.choices).map(displayAnswer).filter(Boolean);
}
function addSection(target: PracticeQuestion[], section: Record<string, unknown>, sectionIndex: number, fallbackAnswers?: unknown) {
  const kind = text(section.type || section.worksheet_type || 'short_answer').replace('fill_in_the_blanks', 'fill_in_blank');
  const questions = firstNonEmptyList(section.questions, section.true_false_statements, section.items);
  // The edited answer key is authoritative. Generated sections and inline
  // question answers can retain older copies after a teacher corrects a key.
  const fallback = answerItems(fallbackAnswers, questions.length);
  const answers = fallback.length === questions.length ? fallback : answerItems(section.answer_key ?? section.answers, questions.length);
  if (kind === 'word_search_vocab') {
    const first = record(questions[0]); const answerWords = wordSearchWords(answers[0] || first.words || section.vocabulary_bank); const rawGrid = firstNonEmptyList(first.grid, section.grid, section.word_search_grid); const storedGrid = rawGrid.map((row) => list(row).map((letter) => text(letter).toUpperCase())); const storedPlacements = firstNonEmptyList(first.placements, section.placements).map((value) => { const item = record(value); return { word: text(item.word).replace(/\s+/g, '').toUpperCase(), coords: list(item.coords).map((coord) => list(coord).map(Number).slice(0, 2) as [number, number]) }; }).filter((item) => item.word && item.coords.length); const generated = storedGrid.length && answerWords.length && storedPlacements.length ? { grid: storedGrid, words: answerWords, placements: storedPlacements } : generateWordSearch(answerWords, `${sectionIndex}:${answerWords.join('|')}`); target.push({ prompt: text(section.instructions || section.title), options: [], answer: JSON.stringify(generated.words), exerciseIndex: sectionIndex, questionIndex: 0, exerciseType: kind, sectionTitle: text(section.title), instructions: text(section.instructions), sourceText: text(section.source_text), visualSupportUrl: extractResourceImageUrl(section.visual_support), vocabularyBank: generated.words, ...generated }); return;
  }
  const rightChoices = questions.map((question) => text(record(question).right)).filter(Boolean); const matchingOptions = kind === 'matching' ? stableShuffle(rightChoices, `${sectionIndex}:${questions.map((question) => promptFor(kind, question)).join('|')}`) : [];
  questions.forEach((question, questionIndex) => {
    const item = record(question);
    const inlineAnswer = item.answer ?? item.correct_answer ?? item.correct ?? item.value;
    const itemOptions = optionsFor(kind, question);
    let answer = displayAnswer(answers[questionIndex] || inlineAnswer);
    if (kind === 'matching') {
      const index = choiceOptionIndex(answer, rightChoices);
      answer = index >= 0 ? rightChoices[index] : displayAnswer(item.right) || answer;
    } else if (itemOptions.length && ['multiple_choice', 'vocabulary'].includes(kind)) {
      const index = choiceOptionIndex(answer, itemOptions);
      if (index >= 0) answer = itemOptions[index];
    }
    target.push({
      prompt: promptFor(kind, question),
      options: matchingOptions.length ? matchingOptions : itemOptions,
      answer,
      acceptedAnswers: list(item.accepted_answers).map(displayAnswer).filter(Boolean).slice(0, 8),
      exerciseIndex: sectionIndex,
      questionIndex,
      exerciseType: kind,
      sectionTitle: text(section.title),
      instructions: text(section.instructions),
      sourceText: text(section.source_text || section.reading_passage),
      visualSupportUrl: extractResourceImageUrl(section.visual_support),
      vocabularyBank: list(section.vocabulary_bank).map(text).filter(Boolean),
    });
  });
}
function worksheetQuestions(ws: Record<string, unknown>) {
  const result: PracticeQuestion[] = []; const kind = text(ws.worksheet_type);
  if (kind === 'multiple_choice') {
    const items = list(ws.multiple_choice_items); const inline = items.map((item) => record(item).answer ?? record(item).correct_answer); const key = answerItems(ws.answer_key, items.length); addSection(result, { type: kind, title: ws.title, questions: items, answers: key.length === items.length ? key : inline, instructions: ws.instructions, source_text: ws.source_text || ws.reading_passage, visual_support: list(ws.visual_supports)[0] }, 0); return result;
  }
  if (kind === 'matching') {
    const pairs = list(ws.matching_pairs).length ? list(ws.matching_pairs) : list(ws.left_items).map((left, index) => ({ left, right: list(ws.right_items)[index] })); addSection(result, { type: kind, title: ws.title, questions: pairs, answers: pairs.map((item) => record(item).right), instructions: ws.instructions, source_text: ws.source_text || ws.reading_passage, visual_support: list(ws.visual_supports)[0] }, 0); return result;
  }
  if (kind === 'word_search_vocab') {
    const vocabulary = wordSearchWords(ws.vocabulary_bank); const first = record(list(ws.questions)[0]); const rawGrid = firstNonEmptyList(ws.grid, ws.word_search_grid, first.grid); const storedGrid = rawGrid.map((row) => list(row).map((letter) => text(letter).toUpperCase())); const storedPlacements = firstNonEmptyList(ws.placements, first.placements).map((value) => { const item = record(value); return { word: text(item.word).replace(/\s+/g, '').toUpperCase(), coords: list(item.coords).map((coord) => list(coord).map(Number).slice(0, 2) as [number, number]) }; }).filter((item) => item.word && item.coords.length); const generated = storedGrid.length && vocabulary.length && storedPlacements.length ? { grid: storedGrid, words: vocabulary, placements: storedPlacements } : generateWordSearch(vocabulary, vocabulary.join('|'));
    result.push({ prompt: text(ws.instructions || ws.title), options: [], answer: JSON.stringify(generated.words), exerciseIndex: 0, questionIndex: 0, exerciseType: kind, sectionTitle: text(ws.title), instructions: text(ws.instructions), sourceText: text(ws.source_text || ws.reading_passage), visualSupportUrl: extractResourceImageUrl(list(ws.visual_supports)[0]), vocabularyBank: generated.words, ...generated }); return result;
  }
  const questions = firstNonEmptyList(ws.questions, ws.true_false_statements, ws.items);
  addSection(result, { ...ws, type: kind, title: ws.title, questions, source_text: ws.source_text || ws.reading_passage, visual_support: list(ws.visual_supports)[0] }, 0, ws.answer_key);
  return result;
}
function examQuestions(exam: Record<string, unknown>, answerKey: Record<string, unknown>) {
  const result: PracticeQuestion[] = []; const keys = list(answerKey.sections);
  list(exam.sections).forEach((value, index) => { const section = record(value); addSection(result, { ...section, source_text: section.source_text || section.reading_passage || exam.source_text || exam.reading_passage }, index, record(keys[index]).answers); }); return result;
}
export function materialFromAssignment(row: ClassioRecord): PracticeMaterial | null {
  const kind = text(row.assignment_type); if (kind !== 'worksheet' && kind !== 'exam') return null;
  const snapshot = record(row.content_snapshot); const payload = kind === 'worksheet' ? record(snapshot.worksheet || snapshot.worksheet_json) : record(snapshot.exam_data || snapshot.exam_json); const key = record(snapshot.answer_key);
  const questions = kind === 'worksheet' ? worksheetQuestions(payload) : examQuestions(payload, key);
  return { title: text(row.title || payload.title), sourceType: kind, sourceId: text(row.source_record_id || snapshot.id || row.id), assignmentId: text(row.id), teacherId: text(row.teacher_id), learningProgramAssignmentId: Number(row.learning_program_assignment_id) || undefined, subject: text(row.subject_key || row.subject_label), topic: text(row.topic), stage: text(record(snapshot.meta).learner_stage), level: text(record(snapshot.meta).level_or_band), raw: payload, questions };
}
export function materialFromPublic(resource: PublicResource): PracticeMaterial | null {
  if (resource.kind !== 'worksheet' && resource.kind !== 'exam') return null; const raw = resource.raw;
  const payload = resource.kind === 'worksheet' ? record(raw.worksheet_json || raw.worksheet || raw) : record(raw.exam_data || raw.exam_json || raw); const key = record(raw.answer_key);
  const questions = resource.kind === 'worksheet' ? worksheetQuestions(payload) : examQuestions(payload, key);
  return { title: resource.title, sourceType: resource.kind, sourceId: resource.id, subject: resource.subject, topic: resource.topic, stage: resource.stage, level: resource.level, raw: payload, questions };
}
export function hasUsablePracticeQuestions(material: PracticeMaterial | null): material is PracticeMaterial {
  return Boolean(material?.questions.length && material.questions.every((question) =>
    Boolean(question.prompt.trim()) && (question.exerciseType !== 'multiple_choice' || question.options.length >= 2)));
}
export function materialFromSession(row: ClassioRecord): PracticeMaterial | null { const data = record(row.exercise_data); const sourceType = text(row.source_type || data.source_type); if (sourceType !== 'worksheet' && sourceType !== 'exam') return null; const questions: PracticeQuestion[] = []; list(data.exercises).forEach((section, index) => addSection(questions, record(section), index)); if (!questions.length) return null; return { title: text(row.title || data.title), sourceType, sourceId: text(data.source_id || row.source_id || row.id), assignmentId: text(data.assignment_id) || undefined, teacherId: text(data.teacher_id) || undefined, learningProgramAssignmentId: Number(data.learning_program_assignment_id) || undefined, subject: text(row.subject), topic: text(row.topic), stage: text(row.learner_stage), level: text(row.level), raw: data, questions }; }
export async function loadPracticeReview(row: ClassioRecord) {
  // A structural edit may need teacher review. Keep the student's original
  // attempt readable even when automatic recalculation cannot be completed.
  const repairedCount = await repairVisiblePracticeHistory([String(row.id)]).catch(() => 0);
  if (repairedCount) {
    const refreshed = await requireSupabase().from('practice_sessions').select('id,source_type,source_id,title,subject,topic,learner_stage,level,exercise_data,total_questions,correct_count,score_pct,xp_earned,best_streak,evaluated_count,pending_count,evaluation_status,status').eq('id', row.id).maybeSingle();
    if (!refreshed.error && refreshed.data) row = refreshed.data as ClassioRecord;
  }
  const material = materialFromSession(row); if (!material) throw new Error('This practice session can no longer be opened.');
  const client = requireSupabase(); const auth = await client.auth.getUser(); const uid = auth.data.user?.id; if (!uid) throw new Error('Your session has expired.');
  const { data, error } = await client.from('practice_answers').select('exercise_idx,question_idx,student_answer,is_correct,evaluation_status').eq('session_id', Number(row.id)).eq('user_id', uid); if (error) throw error;
  const answerMap = new Map((data ?? []).map((answer) => [`${answer.exercise_idx}:${answer.question_idx}`, text(answer.student_answer)]));
  const answers = Object.fromEntries(material.questions.map((question, index) => [String(index), answerMap.get(`${question.exerciseIndex}:${question.questionIndex}`) || '']));
  const answerEvaluations = Object.fromEntries(material.questions.map((question, index) => {
    const saved = (data ?? []).find((answer) => answer.exercise_idx === question.exerciseIndex && answer.question_idx === question.questionIndex);
    return [String(index), { status: text(saved?.evaluation_status || 'auto_incorrect'), correct: saved?.is_correct === true }];
  }));
  const stored = { sessionId: text(row.id), total: Number(row.total_questions || 0), correct: Number(row.correct_count || 0), score: Number(row.score_pct || 0), xp: Number(row.xp_earned || 0), bestStreak: Number(row.best_streak || 0), evaluatedCount: Number(row.evaluated_count || (row.evaluation_status === 'final' ? row.total_questions : 0) || 0), pendingCount: Number(row.pending_count || 0), evaluationStatus: (row.evaluation_status || 'final') as PracticeResult['evaluationStatus'], answerEvaluations } satisfies PracticeResult;
  // History repair above uses the atomic RPC for session, answers, progress and
  // assignment. A structural change keeps the original score for manual review.
  return { material, answers, result: stored };
}

export async function repairVisiblePracticeHistory(sessionIds: string[]): Promise<number> {
  const ids = sessionIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0).slice(0, 18);
  if (!ids.length) return 0;
  const { data } = await requireSupabase().auth.getSession();
  if (!data.session?.access_token) throw new Error('Your Classio session has expired.');
  let repaired = 0;
  // Each session reads its saved answers and current key. Keep one Worker
  // request bounded even when a history page contains many attempts.
  for (let start = 0; start < ids.length; start += 3) {
    const response = await fetch(hostingApiUrl('/api/practice-regrade'), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}` }, body: JSON.stringify({ kind: 'history', sessionIds: ids.slice(start, start + 3) }) });
    const result = await response.json().catch(() => null) as { repaired?: number; error?: string } | null;
    if (!response.ok) throw new Error(result?.error || 'Practice scores could not be refreshed.');
    repaired += Number(result?.repaired || 0);
  }
  return repaired;
}
type FinalAnswerVerdict = { studentAnswer: string; correctAnswer: string; exerciseType: string; acceptedAnswers: string[]; prompt: string; sourceText: string; instructions: string; isCorrect: boolean };
export function gradePractice(material: PracticeMaterial, answers: Record<string, string>, options: { allowExpandedModelMatch?: boolean; preserveFinalVerdicts?: Record<string, FinalAnswerVerdict> } = {}) {
  let correct = 0; let streak = 0; let bestStreak = 0; let evaluatedCount = 0; let pendingCount = 0;
  const rows = material.questions.map((question, index) => {
    const studentAnswer = text(answers[String(index)]);
    let student = normalized(studentAnswer);
    let expected = normalized(question.answer);
    let correctCount = 0;
    let totalCount = 1;
    const choice = question.options.length > 0 || ['true_false', 'word_search_vocab'].includes(question.exerciseType);
    if (question.exerciseType === 'true_false') { student = canonicalTrueFalse(studentAnswer); expected = canonicalTrueFalse(question.answer); }
    let isCorrect = Boolean(student) && (student === expected || (question.acceptedAnswers || []).some((variant) => student === normalized(variant)));
    if (question.options.length && question.exerciseType !== 'true_false') {
      // Matching choices are shuffled. Positional keys were resolved against the original order in addSection.
      const allowReference = question.exerciseType !== 'matching';
      const selected = choiceOptionIndex(studentAnswer, question.options, allowReference);
      isCorrect = selected >= 0 && [question.answer, ...(question.acceptedAnswers || [])]
        .some((variant) => selected === choiceOptionIndex(variant, question.options, allowReference));
    }
    if (question.exerciseType === 'error_correction') isCorrect = Boolean(strictCorrection(studentAnswer)) && [question.answer, ...(question.acceptedAnswers || [])].some((variant) => strictCorrection(studentAnswer) === strictCorrection(variant));
    if (options.allowExpandedModelMatch !== false && !isCorrect && !choice && ['short_answer', 'reading_comprehension', 'fill_in_blank', 'vocabulary', 'sentence_transformation'].includes(question.exerciseType)) {
      isCorrect = [question.answer, ...(question.acceptedAnswers || [])].some((variant) => matchesExpandedModelAnswer(studentAnswer, variant, question.prompt));
    }
    const prior = options.preserveFinalVerdicts?.[`${question.exerciseIndex}:${question.questionIndex}`];
    const preservedFinalVerdict = Boolean(!choice && prior && prior.studentAnswer === studentAnswer && prior.correctAnswer === question.answer && prior.exerciseType === question.exerciseType && prior.prompt === question.prompt && prior.sourceText === question.sourceText && prior.instructions === question.instructions && JSON.stringify(prior.acceptedAnswers) === JSON.stringify(question.acceptedAnswers || []));
    if (preservedFinalVerdict && prior) {
      // A final answer already accepted (including teacher overrides) stays
      // final while a different question's corrected key is regraded.
      isCorrect = prior.isCorrect;
    }
    // An answer key can prove a match. Word overlap cannot prove that an
    // unfamiliar free response is wrong (or even that a negated answer is right).
    if (question.exerciseType === 'word_search_vocab') {
      const placedWords = wordSearchWords(question.placements?.map((placement) => placement.word) ?? []);
      const expectedWords = new Set(placedWords.length ? placedWords : wordSearchWords(question.words?.length ? question.words : question.vocabularyBank?.length ? question.vocabularyBank : question.answer));
      const foundSet = new Set(wordSearchWords(studentAnswer));
      correctCount = [...expectedWords].filter((word) => foundSet.has(word)).length;
      totalCount = expectedWords.size;
      isCorrect = totalCount > 0 && correctCount === totalCount;
    } else if (isCorrect) correctCount = 1;
    const writingFeedback = question.exerciseType === 'writing_prompt' ? evaluateWritingPrompt(studentAnswer, question.answer) : null;
    const evaluationStatus = choice || isCorrect || preservedFinalVerdict
      ? (isCorrect ? 'auto_correct' : 'auto_incorrect')
      : material.assignmentId ? 'pending_review' : 'unassessed';
    if (evaluationStatus === 'pending_review' || evaluationStatus === 'unassessed') {
      pendingCount += 1;
      correctCount = 0;
    } else {
      evaluatedCount += 1;
      correct += correctCount;
      if (correctCount) { streak += correctCount; bestStreak = Math.max(bestStreak, streak); } else streak = 0;
    }
    return { ...question, studentAnswer, isCorrect, correctCount, totalCount, evaluationStatus, writingFeedback };
  });
  const total = rows.reduce((sum, row) => sum + row.totalCount, 0);
  // A partial result is visible as checked/pending counts, never as a final grade.
  const score = pendingCount ? 0 : practiceSessionScorePct(correct, total);
  const xp = correct * 5 + evaluatedCount + (pendingCount === 0 && correct === total && total > 0 ? 15 : 0) + (bestStreak > 2 ? (bestStreak - 2) * 2 : 0);
  return { rows, total, correct, score, evaluatedCount, pendingCount, bestStreak, xp, evaluationStatus: pendingCount ? material.assignmentId ? 'pending_teacher' as const : 'unassessed' as const : 'final' as const };
}

export function practiceAnswerProgress(graded: ReturnType<typeof gradePractice>, answers: Record<string, string>) {
  const answered = graded.rows.reduce((sum, row, index) => sum + (row.exerciseType === 'word_search_vocab' ? row.correctCount : Number(Boolean(answers[String(index)]?.trim()))), 0);
  const ready = graded.rows.every((row, index) => row.exerciseType === 'word_search_vocab' ? row.correctCount > 0 : Boolean(answers[String(index)]?.trim()));
  return { answered, total: graded.total, ready };
}

/** Keep the attempt evidence while leaving artwork and source passages in the saved session. */
export function compactPracticeGrade(graded: ReturnType<typeof gradePractice>) {
  return {
    total: graded.total,
    correct: graded.correct,
    score: graded.score,
    evaluatedCount: graded.evaluatedCount,
    pendingCount: graded.pendingCount,
    evaluationStatus: graded.evaluationStatus,
    rows: graded.rows.map((row) => ({
      exerciseIndex: row.exerciseIndex,
      questionIndex: row.questionIndex,
      exerciseType: row.exerciseType,
      isCorrect: row.isCorrect,
      correctCount: row.correctCount,
      totalCount: row.totalCount,
      evaluationStatus: row.evaluationStatus,
    })),
  };
}

export const PRACTICE_RANKS = [{ threshold: 0, key: 'newcomer', emoji: '🌱' }, { threshold: 200, key: 'learner', emoji: '📖' }, { threshold: 1000, key: 'rising_star', emoji: '⭐' }, { threshold: 3000, key: 'achiever', emoji: '🏅' }, { threshold: 8000, key: 'expert', emoji: '🏆' }, { threshold: 16000, key: 'master', emoji: '👑' }, { threshold: 30000, key: 'legend', emoji: '🔥' }] as const;
export function practiceRank(totalXp: number) { let index = 0; PRACTICE_RANKS.forEach((rank, rankIndex) => { if (totalXp >= rank.threshold) index = rankIndex; }); const rank = PRACTICE_RANKS[index]; const next = PRACTICE_RANKS[index + 1]; return { ...rank, next, into: totalXp - rank.threshold, span: next ? next.threshold - rank.threshold : 0, pct: next ? Math.min(100, Math.round((totalXp - rank.threshold) / (next.threshold - rank.threshold) * 100)) : 100 }; }
export function exerciseDataForMaterial(material: PracticeMaterial, draftAnswers?: Record<string, string>) { return { title: material.title, source_type: material.sourceType, source_id: material.sourceId, assignment_id: material.assignmentId ? Number(material.assignmentId) : undefined, teacher_id: material.teacherId || undefined, learning_program_assignment_id: material.learningProgramAssignmentId, draft_answers: draftAnswers, exercises: material.questions.reduce<Record<string, unknown>[]>((groups, question) => { const key = question.exerciseIndex; if (!groups[key]) groups[key] = { type: question.exerciseType, title: question.sectionTitle, instructions: question.instructions, source_text: question.sourceText, visual_support: question.visualSupportUrl ? { image_url: question.visualSupportUrl } : undefined, vocabulary_bank: question.vocabularyBank, questions: [], answers: [] }; (groups[key].questions as unknown[]).push(question.exerciseType === 'word_search_vocab' ? { text: question.prompt, grid: question.grid, words: question.words, placements: question.placements } : { text: question.prompt, options: question.options, accepted_answers: question.acceptedAnswers }); (groups[key].answers as unknown[]).push(question.exerciseType === 'word_search_vocab' ? question.words : question.answer); return groups; }, []) }; }
export async function teacherIdForPractice(material: PracticeMaterial, client = requireSupabase()): Promise<string | null> {
  if (!material.assignmentId) return null;
  // Older completed snapshots did not retain teacher_id. A retry opened from
  // history must recover it from the student's assignment before the RPC checks
  // the assignment owner. Never trust a stale snapshot for this authorization.
  const { data, error } = await client.from('teacher_assignments').select('teacher_id').eq('id', material.assignmentId).maybeSingle();
  if (error) throw error;
  if (!data?.teacher_id) throw new Error('Assignment is unavailable for this learner.');
  return String(data.teacher_id);
}
export async function savePracticeDraft(material: PracticeMaterial, answers: Record<string, string>, sessionId?: string, options: { reuseCompleted?: boolean } = {}) {
  const client = requireSupabase(); const auth = await client.auth.getUser(); const uid = auth.data.user?.id;
  if (!uid) throw new Error('Your session has expired.');
  const now = new Date().toISOString();
  const payload = { source_type: material.sourceType, source_id: material.assignmentId || material.sourceId, title: material.title, subject: material.subject, topic: material.topic, learner_stage: material.stage, level: material.level, exercise_data: exerciseDataForMaterial(material, answers), total_questions: material.questions.length, correct_count: 0, score_pct: 0, xp_earned: 0, best_streak: 0, status: 'in_progress', completed_at: null };
  let savedId = sessionId;
  if (savedId) {
    const { data: updated, error } = await client.from('practice_sessions').update(payload).eq('id', Number(savedId)).eq('user_id', uid).eq('status', 'in_progress').select('id').maybeSingle();
    if (error) throw error;
    if (!updated) {
      const { data: existing, error: readError } = await client.from('practice_sessions').select('status').eq('id', Number(savedId)).eq('user_id', uid).maybeSingle();
      if (readError || existing?.status !== 'completed') throw readError ?? new Error('Practice draft is unavailable.');
      if (options.reuseCompleted) return savedId;
      // A stale autosave must never turn a new attempt into a replay of the
      // previous completed result. Create a fresh draft below.
      savedId = undefined;
    }
  }
  if (!savedId) {
    const { data, error } = await client.from('practice_sessions').insert({ ...payload, user_id: uid, started_at: now, created_at: now }).select('id').single();
    if (error) throw error;
    savedId = String(data.id);
  }
  // Streamlit keeps draft answers both in the session snapshot and as per-question rows.
  // A single bounded delete/insert pair replaces the previous answer batch.
  const answerRows = gradePractice(material, answers).rows.map((row) => ({ session_id: Number(savedId), user_id: uid, exercise_idx: row.exerciseIndex, question_idx: row.questionIndex, exercise_type: row.exerciseType, student_answer: row.studentAnswer, correct_answer: row.answer, is_correct: row.isCorrect, evaluation_status: row.evaluationStatus, answered_at: now }));
  if (answerRows.length) {
    const cleared = await client.from('practice_answers').delete().eq('session_id', Number(savedId)).eq('user_id', uid);
    if (cleared.error) console.warn('Practice draft answer replacement unavailable', cleared.error);
    else {
      const inserted = await client.from('practice_answers').insert(answerRows);
      if (inserted.error) console.warn('Practice draft answers unavailable', inserted.error);
    }
  }
  return savedId;
}
export async function savePractice(material: PracticeMaterial, answers: Record<string, string>, draftSessionId?: string): Promise<PracticeResult> {
  const client = requireSupabase(); const auth = await client.auth.getUser(); const uid = auth.data.user?.id; if (!uid) throw new Error('Your session has expired.');
  const graded = gradePractice(material, answers);
  const teacherId = await teacherIdForPractice(material, client);
  // A resumed draft can display newer assignment questions before the next
  // autosave fires. Persist those exact questions and answers before the RPC
  // uses the saved snapshot as the completed attempt's source of truth.
  const sessionId = await savePracticeDraft(material, answers, draftSessionId, { reuseCompleted: true });
  const progressGroups = aggregatePracticeProgress(graded.rows, graded.xp);
  const result = {
    source_type: material.sourceType, source_id: String(material.assignmentId || material.sourceId),
    // The draft now contains the current question/image snapshot.
    // Re-sending it here duplicates large embedded artwork in the RPC request.
    material_source_id: String(material.sourceId),
    total: graded.total, correct: graded.correct, score: graded.score, xp: graded.xp,
    evaluated_count: graded.evaluatedCount, pending_count: graded.pendingCount,
    evaluation_status: graded.evaluationStatus,
    best_streak: graded.bestStreak, graded: compactPracticeGrade(graded),
    assignment_id: material.assignmentId || null, teacher_id: teacherId,
    learning_program_assignment_id: material.learningProgramAssignmentId || null,
    answers: graded.rows.map((row) => ({ exercise_index: row.exerciseIndex, question_index: row.questionIndex, exercise_type: row.exerciseType, student_answer: row.studentAnswer, correct_answer: row.answer, is_correct: row.isCorrect, evaluation_status: row.evaluationStatus })),
    progress: progressGroups.map((group) => ({ exercise_type: group.exerciseType, attempted: group.attempted, correct: group.correct, xp: group.xp })),
  };
  const { data, error } = await client.rpc('classio_complete_student_practice', { p_session_id: Number(sessionId), p_result: result });
  if (error || !data) throw error ?? new Error('Practice completion was not confirmed.');
  // A retry may return an already completed draft. Show the committed result,
  // including any answer-key correction, rather than this request's local grade.
  const persisted = await client.from('practice_sessions')
    .select('id,total_questions,correct_count,score_pct,xp_earned,best_streak,evaluated_count,pending_count,evaluation_status,status')
    .eq('id', Number(data)).eq('user_id', uid).single();
  if (persisted.error || persisted.data?.status !== 'completed') throw persisted.error ?? new Error('Practice result could not be loaded.');
  return {
    sessionId: String(persisted.data.id), total: Number(persisted.data.total_questions),
    correct: Number(persisted.data.correct_count), score: Number(persisted.data.score_pct),
    xp: Number(persisted.data.xp_earned), bestStreak: Number(persisted.data.best_streak),
    evaluatedCount: Number(persisted.data.evaluated_count), pendingCount: Number(persisted.data.pending_count),
    evaluationStatus: persisted.data.evaluation_status as PracticeResult['evaluationStatus'],
  };
}
export async function requestTeacherReview(material: PracticeMaterial, sessionId: string, note: string, selectedTeacherId?: string) {
  const teacherId = material.teacherId || selectedTeacherId; if (!teacherId) throw new Error('Choose a connected teacher for this review.'); const client = requireSupabase(); const auth = await client.auth.getUser(); const uid = auth.data.user?.id; if (!uid) throw new Error('Your session has expired.');
  if (material.assignmentId) { const { error } = await client.rpc('classio_request_teacher_revision', { p_assignment_id: Number(material.assignmentId), p_practice_session_id: Number(sessionId) }); if (!error) return; }
  const now = new Date().toISOString();
  const fallback = await client.from('teacher_review_requests').upsert({ teacher_id: teacherId, student_id: uid, subject_key: material.subject, subject_label: material.subject, practice_session_id: Number(sessionId), assignment_id: material.assignmentId ? Number(material.assignmentId) : null, source_type: material.sourceType, source_id: material.sourceId, title: material.title, status: 'requested', request_note: note.trim(), requested_at: now, updated_at: now }, { onConflict: 'teacher_id,practice_session_id' }); if (fallback.error) throw fallback.error;
}
export async function recordVideoWatch(video: VideoPracticeInput) {
  const client = requireSupabase();
  const { data, error } = await client.rpc('classio_record_student_video_watch', {
    p_watch_event_id: video.watchEventId,
    p_video: { video_id: video.id, assignment_id: video.assignmentId || null, teacher_id: video.teacherId || null },
  });
  if (error || !data) throw error ?? new Error('Video watch was not confirmed.');
  return String(data);
}

type ScopedRecommendation = PublicResource & { learningProgramAssignmentId?: number; learningProgramTopicId?: number; programId?: number; mlScore?: number; mlBlendWeight?: number; recommendationScore?: number; recommendationReasons?: { key: string }[]; recommendationReasonCodes?: string[] };

async function logRecommendationActivity(resources: ScopedRecommendation[], surface: string, activityType: 'student_recommendation_impression' | 'student_recommendation_open') {
  const validResources = resources.filter((resource) => Number.isSafeInteger(Number(resource.id)) && Number(resource.id) > 0).slice(0, 12);
  if (!validResources.length) return;
  const { data } = await requireSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) return;
  const response = await fetch(hostingApiUrl('/api/student-recommendation-feedback'), {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ events: validResources.map((resource) => ({ activityType, surface, resourceKind: resource.kind, resourceId: Number(resource.id), title: resource.title, subject: resource.subject, topic: resource.topic, level: resource.level, assignedResource: false, programId: resource.programId, learningProgramAssignmentId: resource.learningProgramAssignmentId, learningProgramTopicId: resource.learningProgramTopicId, score: resource.recommendationScore, mlScore: resource.mlScore, mlBlendWeight: resource.mlBlendWeight })) }),
  });
  if (!response.ok) throw new Error('Recommendation activity could not be recorded.');
}

export async function logStudentRecommendation(resources: ScopedRecommendation[], surface: string) {
  const client = requireSupabase(); const auth = await client.auth.getUser(); const uid = auth.data.user?.id; if (!uid || !resources.length) return;
  const cycle = new Date().toISOString().slice(0, 13); const shownAt = new Date().toISOString();
  const shownCandidates = resources.slice(0, 12).map((resource) => `${resource.kind}:${resource.id}`);
  const { error } = await client.from('resource_exposures').upsert(resources.map((resource, index) => { const assignmentId = resource.learningProgramAssignmentId || 0; const topicId = resource.learningProgramTopicId || 0; const exposure = `${uid}:${surface}:${cycle}:${assignmentId}:${topicId}:${resource.kind}:${resource.id}`; const learned = Number.isFinite(resource.mlScore) ? resource.mlScore! : 0; const blend = Number.isFinite(resource.mlBlendWeight) ? resource.mlBlendWeight! : 0; const final = Number.isFinite(resource.recommendationScore) ? resource.recommendationScore! : 0; const reasonCodes = (resource.recommendationReasonCodes || (resource.recommendationReasons || []).map((reason) => reason.key.replace(/[^a-z0-9_]/gi, '_').toLowerCase())).slice(0, 4); return { exposure_id: exposure, idempotency_key: exposure, student_id: uid, viewer_user_id: uid, resource_id: resource.id, resource_type: resource.kind, exposure_type: 'optional_student_recommendation', surface, position: index + 1, learning_program_assignment_id: assignmentId || null, learning_program_topic_id: topicId || null, shown_at: shownAt, model_component_id: 'student_recommendation_ranker', model_version: 'expo-port-v1', heuristic_score: final - blend * learned, learned_score: learned, final_score: final, context_json: { subject: resource.subject, topic: resource.topic, level: resource.level, assigned_resource: false, ml_blend_weight: blend, program_id: resource.programId || null, learning_program_assignment_id: assignmentId || null, learning_program_topic_id: topicId || null, displayed_candidates: shownCandidates, reason_codes: reasonCodes, explanation_version: 'recommendation-explanation-v1' } }; }), { onConflict: 'idempotency_key', ignoreDuplicates: true });
  if (error) throw error;
  await logRecommendationActivity(resources, surface, 'student_recommendation_impression').catch((reason) => console.warn('Recommendation impression activity unavailable', reason));
}

export async function logStudentRecommendationOpen(resource: ScopedRecommendation, surface: string) {
  const client = requireSupabase(); const auth = await client.auth.getUser(); const uid = auth.data.user?.id;
  if (!uid || !resource.id) return;
  let lookup = client.from('resource_exposures').select('exposure_id').eq('student_id', uid).eq('surface', surface).eq('resource_type', resource.kind).eq('resource_id', resource.id).eq('exposure_type', 'optional_student_recommendation');
  lookup = resource.learningProgramAssignmentId ? lookup.eq('learning_program_assignment_id', resource.learningProgramAssignmentId) : lookup.is('learning_program_assignment_id', null);
  lookup = resource.learningProgramTopicId ? lookup.eq('learning_program_topic_id', resource.learningProgramTopicId) : lookup.is('learning_program_topic_id', null);
  const latest = await lookup.gte('shown_at', new Date(Date.now() - 60 * 60 * 1000).toISOString()).order('shown_at', { ascending: false }).limit(1).maybeSingle();
  if (latest.error) throw latest.error;
  let exposureId = latest.data?.exposure_id;
  if (!exposureId) {
    await logStudentRecommendation([resource], surface);
    exposureId = `${uid}:${surface}:${new Date().toISOString().slice(0, 13)}:${resource.learningProgramAssignmentId || 0}:${resource.learningProgramTopicId || 0}:${resource.kind}:${resource.id}`;
  }
  const { error } = await client.from('resource_exposure_events').upsert({ exposure_id: exposureId, event_type: 'opened', event_at: new Date().toISOString(), idempotency_key: `${exposureId}:opened`, student_id: uid, viewer_user_id: uid }, { onConflict: 'idempotency_key', ignoreDuplicates: true });
  if (error) throw error;
  await logRecommendationActivity([resource], surface, 'student_recommendation_open').catch((reason) => console.warn('Recommendation open activity unavailable', reason));
  invalidateStudentRecommendationFeedback();
}
