-- Permit the fifth independent archive RPC in chain snapshots.
ALTER TABLE public.taozoom_chain_snapshots
  DROP CONSTRAINT IF EXISTS taozoom_chain_snapshots_provider_count_check;

ALTER TABLE public.taozoom_chain_snapshots
  ADD CONSTRAINT taozoom_chain_snapshots_provider_count_check
  CHECK (provider_count >= 0 AND provider_count <= 5);
