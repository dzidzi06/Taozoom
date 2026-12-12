-- Durable Smart Money cache: public read, token-gated server writes only.
create table if not exists public.smart_money_wallets (
  address text primary key check (address ~ '^5[1-9A-HJ-NP-Za-km-z]{47}$'),
  rank integer,
  realized_pnl_tao numeric not null,
  alpha_capital_tao numeric not null,
  subnet_count integer not null,
  payload jsonb not null,
  audited_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists smart_money_wallets_audited_idx
  on public.smart_money_wallets (audited_at, address);

create table if not exists public.smart_money_state (
  id integer primary key check (id = 1),
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.smart_money_audit_log (
  id bigint generated always as identity primary key,
  event text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists smart_money_audit_log_created_idx
  on public.smart_money_audit_log (created_at desc);

alter table public.smart_money_wallets enable row level security;
alter table public.smart_money_state enable row level security;
alter table public.smart_money_audit_log enable row level security;

drop policy if exists "Smart Money wallets public read" on public.smart_money_wallets;
create policy "Smart Money wallets public read"
  on public.smart_money_wallets for select to anon, authenticated using (true);

drop policy if exists "Smart Money state public read" on public.smart_money_state;
create policy "Smart Money state public read"
  on public.smart_money_state for select to anon, authenticated using (true);

revoke all on public.smart_money_wallets from anon, authenticated;
grant select on public.smart_money_wallets to anon, authenticated;
revoke all on public.smart_money_state from anon, authenticated;
grant select on public.smart_money_state to anon, authenticated;
revoke all on public.smart_money_audit_log from anon, authenticated;

create or replace function public.smart_money_write_cache(
  p_token text,
  p_wallets jsonb default '[]'::jsonb,
  p_remove_addresses text[] default '{}'::text[],
  p_state jsonb default '{}'::jsonb,
  p_audit jsonb default '{}'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, vault, pg_temp
as $$
declare
  expected_token text;
  written_count integer := 0;
  removed_count integer := 0;
begin
  select decrypted_secret into expected_token
  from vault.decrypted_secrets
  where name = 'taozoom_smart_money_write_token'
  limit 1;

  if expected_token is null or p_token is null or p_token <> expected_token then
    raise exception 'Unauthorized Smart Money cache write' using errcode = '42501';
  end if;

  if jsonb_typeof(coalesce(p_wallets, '[]'::jsonb)) <> 'array' then
    raise exception 'p_wallets must be a JSON array';
  end if;

  delete from public.smart_money_wallets
  where address = any(coalesce(p_remove_addresses, '{}'::text[]));
  get diagnostics removed_count = row_count;

  insert into public.smart_money_wallets (
    address, rank, realized_pnl_tao, alpha_capital_tao, subnet_count,
    payload, audited_at, updated_at
  )
  select
    x.address, x.rank, x.realized_pnl_tao, x.alpha_capital_tao, x.subnet_count,
    x.payload, coalesce(x.audited_at, now()), now()
  from jsonb_to_recordset(coalesce(p_wallets, '[]'::jsonb)) as x(
    address text,
    rank integer,
    realized_pnl_tao numeric,
    alpha_capital_tao numeric,
    subnet_count integer,
    payload jsonb,
    audited_at timestamptz
  )
  where x.address ~ '^5[1-9A-HJ-NP-Za-km-z]{47}$'
    and x.realized_pnl_tao >= 200
    and x.alpha_capital_tao >= 50
    and x.subnet_count >= 2
  on conflict (address) do update set
    rank = excluded.rank,
    realized_pnl_tao = excluded.realized_pnl_tao,
    alpha_capital_tao = excluded.alpha_capital_tao,
    subnet_count = excluded.subnet_count,
    payload = excluded.payload,
    audited_at = excluded.audited_at,
    updated_at = now();

  get diagnostics written_count = row_count;

  insert into public.smart_money_state (id, payload, updated_at)
  values (1, coalesce(p_state, '{}'::jsonb), now())
  on conflict (id) do update set payload = excluded.payload, updated_at = now();

  insert into public.smart_money_audit_log (event, details)
  values (
    coalesce(nullif(p_audit->>'event', ''), 'cache_update'),
    coalesce(p_audit, '{}'::jsonb)
  );

  return jsonb_build_object(
    'written', written_count,
    'removed', removed_count,
    'updatedAt', now()
  );
end;
$$;

revoke all on function public.smart_money_write_cache(text, jsonb, text[], jsonb, jsonb) from public;
grant execute on function public.smart_money_write_cache(text, jsonb, text[], jsonb, jsonb) to anon, authenticated;
