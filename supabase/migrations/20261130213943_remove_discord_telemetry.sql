
drop function if exists public.taozoom_discord_record_page(integer, text, jsonb);
drop function if exists public.taozoom_discord_add_daily_counts(integer, date, integer, timestamptz);
drop table if exists
  public.taozoom_discord_guild_channel_state,
  public.taozoom_discord_guild_channels,
  public.taozoom_discord_daily_counts,
  public.taozoom_discord_seen_messages,
  public.taozoom_discord_collector_state,
  public.taozoom_discord_channel_map
cascade;
