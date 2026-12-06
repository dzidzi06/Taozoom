alter table public.taozoom_chain_snapshots
  drop constraint if exists taozoom_chain_snapshots_dataset_check;
alter table public.taozoom_chain_snapshots
  add constraint taozoom_chain_snapshots_dataset_check
  check (dataset in (
    'alpha_prices','block_emission','dynamic_info','emission_weights',
    'root_baskets','root_basket_flows','root_basket_history','rpc_health',
    'tao_usd_price','chain_events','chain_activity'
  ));
create index if not exists taozoom_chain_activity_block_idx
  on public.taozoom_chain_snapshots (block_number desc)
  where dataset = 'chain_activity';
