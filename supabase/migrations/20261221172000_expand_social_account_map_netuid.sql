-- Keep verified social-account identity storage aligned with the 141-subnet registry.
-- The old upper bound of 130 caused the network-wide burn/social refresh to fail
-- when a verified X identity was present for netuid 131 or higher.
ALTER TABLE public.taozoom_social_account_map
  DROP CONSTRAINT IF EXISTS taozoom_social_account_map_netuid_check;

ALTER TABLE public.taozoom_social_account_map
  ADD CONSTRAINT taozoom_social_account_map_netuid_check
  CHECK (netuid >= 1 AND netuid <= 999);
