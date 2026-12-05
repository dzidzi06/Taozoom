create or replace function public.taozoom_root_validator_flow_summary(p_days integer default 7)
returns table (
  netuid integer,
  accumulators_24h integer,
  distributors_24h integer,
  matched_24h integer,
  accumulators_7d integer,
  distributors_7d integer,
  matched_7d integer
)
language sql
stable
security invoker
set search_path = ''
as $$
with latest as (
  select distinct on (h.netuid)
    h.netuid, h.captured_at, h.payload
  from public.taozoom_root_funds_history h
  order by h.netuid, h.captured_at desc
),
comparisons as (
  select
    l.netuid,
    l.payload as latest_payload,
    d.captured_at as day1_at,
    d.payload as day1_payload,
    w.captured_at as week1_at,
    w.payload as week1_payload
  from latest l
  left join lateral (
    select h.captured_at, h.payload
    from public.taozoom_root_funds_history h
    where h.netuid = l.netuid
      and h.captured_at <= now() - interval '24 hours'
    order by h.captured_at desc limit 1
  ) d on true
  left join lateral (
    select h.captured_at, h.payload
    from public.taozoom_root_funds_history h
    where h.netuid = l.netuid
      and h.captured_at <= now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 30)))
    order by h.captured_at desc limit 1
  ) w on true
)
select
  c.netuid,
  case when c.day1_at is null then null else coalesce(d24.accumulators,0)::integer end,
  case when c.day1_at is null then null else coalesce(d24.distributors,0)::integer end,
  case when c.day1_at is null then null else coalesce(d24.matched,0)::integer end,
  case when c.week1_at is null then null else coalesce(d7.accumulators,0)::integer end,
  case when c.week1_at is null then null else coalesce(d7.distributors,0)::integer end,
  case when c.week1_at is null then null else coalesce(d7.matched,0)::integer end
from comparisons c
left join lateral (
  select
    count(*) filter (where nullif(cur.fund->>'alpha_rao','')::numeric > nullif(prev.fund->>'alpha_rao','')::numeric) as accumulators,
    count(*) filter (where nullif(cur.fund->>'alpha_rao','')::numeric < nullif(prev.fund->>'alpha_rao','')::numeric) as distributors,
    count(*) as matched
  from jsonb_array_elements(coalesce(c.latest_payload->'funds','[]'::jsonb)) cur(fund)
  join jsonb_array_elements(coalesce(c.day1_payload->'funds','[]'::jsonb)) prev(fund)
    on cur.fund->>'hotkey' = prev.fund->>'hotkey'
  where nullif(cur.fund->>'alpha_rao','') is not null
    and nullif(prev.fund->>'alpha_rao','') is not null
) d24 on true
left join lateral (
  select
    count(*) filter (where nullif(cur.fund->>'alpha_rao','')::numeric > nullif(prev.fund->>'alpha_rao','')::numeric) as accumulators,
    count(*) filter (where nullif(cur.fund->>'alpha_rao','')::numeric < nullif(prev.fund->>'alpha_rao','')::numeric) as distributors,
    count(*) as matched
  from jsonb_array_elements(coalesce(c.latest_payload->'funds','[]'::jsonb)) cur(fund)
  join jsonb_array_elements(coalesce(c.week1_payload->'funds','[]'::jsonb)) prev(fund)
    on cur.fund->>'hotkey' = prev.fund->>'hotkey'
  where nullif(cur.fund->>'alpha_rao','') is not null
    and nullif(prev.fund->>'alpha_rao','') is not null
) d7 on true
order by c.netuid;
$$;

revoke all on function public.taozoom_root_validator_flow_summary(integer) from public, anon, authenticated;
grant execute on function public.taozoom_root_validator_flow_summary(integer) to service_role;