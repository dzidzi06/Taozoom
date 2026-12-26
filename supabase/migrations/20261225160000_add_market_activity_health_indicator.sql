-- Add the verified per-subnet 30-day market activity criterion.
alter table public.taozoom_health_current
  drop constraint if exists taozoom_health_current_indicator_check;
alter table public.taozoom_health_current
  add constraint taozoom_health_current_indicator_check
  check (indicator = any (array[
    'github','owner','lock','miners','burn','api','owner_economics','emission_split','market'
  ]::text[]));

alter table public.taozoom_health_history
  drop constraint if exists taozoom_health_history_indicator_check;
alter table public.taozoom_health_history
  add constraint taozoom_health_history_indicator_check
  check (indicator = any (array[
    'github','owner','lock','miners','burn','api','owner_economics','emission_split','market'
  ]::text[]));
