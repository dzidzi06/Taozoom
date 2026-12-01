create table if not exists public.taozoom_owner_identity_history (
   id bigint generated always as identity primary key,
   netuid integer not null check (netuid between 1 and 128),
   owner_coldkey text not null,
   event_type text not null check (event_type in ('baseline','first_seen','owner_changed')),
   previous_owner_coldkey text,
   source text not null,
   observed_at timestamptz not null default now(),
   unique (netuid, owner_coldkey, event_type, observed_at)
 );
 create index if not exists taozoom_owner_identity_history_netuid_observed_idx
   on public.taozoom_owner_identity_history (netuid, observed_at desc);
 alter table public.taozoom_owner_identity_history enable row level security;
 revoke all on public.taozoom_owner_identity_history from anon, authenticated, public;
 grant select, insert on public.taozoom_owner_identity_history to service_role;
 grant usage, select on sequence public.taozoom_owner_identity_history_id_seq to service_role;
 insert into public.taozoom_owner_identity_history
   (netuid, owner_coldkey, event_type, source, observed_at)
 select c.netuid, c.owner_coldkey, 'baseline', coalesce(c.source, 'owner-capture cache'), c.confirmed_at
 from public.taozoom_owner_capture_cache c
 where c.owner_coldkey is not null
   and not exists (
     select 1 from public.taozoom_owner_identity_history h
     where h.netuid=c.netuid and h.owner_coldkey=c.owner_coldkey
   );