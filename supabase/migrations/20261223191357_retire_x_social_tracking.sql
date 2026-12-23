-- Retire the obsolete X account tracking path.
-- The application no longer collects, stores, or exposes X account data.
ALTER TABLE public.taozoom_health_current
  DROP CONSTRAINT IF EXISTS taozoom_health_current_indicator_check;
ALTER TABLE public.taozoom_health_current
  ADD CONSTRAINT taozoom_health_current_indicator_check
  CHECK (indicator = ANY (ARRAY[
    'github','owner','lock','miners','burn','api','owner_economics','emission_split'
  ]::text[]));

ALTER TABLE public.taozoom_health_history
  DROP CONSTRAINT IF EXISTS taozoom_health_history_indicator_check;
ALTER TABLE public.taozoom_health_history
  ADD CONSTRAINT taozoom_health_history_indicator_check
  CHECK (indicator = ANY (ARRAY[
    'github','owner','lock','miners','burn','api','owner_economics','emission_split'
  ]::text[]));

DROP TABLE IF EXISTS public.taozoom_social_account_map;
