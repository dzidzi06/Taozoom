alter table public.taozoom_social_account_map
    drop column if exists discord_invite_url,
    drop column if exists discord_source_url;