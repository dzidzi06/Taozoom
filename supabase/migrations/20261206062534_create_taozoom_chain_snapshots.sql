create table public.taozoom_chain_snapshots (
  id bigint generated always as identity primary key,
  dataset text not null check (dataset in ('alpha_prices','dynamic_info','emission_weights','root_baskets','rpc_health')),
  netuid integer not null default -1 check (netuid between -1 and 65535),
  block_number bigint not null,
  block_hash text not null,
  captured_at timestamptz not null default now(),
  providers text[] not null default '{}',
  provider_count smallint not null default 0 check (provider_count between 0 and 3),
  payload jsonb not null,
  constraint taozoom_chain_snapshots_unique unique (dataset, netuid, block_hash)
);
create index taozoom_chain_snapshots_latest_idx on public.taozoom_chain_snapshots (dataset, netuid, captured_at desc);
create index taozoom_chain_snapshots_block_idx on public.taozoom_chain_snapshots (block_number desc);
alter table public.taozoom_chain_snapshots enable row level security;
create policy "Public can read verified TaoZoom chain snapshots"
  on public.taozoom_chain_snapshots for select to anon, authenticated using (true);
grant select on public.taozoom_chain_snapshots to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.taozoom_chain_snapshots from anon, authenticated, public;
revoke all on sequence public.taozoom_chain_snapshots_id_seq from anon, authenticated, public;