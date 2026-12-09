create or replace view public.taozoom_market_latest
with (security_invoker = true)
as
select distinct on (dataset)
  id,
  dataset,
  snapshot_slot,
  captured_at,
  row_count,
  payload
from public.taozoom_market_snapshots
order by dataset, snapshot_slot desc, id desc;

revoke all on public.taozoom_market_latest from anon, authenticated;
grant select on public.taozoom_market_latest to service_role;

comment on view public.taozoom_market_latest is
  'Private latest market snapshot per dataset for health monitoring and recovery exports.';
