-- Reduce Supabase storage while preserving the 30-day Root Basket history.
select cron.alter_job(
  (select jobid from cron.job where jobname = 'taozoom-chain-snapshot-retention'),
  command := $job$
    delete from public.taozoom_chain_snapshots
    where captured_at < now() - interval '7 days'
      and dataset not in ('root_basket_history', 'root_basket_flows');
  $job$
);

select cron.unschedule(jobid)
from cron.job
where jobname = 'taozoom-market-snapshot-retention';

select cron.schedule(
  'taozoom-market-snapshot-retention',
  '57 3 * * *',
  $job$delete from public.taozoom_market_snapshots where captured_at < now() - interval '2 days';$job$
);

delete from public.taozoom_chain_snapshots
where captured_at < now() - interval '7 days'
  and dataset not in ('root_basket_history', 'root_basket_flows');

delete from public.taozoom_market_snapshots
where captured_at < now() - interval '2 days';
