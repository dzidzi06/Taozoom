-- Keep decoded chain history aligned with the dashboard's seven-day chart window.
-- Idempotent: update the existing job if present, otherwise create it.
do $$
declare
  existing_job_id bigint;
begin
  select jobid into existing_job_id
  from cron.job
  where jobname = 'taozoom-chain-snapshot-retention'
  limit 1;

  if existing_job_id is null then
    perform cron.schedule(
      'taozoom-chain-snapshot-retention',
      '37 3 * * *',
      $$delete from public.taozoom_chain_snapshots
        where captured_at < now() - interval '7 days';$$
    );
  else
    perform cron.alter_job(
      job_id := existing_job_id,
      schedule := '37 3 * * *',
      command := $$delete from public.taozoom_chain_snapshots
        where captured_at < now() - interval '7 days';$$
    );
  end if;
end $$;
