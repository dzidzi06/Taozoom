-- Retire the obsolete X/Twitter health criterion and its identity map.
-- Apply only after the updated taozoom-collector Edge Function is deployed.
delete from public.taozoom_health_current where indicator = 'x';
delete from public.taozoom_health_history where indicator = 'x';

alter table public.taozoom_health_current
  drop constraint if exists taozoom_health_current_indicator_check;
alter table public.taozoom_health_current
  add constraint taozoom_health_current_indicator_check
  check (indicator = any (array[
    'github','owner','lock','miners','burn','api','owner_economics','emission_split'
  ]::text[]));

alter table public.taozoom_health_history
  drop constraint if exists taozoom_health_history_indicator_check;
alter table public.taozoom_health_history
  add constraint taozoom_health_history_indicator_check
  check (indicator = any (array[
    'github','owner','lock','miners','burn','api','owner_economics','emission_split'
  ]::text[]));

drop table if exists public.taozoom_social_account_map;
