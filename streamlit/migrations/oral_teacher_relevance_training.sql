begin;

alter table public.classio_teacher_relevance_feedback
  drop constraint if exists classio_teacher_relevance_feedback_resource_type_check;
alter table public.classio_teacher_relevance_feedback
  add constraint classio_teacher_relevance_feedback_resource_type_check
  check (resource_type in ('plan', 'worksheet', 'exam', 'video', 'oral_presentation'));

-- Only active, public, topic-linked judgments are eligible for supervised affinity.
-- Use the exposure's typed metadata and omit student identifiers and resource content.
create or replace view public.classio_teacher_topic_negative_samples
with (security_invoker = true) as
select f.teacher_id, f.resource_type as resource_kind, f.resource_id as resource_record_id,
       f.topic_id as learning_program_topic_id, e.recommendation_bucket,
       e.recommendation_focus_kind, f.updated_at as created_at
from public.classio_teacher_relevance_feedback f
join public.resource_exposures e on e.exposure_id = f.exposure_id
  and e.teacher_id = f.teacher_id::text
  and e.resource_type = f.resource_type and e.resource_id = f.resource_id
  and e.learning_program_topic_id = f.topic_id
where f.active and f.reason = 'wrong_topic' and f.resource_is_public
  and f.topic_id is not null and e.exposure_type = 'teacher_resource_recommendation'
  and not exists (
    select 1 from public.resource_exposure_events o
    where o.exposure_id = f.exposure_id and o.event_type = 'assigned'
  )
  and case f.resource_type
    when 'plan' then exists (select 1 from public.lesson_plans r where r.id::text = f.resource_id and r.is_public and r.status is distinct from 'archived')
    when 'worksheet' then exists (select 1 from public.worksheets r where r.id::text = f.resource_id and r.is_public and r.status is distinct from 'archived')
    when 'exam' then exists (select 1 from public.quick_exams r where r.id::text = f.resource_id and r.is_public and r.status is distinct from 'archived')
    when 'video' then exists (select 1 from public.videos r where r.id::text = f.resource_id and r.is_public and r.status is distinct from 'archived')
    when 'oral_presentation' then exists (select 1 from public.oral_presentations r where r.id::text = f.resource_id and r.is_public and r.status = 'active')
    else false
  end;

revoke all on public.classio_teacher_topic_negative_samples from public, anon, authenticated;
grant select on public.classio_teacher_topic_negative_samples to service_role;
commit;
