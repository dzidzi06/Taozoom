-- Keep Root Basket position snapshots long enough to build the 30-day history chart.
-- This preserves the existing daily cleanup job and only extends its retention window.
do $$
declare
  existing_job_id bigint;
  retention_command text := $job$
    delete from public.taozoom_chain_snapshots
    where captured_at < now() - interval '35 days';
  $job$;
begin
  select jobid into existing_job_id
  from cron.job
  where jobname = 'taozoom-chain-snapshot-retention'
  limit 1;

  if existing_job_id is null then
    perform cron.schedule(
      'taozoom-chain-snapshot-retention',
      '37 3 * * *',
      retention_command
    );
  else
    perform cron.alter_job(
      job_id := existing_job_id,
      schedule := '37 3 * * *',
      command := retention_command
    );
  end if;
end $$;
