-- Keep the original teaching material separate from the student assignment.
create table public.classio_oral_assignment_private (
  assignment_id bigint primary key references public.teacher_assignments(id)
    on delete cascade deferrable initially deferred,
  snapshot jsonb not null
);
alter table public.classio_oral_assignment_private enable row level security;
revoke all on public.classio_oral_assignment_private from public, anon, authenticated;

create function public.classio_oral_student_snapshot(original jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', original->'id',
    'oral_data', jsonb_build_object(
      'title', original->'oral_data'->'title',
      'exercise_type', original->'oral_data'->'exercise_type',
      'student_instructions', original->'oral_data'->'student_instructions',
      'max_duration_seconds', original->'oral_data'->'max_duration_seconds',
      'stimulus', case when original->'oral_data'->>'exercise_type' <> 'picture_description'
        then original->'oral_data'->'stimulus' end,
      'picture', case when jsonb_typeof(original->'oral_data'->'picture'->'image_data_url') = 'string'
        then jsonb_build_object('image_data_url', original->'oral_data'->'picture'->'image_data_url') end
    )
  ));
$$;
revoke all on function public.classio_oral_student_snapshot(jsonb) from public, anon, authenticated;

create function public.classio_split_oral_assignment_snapshot()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.assignment_type = 'oral_presentation' and old.assignment_type <> 'oral_presentation' then
      raise exception 'Create oral assignments through the assignment workflow' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.assignment_type = 'oral_presentation' then
    -- Validation and the recording attestation trigger run before this one.
    insert into public.classio_oral_assignment_private (assignment_id, snapshot)
    values (new.id, new.content_snapshot #- '{oral_data,picture,image_data_url}');
    new.content_snapshot := public.classio_oral_student_snapshot(new.content_snapshot);
  end if;
  return new;
end;
$$;
revoke all on function public.classio_split_oral_assignment_snapshot() from public, anon, authenticated;
create trigger zz_classio_split_oral_assignment_snapshot
before insert or update of assignment_type on public.teacher_assignments
for each row execute function public.classio_split_oral_assignment_snapshot();

-- Preserve the original snapshots and timestamps during the backfill.
alter table public.teacher_assignments disable trigger classio_guard_oral_assignment;
alter table public.teacher_assignments disable trigger trg_teacher_assignments_updated_at;
insert into public.classio_oral_assignment_private (assignment_id, snapshot)
select id, content_snapshot #- '{oral_data,picture,image_data_url}'
from public.teacher_assignments where assignment_type = 'oral_presentation';
update public.teacher_assignments set content_snapshot = public.classio_oral_student_snapshot(content_snapshot)
where assignment_type = 'oral_presentation';
alter table public.teacher_assignments enable trigger trg_teacher_assignments_updated_at;
alter table public.teacher_assignments enable trigger classio_guard_oral_assignment;

create function public.classio_oral_assignment_teacher_document(p_assignment_id bigint)
returns jsonb language sql stable security definer set search_path = '' as $$
  select (p.snapshot->'oral_data')
    || case when a.content_snapshot->'oral_data' ? 'picture'
       then jsonb_build_object('picture',
            coalesce(nullif(p.snapshot->'oral_data'->'picture', 'null'::jsonb), '{}'::jsonb)
            || (a.content_snapshot->'oral_data'->'picture'))
       else '{}'::jsonb end
  from public.teacher_assignments a
  join public.classio_oral_assignment_private p on p.assignment_id = a.id
  where a.id = p_assignment_id and a.assignment_type = 'oral_presentation'
    and a.teacher_id = auth.uid();
$$;
revoke all on function public.classio_oral_assignment_teacher_document(bigint) from public, anon;
grant execute on function public.classio_oral_assignment_teacher_document(bigint) to authenticated;

create or replace function public.classio_review_oral_submission(p_attempt_id bigint, p_scores jsonb, p_feedback text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_attempt public.teacher_assignment_attempts%rowtype;
        v_assignment public.teacher_assignments%rowtype;
        v_rubric jsonb; v_criterion jsonb; v_score numeric; v_max numeric:=0; v_total numeric:=0;
        v_key text; v_count integer:=0; v_pct numeric;
begin
  select * into v_attempt from public.teacher_assignment_attempts where id=p_attempt_id for update;
  if not found or v_attempt.teacher_id <> auth.uid() or v_attempt.status <> 'submitted' then
    raise exception 'Oral submission unavailable for review' using errcode='42501';
  end if;
  select * into v_assignment from public.teacher_assignments where id=v_attempt.assignment_id for update;
  if v_assignment.assignment_type <> 'oral_presentation' then raise exception 'Wrong assignment type' using errcode='22023'; end if;
  if not exists (select 1 from public.teacher_student_links l where l.id=v_assignment.link_id
    and l.teacher_id=v_assignment.teacher_id and l.student_id=v_assignment.student_id and l.status='active') then
    raise exception 'Teacher connection inactive' using errcode='42501';
  end if;
  if not exists (select 1 from public.classio_oral_recordings r where r.attempt_id=p_attempt_id
    and r.status='submitted' and r.deleted_at is null and r.expires_at>now()) then
    raise exception 'The audio is no longer available for review' using errcode='22023';
  end if;
  select snapshot->'oral_data'->'rubric' into v_rubric
  from public.classio_oral_assignment_private where assignment_id=v_assignment.id;
  if jsonb_typeof(v_rubric) is distinct from 'array' or jsonb_array_length(v_rubric) not between 2 and 8
     or jsonb_typeof(p_scores) <> 'object' or char_length(coalesce(p_feedback,'')) > 2000 then
    raise exception 'Invalid rubric or feedback' using errcode='22023';
  end if;
  for v_criterion in select value from jsonb_array_elements(v_rubric) loop
    v_key := v_criterion->>'id';
    if v_key is null or not p_scores ? v_key or (v_criterion->>'max_score') !~ '^([1-9]|1[0-9]|20)$'
       or (p_scores->>v_key) !~ '^[0-9]+(\.[0-9])?$' then
      raise exception 'Every criterion needs a valid score' using errcode='22023';
    end if;
    v_score := (p_scores->>v_key)::numeric;
    if v_score > (v_criterion->>'max_score')::numeric then raise exception 'Score exceeds rubric maximum' using errcode='22023'; end if;
    v_total := v_total+v_score; v_max := v_max+(v_criterion->>'max_score')::numeric; v_count:=v_count+1;
  end loop;
  if (select count(*) from jsonb_object_keys(p_scores)) <> v_count then raise exception 'Unexpected rubric criterion' using errcode='22023'; end if;
  v_pct := round(100*v_total/nullif(v_max,0),1);
  perform set_config('classio.oral_rpc','authorized',true);
  update public.teacher_assignment_attempts set status='graded',score_pct=v_pct,
    submission_payload=jsonb_build_object('rubric_scores',p_scores,'rubric',v_rubric),
    teacher_feedback=coalesce(p_feedback,''),graded_at=now(),completed_at=now(),updated_at=now()
    where id=p_attempt_id;
  update public.teacher_assignments set status='graded',score_pct=v_pct,graded_at=now(),completed_at=now(),updated_at=now()
    where id=v_attempt.assignment_id;
  return jsonb_build_object('score_pct',v_pct,'attempt_id',p_attempt_id);
end; $$;
revoke all on function public.classio_review_oral_submission(bigint,jsonb,text) from public,anon;
grant execute on function public.classio_review_oral_submission(bigint,jsonb,text) to authenticated;
