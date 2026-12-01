
create table if not exists public.taozoom_discord_guild_channels (
  netuid integer not null references public.taozoom_discord_channel_map(netuid) on delete cascade,
  guild_id text not null,
  channel_id text not null,
  channel_name text not null,
  channel_type integer not null,
  is_accessible boolean not null default true,
  discovered_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (netuid, channel_id)
);

create index if not exists taozoom_discord_guild_channels_netuid_idx
  on public.taozoom_discord_guild_channels(netuid, is_accessible);

create table if not exists public.taozoom_discord_guild_channel_state (
  netuid integer not null,
  channel_id text not null,
  backfill_before_id text,
  last_seen_message_id text,
  backfill_complete boolean not null default false,
  status text not null default 'not_started',
  last_polled_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now(),
  primary key (netuid, channel_id),
  foreign key (netuid, channel_id)
    references public.taozoom_discord_guild_channels(netuid, channel_id)
    on delete cascade
);

create index if not exists taozoom_discord_guild_channel_state_poll_idx
  on public.taozoom_discord_guild_channel_state(status, last_polled_at);

alter table public.taozoom_discord_guild_channels enable row level security;
alter table public.taozoom_discord_guild_channel_state enable row level security;

revoke all on public.taozoom_discord_guild_channels from anon, authenticated;
revoke all on public.taozoom_discord_guild_channel_state from anon, authenticated;
grant all on public.taozoom_discord_guild_channels to service_role;
grant all on public.taozoom_discord_guild_channel_state to service_role;
