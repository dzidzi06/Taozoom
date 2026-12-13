-- Stop the Smart Money scheduled job and remove its dedicated database objects and secret.
DO $cleanup$
DECLARE
  v_job_id bigint;
BEGIN
  FOR v_job_id IN
    SELECT jobid FROM cron.job WHERE jobname = 'taozoom-smart-money-audit'
  LOOP
    PERFORM cron.unschedule(v_job_id);
  END LOOP;
END
$cleanup$;

DROP FUNCTION IF EXISTS public.smart_money_write_cache(text, jsonb, text[], jsonb, jsonb);
DROP TABLE IF EXISTS public.smart_money_audit_log CASCADE;
DROP TABLE IF EXISTS public.smart_money_state CASCADE;
DROP TABLE IF EXISTS public.smart_money_wallets CASCADE;
DELETE FROM vault.secrets WHERE name = 'taozoom_smart_money_write_token';
