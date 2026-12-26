-- NULL means automatic classification. Existing ownership and visibility policies still apply.
DO $$
DECLARE resource_table text;
BEGIN
  FOREACH resource_table IN ARRAY ARRAY['lesson_plans','worksheets','quick_exams','oral_presentations','videos','learning_programs']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS season_override text
      CHECK (season_override IN (''none'',''christmas'',''halloween'',''valentines-day'',''easter'',''new-year'',''back-to-school''))', resource_table);
  END LOOP;
END $$;
NOTIFY pgrst, 'reload schema';
