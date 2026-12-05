create table if not exists public.taozoom_root_funds_history (
  id bigint generated always as identity primary key,
  netuid integer not null check (netuid between 1 and 131),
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

alter table public.taozoom_root_funds_history enable row level security;
revoke all on public.taozoom_root_funds_history from anon, authenticated;
grant select, insert on public.taozoom_root_funds_history to service_role;
grant usage, select on sequence public.taozoom_root_funds_history_id_seq to service_role;

create or replace function public.taozoom_root_history_summary(p_days integer default 7)
returns table (
  netuid integer,
  latest_at timestamptz,
  latest_realizable_tao numeric,
  latest_spot_tao numeric,
  latest_fund_count integer,
  day1_at timestamptz,
  day1_realizable_tao numeric,
  week1_at timestamptz,
  week1_realizable_tao numeric,
  snapshots_7d integer
)
language sql
stable
security invoker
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
    l.netuid,
    l.captured_at,
    l.total_realizable_tao_rao / 1000000000,
    l.total_spot_tao_rao / 1000000000,
    l.fund_count,
    d.captured_at,
    d.total_realizable_tao_rao / 1000000000,
    w.captured_at,
    w.total_realizable_tao_rao / 1000000000,
    coalesce(c.snapshots_7d, 0)::integer
  from latest l
  left join lateral (
    select h.captured_at, h.total_realizable_tao_rao
    from public.taozoom_root_funds_history h
    where h.netuid = l.netuid
      and h.captured_at <= now() - interval '24 hours'
    order by h.captured_at desc limit 1
  ) d on true
  left join lateral (
    select h.captured_at, h.total_realizable_tao_rao
    from public.taozoom_root_funds_history h
    where h.netuid = l.netuid
      and h.captured_at <= now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 30)))
    order by h.captured_at desc limit 1
  ) w on true
  left join lateral (
    select count(*) as snapshots_7d
    from public.taozoom_root_funds_history h
    where h.netuid = l.netuid
      and h.captured_at >= now() - interval '7 days'
  ) c on true
  order by l.netuid;
$$;

revoke all on function public.taozoom_root_history_summary(integer) from public, anon, authenticated;
grant execute on function public.taozoom_root_history_summary(integer) to service_role;
