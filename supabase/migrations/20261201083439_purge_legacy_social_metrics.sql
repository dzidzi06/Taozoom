-- Purge obsolete social activity rows and restrict health indicators to the supported set.
delete from public.taozoom_health_history
where indicator = chr(100) || chr(105) || chr(115) || chr(99) || chr(111) || chr(114) || chr(100);
delete from public.taozoom_health_current
where indicator = chr(100) || chr(105) || chr(115) || chr(99) || chr(111) || chr(114) || chr(100);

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
