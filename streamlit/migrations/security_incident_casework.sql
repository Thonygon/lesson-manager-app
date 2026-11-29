-- Internal casework for Help reports classified as security incidents.
-- Keep investigation notes separate from the reporter-visible ticket response.
create table if not exists public.classio_security_incident_cases (
  ticket_id uuid primary key references public.classio_help_tickets(id) on delete cascade,
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  phase text not null check (phase in ('triage', 'investigating', 'contained', 'resolved')),
  owner_id uuid not null references auth.users(id) on delete restrict,
  first_triaged_at timestamptz not null default now(),
  next_review_at timestamptz not null,
  resolved_at timestamptz,
  decision text check (decision is null or char_length(decision) between 10 and 1000),
  updated_at timestamptz not null default now(),
  check ((phase = 'resolved') = (resolved_at is not null)),
  check (phase <> 'resolved' or decision is not null)
);
create table if not exists public.classio_security_incident_events (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.classio_security_incident_cases(ticket_id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete restrict,
  severity text not null,
  phase text not null,
  note text not null check (char_length(note) between 10 and 1000),
  decision text,
  created_at timestamptz not null default now()
);
create index if not exists classio_security_incident_events_ticket_idx
  on public.classio_security_incident_events(ticket_id, created_at desc);
create index if not exists classio_security_incident_cases_review_idx
  on public.classio_security_incident_cases(next_review_at) where resolved_at is null;
alter table public.classio_security_incident_cases enable row level security;
alter table public.classio_security_incident_events enable row level security;
revoke all on public.classio_security_incident_cases, public.classio_security_incident_events from public, anon, authenticated;
grant select on public.classio_security_incident_cases, public.classio_security_incident_events to authenticated;
grant usage, select on sequence public.classio_security_incident_events_id_seq to authenticated;
create policy classio_security_incident_cases_staff_read on public.classio_security_incident_cases
  for select to authenticated using (public.classio_help_is_staff());
create policy classio_security_incident_events_staff_read on public.classio_security_incident_events
  for select to authenticated using (public.classio_help_is_staff());

create or replace function public.classio_record_security_incident(
  p_ticket_id uuid, p_severity text, p_phase text, p_note text, p_decision text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := now();
  v_note text := btrim(coalesce(p_note, ''));
  v_decision text := nullif(btrim(coalesce(p_decision, '')), '');
begin
  if auth.uid() is null or not public.classio_help_is_staff() then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.classio_help_tickets t where t.id = p_ticket_id and t.kind = 'security_incident')
     or p_severity not in ('low', 'medium', 'high', 'critical')
     or p_phase not in ('triage', 'investigating', 'contained', 'resolved')
     or char_length(v_note) not between 10 and 1000
     or (v_decision is not null and char_length(v_decision) not between 10 and 1000)
     or (p_phase = 'resolved' and v_decision is null) then
    raise exception 'Invalid incident case update' using errcode = '22023';
  end if;
  insert into public.classio_security_incident_cases
    (ticket_id, severity, phase, owner_id, first_triaged_at, next_review_at, resolved_at, decision, updated_at)
  values (p_ticket_id, p_severity, p_phase, auth.uid(), v_now, v_now + interval '24 hours',
    case when p_phase = 'resolved' then v_now else null end, v_decision, v_now)
  on conflict (ticket_id) do update set
    severity = excluded.severity, phase = excluded.phase,
    next_review_at = case when excluded.phase = 'resolved' then public.classio_security_incident_cases.next_review_at else v_now + interval '24 hours' end,
    resolved_at = excluded.resolved_at, decision = excluded.decision, updated_at = v_now;
  insert into public.classio_security_incident_events(ticket_id, actor_id, severity, phase, note, decision)
  values (p_ticket_id, auth.uid(), p_severity, p_phase, v_note, v_decision);
end;
$$;
revoke all on function public.classio_record_security_incident(uuid, text, text, text, text) from public, anon;
grant execute on function public.classio_record_security_incident(uuid, text, text, text, text) to authenticated;
