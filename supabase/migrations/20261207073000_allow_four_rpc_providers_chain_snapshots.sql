-- Allow four independent Bittensor RPC providers in chain snapshots.
-- taozoom-chain-indexer and taozoom-chain-events now include the public
-- OpenTensor archive endpoint as a fourth source.
ALTER TABLE public.taozoom_chain_snapshots
  DROP CONSTRAINT IF EXISTS taozoom_chain_snapshots_provider_count_check;

ALTER TABLE public.taozoom_chain_snapshots
  ADD CONSTRAINT taozoom_chain_snapshots_provider_count_check
  CHECK (provider_count >= 0 AND provider_count <= 4);
