/** Streamlit practice_engine._normalize_answer, including typographic punctuation and Unicode marks. */
export function normalizePracticeAnswer(value: unknown): string {
  return String(value ?? '').trim().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[—–]/g, '-')
    .normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}_\s'/-]/gu, ' ').replace(/\s+/g, ' ').trim();
}

const NEGATIONS = new Set(['no', 'not', 'never', 'nunca', 'jamas', 'sin', 'without', 'degil', 'yok']);
const CONFLICTS = new Set(['pero', 'but', 'however', 'instead', 'aunque', 'except', 'fakat', 'ama']);
const JUDGMENTS = new Set(['wrong', 'incorrect', 'false', 'falso', 'falsa', 'incorrecto', 'incorrecta', 'equivocado', 'equivocada', 'yanlis', 'hatali']);
const NUMBER_WORDS = new Set(['cero', 'uno', 'una', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']);

/** A complete model phrase can appear inside a fuller student sentence.
 * This deliberately does not guess that word overlap or a short fragment is equivalent. */
export function matchesExpandedModelAnswer(student: unknown, model: unknown, prompt?: unknown): boolean {
  const answer = normalizePracticeAnswer(student);
  const expected = normalizePracticeAnswer(model);
  const modelWords = expected.split(' ').filter(Boolean);
  const answerWords = answer.split(' ').filter(Boolean);
  if (modelWords.length < 3 || expected.length < 12) return false;
  const negations = (words: string[]) => [...new Set(words.filter((word) => NEGATIONS.has(word)))].sort().join('|');
  if (negations(answerWords) !== negations(modelWords)) return false;
  const phraseStart = (whole: string[], part: string[]) => whole.findIndex((_, index) => part.every((word, offset) => whole[index + offset] === word));
  const fullModelStart = answerWords.length > modelWords.length && answerWords.length <= modelWords.length + 12 ? phraseStart(answerWords, modelWords) : -1;
  if (fullModelStart >= 0) {
    const extra = [...answerWords.slice(0, fullModelStart), ...answerWords.slice(fullModelStart + modelWords.length)];
    const modelNumbers = new Set(modelWords.filter((word) => NUMBER_WORDS.has(word) || /^\d+$/.test(word)));
    const questionWords = new Set(normalizePracticeAnswer(prompt).split(' '));
    // Only repeat words already present in the question. An arbitrary suffix
    // such as "is wrong" can reverse the meaning of an otherwise exact model.
    return extra.every((word) => questionWords.has(word)) && !extra.some((word) => CONFLICTS.has(word) || JUDGMENTS.has(word) || ((NUMBER_WORDS.has(word) || /^\d+$/.test(word)) && !modelNumbers.has(word)));
  }
  // A shorter sentence is safe only when the omitted model context is already
  // in the question. A fragment like "Elena se levanta" still cannot pass.
  if (answerWords.length < 4 || answerWords.length < Math.ceil(modelWords.length * 0.5)) return false;
  const answerStart = phraseStart(modelWords, answerWords);
  if (answerStart < 0) return false;
  const omitted = [...modelWords.slice(0, answerStart), ...modelWords.slice(answerStart + answerWords.length)];
  const questionWords = new Set(normalizePracticeAnswer(prompt).split(' '));
  return omitted.length > 0 && omitted.every((word) => questionWords.has(word)) && !omitted.some((word) => NEGATIONS.has(word) || NUMBER_WORDS.has(word) || /^\d+$/.test(word));
}

export function canonicalTrueFalse(value: unknown): string {
  const answer = normalizePracticeAnswer(value).replace(/^(?:answer|respuesta|cevap)\s*[:.-]?\s*/, '');
  if (['true', 't', 'v', 'yes', 'si', 'verdadero', 'verdadera', 'dogru', 'evet'].includes(answer)) return 'true';
  if (['false', 'f', 'no', 'falso', 'falsa', 'yanlis', 'yanlıs', 'hayir', 'hayır'].includes(answer)) return 'false';
  return answer;
}

const literalOption = (value: unknown) => String(value ?? '').trim().normalize('NFC');

const choiceLabel = (value: unknown) => literalOption(value)
  .replace(/^(?:option\s+)?[A-Z][).:-]\s+/i, '')
  .replace(/\s+/g, ' ').toLowerCase();

function choiceReferenceIndex(value: unknown, optionCount: number): number {
  const marker = literalOption(value).toLowerCase().match(/^(?:(?:option|opci[oó]n|op[cç][aã]o|se[cç]enek|choice|answer)\s+)?([a-z]|\d+)(?:[).:-](?:\s+.*)?)?$/);
  if (!marker) return -1;
  const index = /^\d+$/.test(marker[1]) ? Number(marker[1]) - 1 : marker[1].charCodeAt(0) - 97;
  return index >= 0 && index < optionCount ? index : -1;
}

/** Resolve displayed text before interpreting a legacy letter or number key. */
export function choiceOptionIndex(value: unknown, options: string[], allowReference = true): number {
  const literal = literalOption(value);
  if (!literal) return -1;
  const exact = options.findIndex((option) => literalOption(option) === literal);
  if (exact >= 0) return exact;

  const label = choiceLabel(value);
  const byLabel = options.map(choiceLabel);
  const match = byLabel.indexOf(label);
  if (match >= 0) return byLabel.lastIndexOf(label) === match ? match : -1;
  return allowReference ? choiceReferenceIndex(value, options.length) : -1;
}

export function canonicalChoice(value: unknown, options: string[]): string {
  const index = choiceOptionIndex(value, options);
  return index >= 0 ? literalOption(options[index]) : literalOption(value);
}
