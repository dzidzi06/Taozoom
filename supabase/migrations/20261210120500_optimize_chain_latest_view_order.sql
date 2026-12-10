CREATE INDEX IF NOT EXISTS taozoom_chain_snapshots_latest_cover_idx
  ON public.taozoom_chain_snapshots (dataset, netuid, captured_at DESC, id DESC)
  INCLUDE (provider_count);
