-- The original plan seeds predate Word exports. Fill only absent Word fields
-- on Classio's four standard plans; preserve every explicit Admin override.
-- Custom plans remain fail-closed until an administrator configures them.
update public.plans as p
set features_json = case
      when p.features_json ? 'word_export' then p.features_json
      else jsonb_set(p.features_json, '{word_export}', coalesce(p.features_json->'pdf_export', 'false'::jsonb), true)
    end,
    limits_json = case
      when p.limits_json ? 'word_exports' then p.limits_json
      else jsonb_set(p.limits_json, '{word_exports}', to_jsonb(defaults.word_limit), true)
    end,
    updated_at = now()
from (values
  ('free', 3),
  ('teacher_pro', 100),
  ('school', 1000),
  ('beta_lifetime', 500)
) as defaults(plan_id, word_limit)
where p.id = defaults.plan_id
  and (not p.features_json ? 'word_export' or not p.limits_json ? 'word_exports');
