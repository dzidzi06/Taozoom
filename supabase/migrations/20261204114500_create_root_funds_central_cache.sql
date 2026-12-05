create table if not exists public.taozoom_root_funds_cache (
  netuid integer primary key check (netuid between 1 and 65535),
  payload jsonb not null,
  source text not null default 'bittensor.ai',
  captured_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_error text,
  updated_at timestamptz not null default now()
);

create index if not exists taozoom_root_funds_cache_expiry_idx
  on public.taozoom_root_funds_cache (expires_at);

alter table public.taozoom_root_funds_cache enable row level security;

drop policy if exists "Root funds cache is publicly readable" on public.taozoom_root_funds_cache;
create policy "Root funds cache is publicly readable"
  on public.taozoom_root_funds_cache for select to anon, authenticated
  using (true);

grant select on public.taozoom_root_funds_cache to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger
  on public.taozoom_root_funds_cache from anon, authenticated;
