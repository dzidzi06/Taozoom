-- TaoZoom scheduled workload — 2026-12-06
-- Re-apply only if cron.job contains the named jobs.
-- Jobs are staggered to reduce simultaneous Postgres background-worker demand.

select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'taozoom-health-collector'),
  schedule := '2-59/3 * * * *'
);

select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'taozoom-chain-events'),
  schedule := '0-57/3 * * * *'
);

select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'taozoom-chain-decoder'),
  schedule := '1-58/3 * * * *'
);

select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'taozoom-market-cache-warmup'),
  schedule := '18,33,48,3 * * * *',
  command := $cmd$
    select net.http_get(
      url := 'https://taozoom.vercel.app/api/data?path=%2Fsubnets%2Flatest',
      timeout_milliseconds := 15000
    );
    select net.http_get(
      url := 'https://taozoom.vercel.app/api/data?path=%2Fsubnet-pools%2Flatest',
      timeout_milliseconds := 15000
    );
    select net.http_get(
      url := 'https://taozoom.vercel.app/api/data?path=%2Ftao%2Fprice%2Flatest',
      timeout_milliseconds := 15000
    );
    select net.http_get(
      url := 'https://taozoom.vercel.app/api/data?path=%2Fsubnet-emissions%2Flatest',
      timeout_milliseconds := 15000
    );
  $cmd$
);

select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'taozoom-surface-health'),
  schedule := '9,24,39,54 * * * *'
);

select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'taozoom-market-snapshots'),
  schedule := '12,27,42,57 * * * *'
);

select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'taozoom-chain-indexer'),
  schedule := '31,46,1,16 * * * *'
);

-- The three core jobs use separate minute phases and preserve the three-minute
-- subnet rotation. Auxiliary jobs are placed on separate minute marks; at most
-- one auxiliary task overlaps a core task at a scheduled minute.
-- Health freshness remains 8h fresh / 14h aging.


-- Watchdog: close collector runs that were left in "running" after a worker timeout.
-- Watchdog; it does not retry or overwrite successful runs.
select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'taozoom-collector-run-watchdog'),
  schedule := '21,36,51,6 * * * *'
);


-- Speed up metadata-version lookup for chain event decoding.
-- Only a handful of raw chain-event rows carry metadata_hex; this partial
-- index prevents scanning the full 3,000+ row chain_events dataset.
BEGIN;
SET LOCAL statement_timeout = '60s';
CREATE INDEX IF NOT EXISTS taozoom_chain_events_metadata_idx
  ON public.taozoom_chain_snapshots (block_number DESC)
  WHERE dataset = 'chain_events'
    AND (payload->>'metadata_hex') IS NOT NULL;
COMMIT;


-- Auxiliary jobs are spaced three minutes apart rather than firing in a tight
-- five-minute cluster. Core health/chain tasks keep their independent phases.
