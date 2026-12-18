-- Read-only inventory for a verified, active erasure ticket. Provide its number
-- with SET LOCAL classio.erasure_ticket_number in a READ ONLY transaction.
-- A missing, closed or unrelated ticket returns no rows.
with request as (
  select reporter_id as user_id, reporter_id::text as user_key
  from public.classio_help_tickets
  where ticket_number = nullif(current_setting('classio.erasure_ticket_number', true), '')::bigint
    and kind = 'privacy_rights'
    and privacy_scope = 'erasure'
    and status in ('open', 'triaged', 'in_progress')
), linked_students as (
  select student.user_id as teacher_id, student.student
  from public.students student
  join request on student.linked_student_user_id = request.user_id
), related_audio as (
  select recording.object_path
  from public.classio_oral_recordings recording
  cross join request
  where recording.student_id = request.user_id or recording.teacher_id = request.user_id
)
select inventory.family, inventory.source, inventory.records
from request
cross join lateral (
  select 'identity' as family, 'auth.users' as source, count(*) as records
  from auth.users where id = request.user_id
  union all select 'identity', 'profiles', count(*)
  from public.profiles where user_id = request.user_key
  union all select 'teaching records', 'students: owned', count(*)
  from public.students where user_id = request.user_id
  union all select 'teaching records', 'students: linked', count(*)
  from linked_students
  union all select 'teaching records', 'classes: owned', count(*)
  from public.classes where user_id = request.user_id
  union all select 'teaching records', 'classes: linked', count(*)
  from public.classes lesson where exists (
    select 1 from linked_students where teacher_id = lesson.user_id and student = lesson.student
  )
  union all select 'teaching records', 'payments: owned', count(*)
  from public.payments where user_id = request.user_id
  union all select 'teaching records', 'payments: linked', count(*)
  from public.payments payment where exists (
    select 1 from linked_students where teacher_id = payment.user_id and student = payment.student
  )
  union all select 'learning records', 'teacher_assignments', count(*)
  from public.teacher_assignments where teacher_id = request.user_id or student_id = request.user_id
  union all select 'learning records', 'teacher_assignment_attempts', count(*)
  from public.teacher_assignment_attempts where teacher_id = request.user_id or student_id = request.user_id
  union all select 'learning records', 'practice_sessions', count(*)
  from public.practice_sessions where user_id = request.user_id
  union all select 'support and rights', 'classio_help_tickets', count(*)
  from public.classio_help_tickets where reporter_id = request.user_id
  union all select 'legal acceptance', 'classio_legal_acceptances', count(*)
  from public.classio_legal_acceptances where user_id = request.user_id
  union all select 'telemetry', 'classio_ai_operations', count(*)
  from public.classio_ai_operations where actor_user_id = request.user_id
  union all select 'telemetry', 'classio_document_export_events', count(*)
  from public.classio_document_export_events where actor_user_id = request.user_id
  union all select 'recordings', 'classio_oral_recordings', count(*) from related_audio
  union all select 'recordings', 'classio_oral_audio_deletion_jobs: pending', count(*)
  from public.classio_oral_audio_deletion_jobs job
  where job.deleted_at is null
    and (starts_with(job.object_path, request.user_key || '/')
      or exists (select 1 from related_audio where object_path = job.object_path))
  union all
  select 'storage', bucket.name, count(object.name)
  from (values ('avatars'), ('branding'), ('classio-help-screenshots'), ('classio-oral-audio')) as bucket(name)
  left join storage.objects object on object.bucket_id = bucket.name
    and (starts_with(object.name, request.user_key || '/')
      or (bucket.name = 'classio-oral-audio'
        and exists (select 1 from related_audio where object_path = object.name)))
  group by bucket.name
) inventory
order by inventory.family, inventory.source;
