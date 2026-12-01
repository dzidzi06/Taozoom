
create table if not exists public.arbos_snapshots (
  id bigint generated always as identity primary key,
  source text not null,
  netuid integer,
  captured_at timestamptz not null default now(),
  payload jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists arbos_snapshots_source_time_idx on public.arbos_snapshots (source, captured_at desc);
create index if not exists arbos_snapshots_netuid_time_idx on public.arbos_snapshots (netuid, captured_at desc);
create index if not exists arbos_snapshots_payload_gin_idx on public.arbos_snapshots using gin (payload);

create table if not exists public.arbos_collector_state (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.arbos_collector_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  netuid integer,
  records_saved integer not null default 0,
  errors jsonb not null default '[]'::jsonb
);

alter table public.arbos_snapshots enable row level security;
alter table public.arbos_collector_state enable row level security;
alter table public.arbos_collector_runs enable row level security;
