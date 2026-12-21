import { canonicalLearnerStageKey } from '@/lib/learner-stages';
import { canonicalSubjectKey, canonicalSubjectLabel } from '@/lib/subjects';
import type { SmartToolKind } from '@/services/smart-tools';

const generatorSubjects = new Set(['english', 'spanish', 'mathematics', 'science', 'music', 'study_skills']);
const generatorStages = new Set(['early_primary', 'upper_primary', 'lower_secondary', 'upper_secondary', 'adult_stage']);

type CreationContext = {
  subject?: string;
  customSubject?: string;
  stage?: string;
  level?: string;
  topic?: string;
  objective?: string;
  subtype?: string;
};

export function resourceCreationHref(kind: SmartToolKind, context: CreationContext) {
  const subject = context.subject?.trim();
  const topic = context.topic?.trim() || '';
  const subjectKey = canonicalSubjectKey(subject);
  const stage = canonicalLearnerStageKey(context.stage);
  const rawLevel = context.level?.trim() || '';
  const band = rawLevel.toLowerCase().match(/^(beginner|intermediate|advanced)(?:[ _-]band)?$/)?.[1];
  const level = /^[abc][12]$/i.test(rawLevel) ? rawLevel.toUpperCase() : band ? `${band}_band` : undefined;
  const isKnownSubject = generatorSubjects.has(subjectKey) || (kind === 'oral_presentation' && subjectKey === 'turkish');
  const params = {
    subject: subject ? isKnownSubject ? canonicalSubjectLabel(subject) : 'Other' : undefined,
    customSubject: subject && !isKnownSubject ? context.customSubject || (subjectKey === 'other' ? undefined : subject) : undefined,
    stage: generatorStages.has(stage) ? stage : undefined,
    level,
    topic,
  };

  if (kind === 'oral_presentation') {
    return { pathname: '/oral-presentations' as const, params: { ...params, objective: context.objective, oralExerciseType: context.subtype } };
  }

  return {
    pathname: '/smart-tools' as const,
    params: {
      ...params,
      tool: kind,
      notes: kind === 'program' ? topic : context.objective,
      lessonPurpose: kind === 'plan' ? context.subtype : undefined,
      worksheetType: kind === 'worksheet' ? context.subtype : undefined,
    },
  };
}
