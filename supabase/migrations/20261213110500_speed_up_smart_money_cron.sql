-- Run Smart Money maintenance every 15 minutes.
-- Three cached wallets per run yields up to 288 audits/day, while 30 discovery candidates
-- per run advances through the 10,000-wallet search pool in roughly four days.

DO $schedule$
DECLARE
  existing_job_id bigint;
BEGIN
  SELECT jobid INTO existing_job_id
  FROM cron.job
  WHERE jobname = 'taozoom-smart-money-audit'
  LIMIT 1;

  IF existing_job_id IS NOT NULL THEN
    PERFORM cron.unschedule(existing_job_id);
  END IF;

  PERFORM cron.schedule(
    'taozoom-smart-money-audit',
    '*/15 * * * *',
    $command$
      SELECT net.http_post(
        url := 'https://taozoom-git-smart-money-probe-belgasmiramzi-1400.vercel.app/api/smart-money?mode=scheduled',
        body := '{}'::jsonb,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (
            SELECT decrypted_secret
            FROM vault.decrypted_secrets
            WHERE name = 'taozoom_smart_money_write_token'
            LIMIT 1
          )
        ),
        timeout_milliseconds := 55000
      );
    $command$
  );
END
$schedule$;
