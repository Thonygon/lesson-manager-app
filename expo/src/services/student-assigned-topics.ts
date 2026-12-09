import { canonicalSubjectKey } from '@/lib/subjects';
import type { ClassioRecord } from '@/services/classio-data';
import { semanticTextAffinity } from '@/services/student-recommendation-semantic';

const topicKey = (value: unknown) => String(value ?? '').normalize('NFKD').toLowerCase()
  .replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function speakingAssignmentsByTopic(assignments: ClassioRecord[]) {
  const topics = assignments.filter((row) => row.assignment_type === 'lesson_plan_topic' && row.status !== 'archived');
  const grouped = new Map<string, ClassioRecord[]>();

  for (const speaking of assignments) {
    if (speaking.assignment_type !== 'oral_presentation' || speaking.status === 'archived') continue;
    const subject = canonicalSubjectKey(speaking.subject_key || speaking.subject_label);
    const topic = topicKey(speaking.topic || speaking.title);
    const programTopicId = String(speaking.learning_program_topic_id || '');
    const programAssignmentId = String(speaking.learning_program_assignment_id || '');

    const candidates = topics.filter((row) => speaking.teacher_id && row.teacher_id === speaking.teacher_id
      && canonicalSubjectKey(row.subject_key || row.subject_label) === subject
      && !(programAssignmentId && row.learning_program_assignment_id && String(row.learning_program_assignment_id) !== programAssignmentId));
    const linked = candidates.find((row) => programTopicId && String(row.learning_program_topic_id) === programTopicId);
    const unlinked = candidates.filter((row) => !(programTopicId && row.learning_program_topic_id));
    const exact = unlinked.find((row) => topic && topicKey(row.topic || row.title) === topic);
    let parent = linked ?? exact;
    if (!parent) {
      const [best, next] = unlinked.map((row) => ({
        row,
        affinity: semanticTextAffinity([speaking.topic, speaking.title], [row.topic || row.title, row.title]),
      })).sort((left, right) => right.affinity - left.affinity);
      if (best && best.affinity >= 0.5 && best.affinity > (next?.affinity ?? 0)) parent = best.row;
    }
    if (!parent) continue;

    const id = String(parent.id);
    const existing = grouped.get(id);
    if (existing) existing.push(speaking);
    else grouped.set(id, [speaking]);
  }
  return grouped;
}
