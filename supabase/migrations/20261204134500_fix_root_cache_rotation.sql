select cron.alter_job(
  job_id := (select jobid from cron.job where jobname='taozoom-root-cache-warmup'),
  command := $job$
    select net.http_get(
      url := 'https://pathzbfbsgztwgdhkvxp.supabase.co/functions/v1/taozoom-root-cache?netuid=' ||
        (((((floor(extract(epoch from clock_timestamp()) / 120)::bigint * 2) % 131) + 131) % 131) + 1)::text,
      headers := jsonb_build_object('apikey','sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen'),
      timeout_milliseconds := 20000
    ) as request_id;
  $job$
);