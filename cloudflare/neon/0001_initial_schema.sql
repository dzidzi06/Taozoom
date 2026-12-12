-- TaoZoom initial PostgreSQL schema for isolated Neon preview.
-- Apply only to a newly-created Neon project using its owner/admin connection.
-- No Supabase extensions, Vault, pg_cron, net.http, or production secrets are used.
-- The Worker is the only public entry point; do not expose this database to browsers.

begin;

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

create table if not exists public.taozoom_collector_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  netuid integer,
  records_saved integer not null default 0,
  errors jsonb not null default '[]'::jsonb,
  status text not null default 'running'
    check (status in ('running','success','partial','failed'))
);
create table if not exists public.taozoom_collector_state (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.taozoom_health_current (
  netuid integer not null check (netuid between 0 and 999),
  indicator text not null check (indicator in ('github','x','owner','lock','miners','burn','api','owner_economics','emission_split')),
  status text not null default 'unknown' check (status in ('red','yellow','green','unknown')),
  value jsonb not null default '{}'::jsonb,
  source text,
  observed_at timestamptz,
  verified_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (netuid, indicator)
);
create table if not exists public.taozoom_health_history (
  id bigint generated always as identity primary key,
  netuid integer not null check (netuid between 0 and 999),
  indicator text not null check (indicator in ('github','x','owner','lock','miners','burn','api','owner_economics','emission_split')),
  status text not null check (status in ('red','yellow','green','unknown')),
  value jsonb not null default '{}'::jsonb,
  source text,
  observed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists taozoom_health_history_netuid_created_idx
  on public.taozoom_health_history (netuid, created_at desc);

create table if not exists public.taozoom_owner_capture_cache (
  netuid integer primary key check (netuid between 1 and 999),
  owner_coldkey text not null,
  source text not null default 'metagraph.sh owner-capture · SubtensorModule.SubnetOwner',
  confirmed_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.taozoom_owner_identity_history (
  id bigint generated always as identity primary key,
  netuid integer not null check (netuid between 1 and 999),
  owner_coldkey text not null,
  event_type text not null check (event_type in ('baseline','first_seen','owner_changed')),
  previous_owner_coldkey text,
  source text not null,
  observed_at timestamptz not null default now(),
  unique (netuid, owner_coldkey, event_type, observed_at)
);
create index if not exists taozoom_owner_identity_history_netuid_observed_idx
  on public.taozoom_owner_identity_history (netuid, observed_at desc);

create table if not exists public.taozoom_social_account_map (
  netuid integer primary key check (netuid between 1 and 999),
  x_url text,
  x_handle text,
  x_source_url text,
  x_verified boolean not null default false,
  updated_at timestamptz not null default now()
);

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

create table if not exists public.taozoom_root_cache_locks (
  netuid integer primary key check (netuid between 1 and 65535),
  locked_until timestamptz not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.taozoom_root_funds_history (
  id bigint generated always as identity primary key,
  netuid integer not null check (netuid between 1 and 65535),
  captured_at timestamptz not null,
  total_realizable_tao_rao numeric(40,0),
  total_spot_tao_rao numeric(40,0),
  fund_count integer not null default 0,
  payload jsonb not null,
  constraint taozoom_root_funds_history_netuid_captured_unique unique (netuid, captured_at)
);
create index if not exists taozoom_root_funds_history_netuid_time_idx
  on public.taozoom_root_funds_history (netuid, captured_at desc);
create index if not exists taozoom_root_funds_history_time_idx
  on public.taozoom_root_funds_history (captured_at desc);

create table if not exists public.taozoom_market_snapshots (
  id bigint generated always as identity primary key,
  dataset text not null check (dataset in (
    'tao_price','subnet_metrics','subnet_pools','subnet_emissions',
    'taoswap_network_metrics','taoswap_network_history_30d'
  )),
  snapshot_slot timestamptz not null,
  captured_at timestamptz not null default now(),
  row_count integer not null default 0 check (row_count >= 0),
  payload jsonb not null,
  constraint taozoom_market_snapshots_dataset_slot_key unique (dataset, snapshot_slot)
);
create index if not exists taozoom_market_snapshots_dataset_time_idx
  on public.taozoom_market_snapshots (dataset, captured_at desc);

create table if not exists public.taozoom_chain_snapshots (
  id bigint generated always as identity primary key,
  dataset text not null check (dataset in (
    'alpha_prices','block_emission','dynamic_info','emission_weights',
    'root_baskets','root_basket_flows','root_basket_history','rpc_health',
    'tao_usd_price','chain_events','chain_activity'
  )),
  netuid integer not null default -1 check (netuid between -1 and 65535),
  block_number bigint not null,
  block_hash text not null,
  captured_at timestamptz not null default now(),
  providers text[] not null default '{}',
  provider_count smallint not null default 0 check (provider_count between 0 and 5),
  payload jsonb not null,
  constraint taozoom_chain_snapshots_unique unique (dataset, netuid, block_hash)
);
create index if not exists taozoom_chain_snapshots_latest_idx
  on public.taozoom_chain_snapshots (dataset, netuid, captured_at desc);
create index if not exists taozoom_chain_snapshots_block_idx
  on public.taozoom_chain_snapshots (block_number desc);
create index if not exists taozoom_chain_snapshots_latest_cover_idx
  on public.taozoom_chain_snapshots (dataset, netuid, captured_at desc, id desc)
  include (provider_count);
create index if not exists taozoom_chain_events_block_idx
  on public.taozoom_chain_snapshots (block_number desc)
  where dataset = 'chain_events';
create index if not exists taozoom_chain_activity_block_idx
  on public.taozoom_chain_snapshots (block_number desc)
  where dataset = 'chain_activity';
create index if not exists taozoom_chain_activity_capture_idx
  on public.taozoom_chain_snapshots (captured_at desc)
  where dataset = 'chain_activity';

create table if not exists public.taozoom_subnet_details (
  netuid integer primary key check (netuid between 0 and 999),
  payload jsonb,
  captured_at timestamptz,
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  source text not null default 'api.taoswap.org'
);
create index if not exists taozoom_subnet_details_freshness_idx
  on public.taozoom_subnet_details (last_success_at desc);

create or replace view public.taozoom_market_latest as
select distinct on (dataset)
  id, dataset, snapshot_slot, captured_at, row_count, payload
from public.taozoom_market_snapshots
order by dataset, snapshot_slot desc, id desc;

create or replace view public.taozoom_backup_chain_latest as
select distinct on (dataset, netuid)
  id, dataset, netuid, block_number, block_hash, captured_at,
  providers, provider_count, payload
from public.taozoom_chain_snapshots
order by dataset, netuid, captured_at desc, id desc;

create or replace function public.taozoom_root_cache_try_lock(
  p_netuid integer, p_ttl_seconds integer default 30
) returns boolean
language plpgsql
set search_path = public
as $$
declare acquired integer;
begin
  insert into public.taozoom_root_cache_locks(netuid,locked_until,updated_at)
  values (
    p_netuid,
    now() + make_interval(secs => greatest(10, least(p_ttl_seconds,120))),
    now()
  )
  on conflict(netuid) do update
    set locked_until=excluded.locked_until, updated_at=now()
    where public.taozoom_root_cache_locks.locked_until < now()
  returning 1 into acquired;
  return coalesce(acquired=1,false);
end;
$$;

create or replace function public.taozoom_root_cache_release_lock(p_netuid integer)
returns void
language sql
set search_path = public
as $$
  delete from public.taozoom_root_cache_locks where netuid=p_netuid;
$$;

create or replace function public.taozoom_root_history_summary(p_days integer default 7)
returns table (
  netuid integer, latest_at timestamptz, latest_realizable_tao numeric,
  latest_spot_tao numeric, latest_fund_count integer, day1_at timestamptz,
  day1_realizable_tao numeric, week1_at timestamptz,
  week1_realizable_tao numeric, snapshots_7d integer
)
language sql stable
set search_path = ''
as $$
  with latest as (
    select distinct on (h.netuid)
      h.netuid, h.captured_at, h.total_realizable_tao_rao,
      h.total_spot_tao_rao, h.fund_count
    from public.taozoom_root_funds_history h
    order by h.netuid, h.captured_at desc
  )
  select
    l.netuid, l.captured_at,
    l.total_realizable_tao_rao / 1000000000,
    l.total_spot_tao_rao / 1000000000,
    l.fund_count, d.captured_at,
    d.total_realizable_tao_rao / 1000000000,
    w.captured_at,
    w.total_realizable_tao_rao / 1000000000,
    coalesce(c.snapshots_7d, 0)::integer
  from latest l
  left join lateral (
    select h.captured_at, h.total_realizable_tao_rao
    from public.taozoom_root_funds_history h
    where h.netuid=l.netuid and h.captured_at <= now()-interval '24 hours'
    order by h.captured_at desc limit 1
  ) d on true
  left join lateral (
    select h.captured_at, h.total_realizable_tao_rao
    from public.taozoom_root_funds_history h
    where h.netuid=l.netuid
      and h.captured_at <= now()-make_interval(days=>greatest(1,least(coalesce(p_days,7),30)))
    order by h.captured_at desc limit 1
  ) w on true
  left join lateral (
    select count(*) as snapshots_7d
    from public.taozoom_root_funds_history h
    where h.netuid=l.netuid and h.captured_at >= now()-interval '7 days'
  ) c on true
  order by l.netuid;
$$;

create or replace function public.taozoom_root_validator_flow_summary(p_days integer default 7)
returns table (
  netuid integer, accumulators_24h integer, distributors_24h integer,
  matched_24h integer, accumulators_7d integer, distributors_7d integer,
  matched_7d integer
)
language sql stable
set search_path = ''
as $$
with latest as (
  select distinct on (h.netuid) h.netuid, h.captured_at, h.payload
  from public.taozoom_root_funds_history h
  order by h.netuid, h.captured_at desc
),
comparisons as (
  select l.netuid, l.payload latest_payload,
    d.captured_at day1_at, d.payload day1_payload,
    w.captured_at week1_at, w.payload week1_payload
  from latest l
  left join lateral (
    select h.captured_at,h.payload from public.taozoom_root_funds_history h
    where h.netuid=l.netuid and h.captured_at<=now()-interval '24 hours'
    order by h.captured_at desc limit 1
  ) d on true
  left join lateral (
    select h.captured_at,h.payload from public.taozoom_root_funds_history h
    where h.netuid=l.netuid
      and h.captured_at<=now()-make_interval(days=>greatest(1,least(coalesce(p_days,7),30)))
    order by h.captured_at desc limit 1
  ) w on true
)
select c.netuid,
  case when c.day1_at is null then null else coalesce(d24.accumulators,0)::integer end,
  case when c.day1_at is null then null else coalesce(d24.distributors,0)::integer end,
  case when c.day1_at is null then null else coalesce(d24.matched,0)::integer end,
  case when c.week1_at is null then null else coalesce(d7.accumulators,0)::integer end,
  case when c.week1_at is null then null else coalesce(d7.distributors,0)::integer end,
  case when c.week1_at is null then null else coalesce(d7.matched,0)::integer end
from comparisons c
left join lateral (
  select
    count(*) filter (where nullif(cur.fund->>'alpha_rao','')::numeric > nullif(prev.fund->>'alpha_rao','')::numeric) accumulators,
    count(*) filter (where nullif(cur.fund->>'alpha_rao','')::numeric < nullif(prev.fund->>'alpha_rao','')::numeric) distributors,
    count(*) matched
  from jsonb_array_elements(coalesce(c.latest_payload->'funds','[]'::jsonb)) cur(fund)
  join jsonb_array_elements(coalesce(c.day1_payload->'funds','[]'::jsonb)) prev(fund)
    on cur.fund->>'hotkey'=prev.fund->>'hotkey'
  where nullif(cur.fund->>'alpha_rao','') is not null
    and nullif(prev.fund->>'alpha_rao','') is not null
) d24 on true
left join lateral (
  select
    count(*) filter (where nullif(cur.fund->>'alpha_rao','')::numeric > nullif(prev.fund->>'alpha_rao','')::numeric) accumulators,
    count(*) filter (where nullif(cur.fund->>'alpha_rao','')::numeric < nullif(prev.fund->>'alpha_rao','')::numeric) distributors,
    count(*) matched
  from jsonb_array_elements(coalesce(c.latest_payload->'funds','[]'::jsonb)) cur(fund)
  join jsonb_array_elements(coalesce(c.week1_payload->'funds','[]'::jsonb)) prev(fund)
    on cur.fund->>'hotkey'=prev.fund->>'hotkey'
  where nullif(cur.fund->>'alpha_rao','') is not null
    and nullif(prev.fund->>'alpha_rao','') is not null
) d7 on true
order by c.netuid;
$$;

create or replace function public.taozoom_get_owner_chain_events(
  p_netuid integer, p_owner text, p_limit integer default 100,
  p_start_ms bigint default null, p_end_ms bigint default null,
  p_before_block bigint default null, p_before_event_index integer default null
)
returns table (event jsonb, block_number bigint, block_hash text, timestamp_ms bigint)
language sql stable
set search_path = public
as $$
  select e as event, s.block_number, s.block_hash,
    nullif(s.payload->>'timestamp_ms','')::bigint as timestamp_ms
  from public.taozoom_chain_snapshots s
  cross join lateral jsonb_array_elements(s.payload->'events') e
  where s.dataset='chain_activity'
    and s.captured_at>=now()-interval '7 days'
    and (
      (
        nullif(e->>'netuid','')::integer=p_netuid
        and (
          e->>'signer'=p_owner or e->'args'->>'coldkey'=p_owner
          or e->'args'->>'owner'=p_owner or e->'args'->>'hotkey'=p_owner
        )
      )
      or (
        e->>'category'='tao_transfer'
        and (
          e->'args'->>'from'=p_owner or e->'args'->>'to'=p_owner
          or e->>'signer'=p_owner
        )
        and e->>'extrinsic_index' is not null
        and exists (
          select 1 from jsonb_array_elements(s.payload->'events') stake
          where stake->>'extrinsic_index'=e->>'extrinsic_index'
            and nullif(stake->>'netuid','')::integer=p_netuid
            and stake->>'category' in ('stake_buy','stake_sell')
        )
      )
    )
    and (p_start_ms is null or nullif(s.payload->>'timestamp_ms','')::bigint>=p_start_ms)
    and (p_end_ms is null or nullif(s.payload->>'timestamp_ms','')::bigint<=p_end_ms)
    and (
      p_before_block is null or s.block_number<p_before_block
      or (s.block_number=p_before_block and p_before_event_index is not null
        and (e->>'event_index')::integer<p_before_event_index)
    )
  order by timestamp_ms desc nulls last, s.block_number desc, (e->>'event_index')::integer desc
  limit least(greatest(coalesce(p_limit,100),1),101);
$$;

-- Neon is private behind Cloudflare. These group roles are intentionally NOLOGIN.
-- Create separate LOGIN roles in Neon Console and grant the matching group role.
do $$
begin
  if not exists (select 1 from pg_roles where rolname='taozoom_reader') then
    create role taozoom_reader nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname='taozoom_writer') then
    create role taozoom_writer nologin;
  end if;
end $$;

grant usage on schema public to taozoom_reader, taozoom_writer;
grant select on all tables in schema public to taozoom_reader;
grant select, insert, update, delete on all tables in schema public to taozoom_writer;
grant usage, select on all sequences in schema public to taozoom_writer;
alter default privileges in schema public grant select on tables to taozoom_reader;
alter default privileges in schema public grant select, insert, update, delete on tables to taozoom_writer;
alter default privileges in schema public grant usage, select on sequences to taozoom_writer;
revoke all on function public.taozoom_root_cache_try_lock(integer,integer) from public;
revoke all on function public.taozoom_root_cache_release_lock(integer) from public;
revoke all on function public.taozoom_root_history_summary(integer) from public;
revoke all on function public.taozoom_root_validator_flow_summary(integer) from public;
revoke all on function public.taozoom_get_owner_chain_events(integer,text,integer,bigint,bigint,bigint,integer) from public;
grant execute on function public.taozoom_root_cache_try_lock(integer,integer) to taozoom_writer;
grant execute on function public.taozoom_root_cache_release_lock(integer) to taozoom_writer;
grant execute on function public.taozoom_root_history_summary(integer) to taozoom_reader, taozoom_writer;
grant execute on function public.taozoom_root_validator_flow_summary(integer) to taozoom_reader, taozoom_writer;
grant execute on function public.taozoom_get_owner_chain_events(integer,text,integer,bigint,bigint,bigint,integer) to taozoom_writer;

commit;
