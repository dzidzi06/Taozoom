create or replace function public.taozoom_root_cache_try_lock(p_netuid integer, p_ttl_seconds integer default 30)
returns boolean language plpgsql security definer set search_path=public as $$
declare acquired integer;
begin
  insert into public.taozoom_root_cache_locks(netuid,locked_until,updated_at)
  values(p_netuid, now()+make_interval(secs=>greatest(10,least(p_ttl_seconds,120))), now())
  on conflict(netuid) do update
    set locked_until=excluded.locked_until, updated_at=now()
    where public.taozoom_root_cache_locks.locked_until < now()
  returning 1 into acquired;
  return coalesce(acquired=1,false);
end; $$;
revoke all on function public.taozoom_root_cache_try_lock(integer,integer) from public, anon, authenticated;
grant execute on function public.taozoom_root_cache_try_lock(integer,integer) to service_role;