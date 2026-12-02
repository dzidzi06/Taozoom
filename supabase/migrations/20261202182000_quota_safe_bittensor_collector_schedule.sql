-- Bittensor.ai plan allows a finite daily request budget.
-- The collector now fetches buyback, revenue and net-emission in one request per subnet.
-- A five-minute rotation keeps the full 132-entry sweep near 11 hours and below the 500/day cap.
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
