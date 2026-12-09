create table if not exists public.taozoom_subnet_details (
  netuid integer primary key check (netuid >= 0 and netuid <= 999),
  payload jsonb,
  captured_at timestamptz,
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  source text not null default 'api.taoswap.org'
);

create index if not exists taozoom_subnet_details_freshness_idx
  on public.taozoom_subnet_details (last_success_at desc);

alter table public.taozoom_subnet_details enable row level security;

drop policy if exists "Public can read subnet detail snapshots" on public.taozoom_subnet_details;
create policy "Public can read subnet detail snapshots"
  on public.taozoom_subnet_details for select
  to anon, authenticated using (true);

revoke all on public.taozoom_subnet_details from anon, authenticated;
grant select on public.taozoom_subnet_details to anon, authenticated;
grant select, insert, update, delete on public.taozoom_subnet_details to service_role;

comment on table public.taozoom_subnet_details is
  'Latest persisted Taoswap detail payload per subnet; last valid payload is retained when a refresh fails.';
