-- Count one authenticated browser handoff per file. A started request reserves
-- a slot for 15 minutes; failed requests release it. This protects concurrent
-- Expo exports without claiming that the browser completed a download.
create or replace function public.classio_begin_document_export(
  p_event_id uuid, p_user_id uuid, p_format text, p_document_kind text, p_variant text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_plan_id text;
  v_features jsonb;
  v_limits jsonb;
  v_limit integer;
  v_used integer;
  v_pending integer;
  v_month timestamptz := date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
  v_prior public.classio_document_export_events%rowtype;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;
  if p_event_id is null or p_user_id is null or p_format not in ('pdf', 'docx')
     or p_document_kind not in ('lesson_plan', 'worksheet', 'exam', 'oral_presentation', 'cv', 'cover_letter', 'student_report', 'student_history', 'dashboard_report', 'other')
     or p_variant not in ('full', 'student', 'teacher', 'answers') then
    raise exception 'Invalid document export' using errcode = '22023';
  end if;

  -- Serialize starts for one user and format, including across browser tabs.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text || ':' || p_format, 0));
  select * into v_prior from public.classio_document_export_events where event_id = p_event_id;
  if found then
    if v_prior.actor_user_id = p_user_id and v_prior.format = p_format
       and v_prior.document_kind = p_document_kind and v_prior.variant = p_variant
       and v_prior.status = 'started' and v_prior.started_at > now() - interval '15 minutes' then
      return jsonb_build_object('allowed', true, 'replayed', true);
    end if;
    raise exception 'Export event conflicts with an earlier request' using errcode = '23505';
  end if;

  select coalesce(s.plan_id, p.current_plan, 'free') into v_plan_id
  from public.profiles p left join public.user_subscriptions s
    on s.user_id = p_user_id::text and (s.manual_override is true or lower(coalesce(s.subscription_status, '')) in ('active', 'trialing'))
  where p.user_id = p_user_id::text and coalesce(p.account_status, 'active') = 'active'
  limit 1;
  if v_plan_id is null then
    return jsonb_build_object('allowed', false, 'status', 403, 'reason', 'permission_blocked');
  end if;
  select features_json, limits_json into v_features, v_limits
    from public.plans where id = v_plan_id and active is true limit 1;
  if not found or (p_format = 'pdf' and v_features->>'pdf_export' is distinct from 'true')
     or (p_format = 'docx' and v_features->>'word_export' is distinct from 'true') then
    return jsonb_build_object('allowed', false, 'status', 403, 'reason', 'permission_blocked');
  end if;
  if coalesce(v_limits ->> (case p_format when 'pdf' then 'pdf_exports' else 'word_exports' end), '') !~ '^[0-9]{1,8}$' then
    return jsonb_build_object('allowed', false, 'status', 503, 'reason', 'limit_unconfigured');
  end if;
  v_limit := (v_limits ->> (case p_format when 'pdf' then 'pdf_exports' else 'word_exports' end))::integer;
  select count(*) filter (where status = 'handoff_requested'),
         count(*) filter (where status = 'started' and started_at > now() - interval '15 minutes')
    into v_used, v_pending from public.classio_document_export_events
    where actor_user_id = p_user_id and format = p_format and started_at >= v_month;
  if v_used + v_pending >= v_limit then
    return jsonb_build_object('allowed', false, 'status', 429, 'reason', 'limit_reached',
      'used', v_used, 'pending', v_pending, 'limit', v_limit);
  end if;
  insert into public.classio_document_export_events
    (event_id, actor_user_id, source, format, document_kind, variant, status)
  values (p_event_id, p_user_id, 'expo', p_format, p_document_kind, p_variant, 'started');
  return jsonb_build_object('allowed', true, 'used', v_used, 'pending', v_pending, 'limit', v_limit);
end;
$$;
revoke all on function public.classio_begin_document_export(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.classio_begin_document_export(uuid, uuid, text, text, text) to service_role;
