-- Speed up Smart Money discovery while keeping the qualified-wallet cache audited within 24 hours.
-- Existing cache is empty, so restart the candidate cursor after changing page size.
UPDATE public.smart_money_state
SET payload = COALESCE(payload, '{}'::jsonb) || jsonb_build_object(
  'scanPage', 1,
  'scanExhausted', false,
  'scannedCandidatesTotal', 0,
  'totalRejected', 0,
  'totalUnverified', 0,
  'rejectionBreakdown', '{}'::jsonb,
  'diagnosticsStartedAt', NULL
)
WHERE id = 1;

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
    '0 * * * *',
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
