-- Warm the four shared market-data routes every two minutes.
-- This keeps Vercel's shared CDN cache warm independently of browser traffic.
select cron.schedule(
  'taozoom-market-cache-warmup',
  '*/2 * * * *',
  $job$
    select net.http_get(
      url := 'https://taozoom-git-health-candidate-belgasmiramzi-1400.vercel.app/api/data?path=%2Fsubnets%2Flatest',
      timeout_milliseconds := 15000
    );
    select net.http_get(
      url := 'https://taozoom-git-health-candidate-belgasmiramzi-1400.vercel.app/api/data?path=%2Fsubnet-pools%2Flatest',
      timeout_milliseconds := 15000
    );
    select net.http_get(
      url := 'https://taozoom-git-health-candidate-belgasmiramzi-1400.vercel.app/api/data?path=%2Ftao%2Fprice%2Flatest',
      timeout_milliseconds := 15000
    );
    select net.http_get(
      url := 'https://taozoom-git-health-candidate-belgasmiramzi-1400.vercel.app/api/data?path=%2Fsubnet-emissions%2Flatest',
      timeout_milliseconds := 15000
    );
  $job$
);
