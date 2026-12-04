-- Warm the central Root Basket cache one subnet per minute.
-- 131 subnets rotate every 131 minutes; each snapshot remains fresh for four hours.
select cron.schedule(
  'taozoom-root-cache-warmup',
  '* * * * *',
  $job$
    select net.http_get(
      url := 'https://pathzbfbsgztwgdhkvxp.supabase.co/functions/v1/taozoom-root-cache?netuid=' ||
        ((((floor(extract(epoch from clock_timestamp()) / 60)::bigint) % 131) + 1)::integer)::text,
      headers := jsonb_build_object(
        'apikey', 'sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen'
      ),
      timeout_milliseconds := 20000
    ) as request_id;
  $job$
);
