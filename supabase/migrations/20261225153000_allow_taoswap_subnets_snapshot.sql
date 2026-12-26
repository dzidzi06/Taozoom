-- Allow the central, unpaginated TaoSwap subnet directory snapshot.
-- This is additive: existing market snapshot datasets and rows are preserved.
alter table public.taozoom_market_snapshots
  drop constraint if exists taozoom_market_snapshots_dataset_check;

alter table public.taozoom_market_snapshots
  add constraint taozoom_market_snapshots_dataset_check
  check (dataset = any (array[
    'tao_price',
    'subnet_metrics',
    'subnet_pools',
    'subnet_emissions',
    'taoswap_network_metrics',
    'taoswap_network_history_30d',
    'taoswap_subnets'
  ]::text[]));
