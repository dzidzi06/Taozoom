create or replace view public.taozoom_backup_chain_latest
with (security_invoker = true)
as
select distinct on (dataset, netuid)
  id,
  dataset,
  netuid,
  block_number,
  block_hash,
  captured_at,
  providers,
  provider_count,
  payload
from public.taozoom_chain_snapshots
order by dataset, netuid, captured_at desc, id desc;

revoke all on public.taozoom_backup_chain_latest from anon, authenticated;
grant select on public.taozoom_backup_chain_latest to service_role;

comment on view public.taozoom_backup_chain_latest is
  'Private recovery export view: latest chain snapshot for each dataset/netuid; service_role only.';
