create table if not exists public.taozoom_discord_channel_map (
  netuid integer primary key check (netuid between 1 and 128),
  guild_id text,
  channel_id text unique,
  channel_name text,
  access_status text not null default 'not_configured'
    check (access_status in ('not_configured','active','inaccessible','disabled')),
  configured_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.taozoom_discord_channel_map (netuid)
select generate_series(1,128)
on conflict (netuid) do nothing;

create table if not exists public.taozoom_discord_daily_counts (
  netuid integer not null references public.taozoom_discord_channel_map(netuid) on delete cascade,
  activity_day date not null,
  message_count integer not null default 0 check (message_count >= 0),
  last_message_at timestamptz,
  collected_at timestamptz not null default now(),
  primary key (netuid, activity_day)
);
create index if not exists taozoom_discord_daily_counts_day_idx
  on public.taozoom_discord_daily_counts (activity_day desc, netuid);

create table if not exists public.taozoom_discord_collector_state (
  netuid integer primary key references public.taozoom_discord_channel_map(netuid) on delete cascade,
  last_message_id text,
  last_polled_at timestamptz,
  backfill_complete boolean not null default false,
  status text not null default 'not_configured'
    check (status in ('not_configured','running','ok','inaccessible','error')),
  last_error text,
  updated_at timestamptz not null default now()
);
insert into public.taozoom_discord_collector_state (netuid)
select generate_series(1,128)
on conflict (netuid) do nothing;

alter table public.taozoom_discord_channel_map enable row level security;
alter table public.taozoom_discord_daily_counts enable row level security;
alter table public.taozoom_discord_collector_state enable row level security;
revoke all on public.taozoom_discord_channel_map from anon, authenticated, public;
revoke all on public.taozoom_discord_daily_counts from anon, authenticated, public;
revoke all on public.taozoom_discord_collector_state from anon, authenticated, public;
grant select, insert, update, delete on public.taozoom_discord_channel_map to service_role;
grant select, insert, update, delete on public.taozoom_discord_daily_counts to service_role;
grant select, insert, update, delete on public.taozoom_discord_collector_state to service_role;