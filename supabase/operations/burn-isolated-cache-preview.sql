-- TaoZoom Burn isolated cache — PREVIEW ONLY.
-- Review and apply only after the preview has been validated.
-- This script creates a separate cache and single-flight lock; it does not change
-- taozoom_health_current except when the new Edge Function writes one Burn row.

create table if not exists public.taozoom_burn_cache (
  netuid integer primary key check (netuid between 1 and 999),
  subnet_name text not null,
  status text not null check (status in ('green','yellow','red','unknown')),
  event_count_30d integer not null check (event_count_30d >= 0),
  value jsonb not null default '{}'::jsonb,
  source text not null,
  verified_at timestamptz,
  cache_expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);
create index if not exists taozoom_burn_cache_expiry_idx
  on public.taozoom_burn_cache (cache_expires_at);

alter table public.taozoom_burn_cache enable row level security;
drop policy if exists "Burn cache is publicly readable" on public.taozoom_burn_cache;
create policy "Burn cache is publicly readable"
  on public.taozoom_burn_cache for select to anon, authenticated using (true);
revoke insert, update, delete on public.taozoom_burn_cache from anon, authenticated;
grant select on public.taozoom_burn_cache to anon, authenticated;
grant all on public.taozoom_burn_cache to service_role;

create table if not exists public.taozoom_burn_locks (
  id boolean primary key default true check (id),
  locked_until timestamptz not null,
  updated_at timestamptz not null default now()
);
alter table public.taozoom_burn_locks enable row level security;
revoke all on public.taozoom_burn_locks from public, anon, authenticated;
grant all on public.taozoom_burn_locks to service_role;

create or replace function public.taozoom_burn_try_lock()
returns boolean language plpgsql security definer set search_path = public as $$
declare acquired boolean := false;
begin
  insert into public.taozoom_burn_locks(id, locked_until, updated_at)
  values (true, now() + interval '2 minutes', now())
  on conflict (id) do update
    set locked_until = now() + interval '2 minutes', updated_at = now()
    where public.taozoom_burn_locks.locked_until < now()
  returning true into acquired;
  return coalesce(acquired, false);
end;
$$;

create or replace function public.taozoom_burn_release_lock()
returns void language sql security definer set search_path = public as $$
  delete from public.taozoom_burn_locks where id = true;
$$;

revoke all on function public.taozoom_burn_try_lock() from public, anon, authenticated;
revoke all on function public.taozoom_burn_release_lock() from public, anon, authenticated;
grant execute on function public.taozoom_burn_try_lock() to service_role;
grant execute on function public.taozoom_burn_release_lock() to service_role;

create or replace function public.taozoom_burn_mark_expired_cache()
returns integer language plpgsql security definer set search_path = public as $$
declare changed integer := 0;
begin
  update public.taozoom_health_current h
     set status = 'unknown',
         value = coalesce(h.value, '{}'::jsonb) || jsonb_build_object(
           'coverage', 'stale',
           'stale', true,
           'cache_expired_at', c.cache_expires_at,
           'last_verified_at', c.verified_at
         ),
         updated_at = now()
    from public.taozoom_burn_cache c
   where h.netuid = c.netuid
     and h.indicator = 'burn'
     and c.cache_expires_at <= now()
     and c.verified_at is not null
     and h.verified_at = c.verified_at
     and h.status <> 'unknown';
  get diagnostics changed = row_count;
  return changed;
end;
$$;
revoke all on function public.taozoom_burn_mark_expired_cache() from public, anon, authenticated;
grant execute on function public.taozoom_burn_mark_expired_cache() to service_role;

-- Scheduled separately from the main health collector. 2-59/3 = every 3 minutes,
-- offset by 2 minutes. The shared collector token already lives in Supabase Vault.
select cron.unschedule(jobid) from cron.job where jobname = 'taozoom-burn-isolated-collector';

select cron.schedule(
  'taozoom-burn-isolated-collector',
  '2-59/3 * * * *',
  $cmd$
    select net.http_post(
      url := 'https://pathzbfbsgztwgdhkvxp.supabase.co/functions/v1/taozoom-burn-collector',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', 'sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen'
      ),
      body := jsonb_build_object(
        'token', (select decrypted_secret from vault.decrypted_secrets where name = 'taozoom_collector_token')
      ),
      timeout_milliseconds := 60000
    );
  $cmd$
);
