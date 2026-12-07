-- TaoZoom scheduled workload — 2026-12-06
-- Re-apply only if cron.job contains the named jobs.
-- Jobs are staggered to reduce simultaneous Postgres background-worker demand.

select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'taozoom-health-collector'),
  schedule := '*/3 * * * *'
);

select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'taozoom-chain-events'),
  schedule := '0-58/2 * * * *'
);

select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'taozoom-chain-decoder'),
  schedule := '1-59/2 * * * *'
);

select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'taozoom-market-cache-warmup'),
  schedule := '1-59/10 * * * *',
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
  schedule := '4,19,34,49 * * * *'
);

select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'taozoom-market-snapshots'),
  schedule := '7,22,37,52 * * * *'
);

select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'taozoom-chain-indexer'),
  schedule := '10,25,40,55 * * * *'
);

-- The collector processes one subnet per run. At three-minute cadence the
-- full 134-subnet rotation is about 6h42m; health freshness is therefore
-- set to 8h fresh / 14h aging to match the actual rotation with a safety margin.


-- Watchdog: close collector runs that were left in "running" after a worker timeout.
-- Scheduled every 10 minutes; it does not retry or overwrite successful runs.
select cron.schedule(
  'taozoom-collector-run-watchdog',
  '*/10 * * * *',
  $$
  update public.taozoom_collector_runs
     set status = 'failed',
         finished_at = now(),
         errors = coalesce(errors, '[]'::jsonb) ||
           jsonb_build_array('Watchdog: run exceeded 20 minutes without completion.')
   where status = 'running'
     and started_at < now() - interval '20 minutes';
  $$
);
