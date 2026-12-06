drop function if exists public.taozoom_get_owner_chain_events(integer, text, integer, bigint, bigint, bigint);

create function public.taozoom_get_owner_chain_events(
  p_netuid integer,
  p_owner text,
  p_limit integer default 100,
  p_start_ms bigint default null,
  p_end_ms bigint default null,
  p_before_block bigint default null,
  p_before_event_index integer default null
)
returns table (
  event jsonb,
  block_number bigint,
  block_hash text,
  timestamp_ms bigint
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    e as event,
    s.block_number,
    s.block_hash,
    nullif(s.payload->>'timestamp_ms', '')::bigint as timestamp_ms
  from public.taozoom_chain_snapshots s
  cross join lateral jsonb_array_elements(s.payload->'events') e
  where s.dataset = 'chain_activity'
    and s.captured_at >= now() - interval '7 days'
    and (
      (
        nullif(e->>'netuid', '')::integer = p_netuid
        and (
          e->>'signer' = p_owner
          or e->'args'->>'coldkey' = p_owner
          or e->'args'->>'owner' = p_owner
          or e->'args'->>'hotkey' = p_owner
        )
      )
      or (
        e->>'category' = 'tao_transfer'
        and (
          e->'args'->>'from' = p_owner
          or e->'args'->>'to' = p_owner
          or e->>'signer' = p_owner
        )
        and e->>'extrinsic_index' is not null
        and exists (
          select 1
          from jsonb_array_elements(s.payload->'events') stake
          where stake->>'extrinsic_index' = e->>'extrinsic_index'
            and nullif(stake->>'netuid', '')::integer = p_netuid
            and stake->>'category' in ('stake_buy', 'stake_sell')
        )
      )
    )
    and (p_start_ms is null or nullif(s.payload->>'timestamp_ms', '')::bigint >= p_start_ms)
    and (p_end_ms is null or nullif(s.payload->>'timestamp_ms', '')::bigint <= p_end_ms)
    and (
      p_before_block is null
      or s.block_number < p_before_block
      or (
        s.block_number = p_before_block
        and p_before_event_index is not null
        and (e->>'event_index')::integer < p_before_event_index
      )
    )
  order by timestamp_ms desc nulls last, s.block_number desc, (e->>'event_index')::integer desc
  limit least(greatest(coalesce(p_limit, 100), 1), 101);
$$;

revoke all on function public.taozoom_get_owner_chain_events(integer, text, integer, bigint, bigint, bigint, integer) from public;
grant execute on function public.taozoom_get_owner_chain_events(integer, text, integer, bigint, bigint, bigint, integer) to service_role;
