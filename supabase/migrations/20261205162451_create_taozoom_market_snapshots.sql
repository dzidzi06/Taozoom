create table if not exists public.taozoom_market_snapshots (
  id bigint generated always as identity primary key,
  dataset text not null check (dataset in ('tao_price','subnet_metrics','subnet_pools','subnet_emissions')),
  snapshot_slot timestamptz not null,
  captured_at timestamptz not null default now(),
  row_count integer not null default 0 check (row_count >= 0),
  payload jsonb not null,
  constraint taozoom_market_snapshots_dataset_slot_key unique (dataset, snapshot_slot)
);
comment on table public.taozoom_market_snapshots is 'TaoZoom central historical snapshots collected from already-cached internal API routes; public read, server-only writes.';
create index if not exists taozoom_market_snapshots_dataset_time_idx
  on public.taozoom_market_snapshots (dataset, captured_at desc);
alter table public.taozoom_market_snapshots enable row level security;
drop policy if exists "TaoZoom market snapshots are publicly readable" on public.taozoom_market_snapshots;
create policy "TaoZoom market snapshots are publicly readable"
  on public.taozoom_market_snapshots for select to anon, authenticated using (true);
revoke insert, update, delete, truncate, references, trigger on public.taozoom_market_snapshots from anon, authenticated;
grant select on public.taozoom_market_snapshots to anon, authenticated;
revoke usage, select on sequence public.taozoom_market_snapshots_id_seq from anon, authenticated;
