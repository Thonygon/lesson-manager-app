// Mirrors streamlit/helpers/quick_exam_builder.py:_LENGTH_SPEC.
export const EXAM_LENGTH_RULES = {
  short: { sections: 3, questionsMin: 4, questionsMax: 5 },
  medium: { sections: 4, questionsMin: 5, questionsMax: 7 },
  long: { sections: 5, questionsMin: 6, questionsMax: 10 },
} as const;

function questionText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function vocabularyQuestionPrompt(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
  const question = value as Record<string, unknown>;
  const word = questionText(question.word);
  const task = [question.task, question.stem, question.text, question.question, question.sentence, question.prompt, question.original]
    .map(questionText).find(Boolean);
  return word && task && word !== task ? `${word}: ${task}` : (task || word);
}

export type ExamLength = keyof typeof EXAM_LENGTH_RULES;

export function examLengthRule(value: unknown) {
  const key = String(value || '').toLowerCase();
  return EXAM_LENGTH_RULES[key === 'short' || key === 'long' ? key : 'medium'];
}
