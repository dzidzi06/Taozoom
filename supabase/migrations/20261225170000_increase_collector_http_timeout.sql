select cron.alter_job(
  (select jobid from cron.job where jobname = 'taozoom-health-collector'),
  command := replace(
    (select command from cron.job where jobname = 'taozoom-health-collector'),
    'timeout_milliseconds := 20000',
    'timeout_milliseconds := 60000'
  )
);