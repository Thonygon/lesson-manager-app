import { useEffect, useRef, useState } from 'react';

import type { ClassioRecord } from '@/services/classio-data';
import { getStudentAssignmentWorksheetTypes } from '@/services/student-data';

export function useStudentAssignmentWorksheetTypes(assignments: ClassioRecord[]) {
  const [cardWorksheetTypes, setCardWorksheetTypes] = useState<Record<string, string>>({});
  const requestedWorksheetTypes = useRef(new Set<string>());
  useEffect(() => {
    const requested = requestedWorksheetTypes.current;
    const missing = assignments.filter((row) => String(row.assignment_type) === 'worksheet' && !requested.has(String(row.id)));
    if (!missing.length) return;
    missing.forEach((row) => requested.add(String(row.id)));
    let active = true;
    let settled = false;
    void getStudentAssignmentWorksheetTypes(missing).then((types) => {
      settled = true;
      if (active) setCardWorksheetTypes((current) => ({ ...current, ...types }));
    }).catch((reason) => {
      settled = true;
      missing.forEach((row) => requested.delete(String(row.id)));
      console.warn('Student assignment worksheet types unavailable', reason);
    });
    return () => { active = false; if (!settled) missing.forEach((row) => requested.delete(String(row.id))); };
  }, [assignments]);
  return cardWorksheetTypes;
}
