-- Bittensor.ai plan allows a finite daily request budget.
-- The collector now fetches buyback, revenue and net-emission in one request per subnet.
-- It rotates 131 non-root subnets; a five-minute cadence completes a sweep in about 10 h 55 min.
do $$
declare
  job_record record;
begin
  for job_record in
    select jobid from cron.job where jobname = 'taozoom-health-collector'
  loop
    perform cron.alter_job(job_record.jobid, schedule := '*/5 * * * *');
  end loop;
end
$$;
