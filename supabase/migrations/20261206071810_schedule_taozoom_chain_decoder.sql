select cron.unschedule(jobid)
from cron.job
where jobname = 'taozoom-chain-decoder';

select cron.schedule(
  'taozoom-chain-decoder',
  '* * * * *',
  $job$
    select net.http_post(
      url := 'https://pathzbfbsgztwgdhkvxp.supabase.co/functions/v1/taozoom-chain-decoder',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', 'sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen'
      ),
      body := jsonb_build_object(
        'token', (select decrypted_secret from vault.decrypted_secrets where name = 'taozoom_collector_token')
      ),
      timeout_milliseconds := 120000
    ) as request_id;
  $job$
) as scheduled_job_id;
