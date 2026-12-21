import type { PublicResource } from '@/services/public-data';
import type { assignResource } from '@/services/resource-library';
import type { TeacherConnection } from '@/services/teacher-students';

type AssignmentFailure = {
  resource: PublicResource;
  connection: TeacherConnection;
  reason: unknown;
  stage: 'load' | 'assign';
};

export async function runResourceAssignments({
  resources, targets, loadDetail, sendAssignment,
}: {
  resources: PublicResource[];
  targets: TeacherConnection[];
  loadDetail: (resource: PublicResource) => Promise<Record<string, unknown>>;
  sendAssignment: (input: Pick<Parameters<typeof assignResource>[0], 'resource' | 'detail' | 'connection'>) => Promise<void>;
}) {
  const assignedResources = new Set<string>();
  const assignedStudents = new Set<string>();
  const failures: AssignmentFailure[] = [];
  for (const resource of resources) {
    let detail: Record<string, unknown>;
    try {
      detail = await loadDetail(resource);
    } catch (reason) {
      for (const connection of targets) failures.push({ resource, connection, reason, stage: 'load' });
      continue;
    }

    for (const connection of targets) {
      try {
        await sendAssignment({ resource, detail, connection });
        assignedResources.add(`${resource.kind}:${resource.id}`);
        assignedStudents.add(connection.student_id ? `account:${connection.student_id}` : `roster:${connection.roster_student_id || connection.id}`);
      } catch (reason) {
        failures.push({ resource, connection, reason, stage: 'assign' });
      }
    }
  }

  return { resourceCount: assignedResources.size, studentCount: assignedStudents.size, failures };
}
