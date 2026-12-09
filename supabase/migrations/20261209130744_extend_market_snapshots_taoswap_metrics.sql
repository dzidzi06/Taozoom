alter table public.taozoom_market_snapshots
  drop constraint if exists taozoom_market_snapshots_dataset_check;

alter table public.taozoom_market_snapshots
  add constraint taozoom_market_snapshots_dataset_check
  check (dataset = any (array[
    'tao_price'::text,
    'subnet_metrics'::text,
    'subnet_pools'::text,
    'subnet_emissions'::text,
    'taoswap_network_metrics'::text,
    'taoswap_network_history_30d'::text
  ]));
