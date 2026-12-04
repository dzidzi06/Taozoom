-- Warm the central Root Basket cache gradually without creating an API burst.
-- One subnet every two minutes; all 131 subnets rotate in about 4h22.
-- The on-demand cache endpoint refreshes any expired subnet immediately when needed.
select cron.schedule(
  'taozoom-root-cache-warmup',
  '*/2 * * * *',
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
