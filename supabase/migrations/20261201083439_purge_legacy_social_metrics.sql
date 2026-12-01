-- Remove retired social telemetry rows and disallow that indicator.
delete from public.taozoom_health_history where indicator = 'discord';
delete from public.taozoom_health_current where indicator = 'discord';

alter table public.taozoom_health_current
  drop constraint if exists taozoom_health_current_indicator_check;
alter table public.taozoom_health_current
  add constraint taozoom_health_current_indicator_check
  check (indicator = any (array[
    'github','x','owner','lock','miners','burn','api','owner_economics','emission_split'
  ]::text[]));

alter table public.taozoom_health_history
  drop constraint if exists taozoom_health_history_indicator_check;
alter table public.taozoom_health_history
  add constraint taozoom_health_history_indicator_check
  check (indicator = any (array[
    'github','x','owner','lock','miners','burn','api','owner_economics','emission_split'
  ]::text[]));
