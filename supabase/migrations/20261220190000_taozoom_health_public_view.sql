-- Compact projection for multi-subnet health responses.
-- Detailed single-subnet reads continue using taozoom_health_current.
create or replace view public.taozoom_health_public
with (security_invoker = true)
as
select
  h.netuid,
  h.indicator,
  h.status,
  coalesce((
    select jsonb_object_agg(e.key, e.value)
    from jsonb_each(coalesce(h.value, '{}'::jsonb)) as e(key, value)
    where e.key = any (
      case h.indicator
        when 'github' then array['detail','repository','commits_30d','commits_7d','last_refresh_error']
        when 'x' then array['detail','absence_confirmed','handle','username','account','account_handle','x_handle','x_handles','account_url','account_verified','account_source_url','posts_30d','last_post_at','last_refresh_error']
        when 'api' then array['detail','surfaces_total','surfaces_ok','surfaces_failed','surfaces_verified','last_refresh_error']
        when 'owner' then array['detail','owner_coldkey','owner_pct','owner_rank','holders_count','top5_pct','top10_pct','top20_pct','percentage_basis','threshold_defined','thresholds','last_refresh_error']
        when 'lock' then array['detail','owner_coldkey','owner_cut_auto_lock_enabled','owner_auto_lock_enabled','owner_lock_decaying','owner_locked_ratio_pct','owner_locked_alpha','owner_total_alpha','locks_known','last_verified_at','last_refresh_error']
        when 'miners' then array['detail','rewarded_miners','miner_count','miners','distinct_rewarded_coldkeys','coldkeys_with_positive_incentive','total_neurons','rewarded_neurons','complete','coldkey_coverage','last_refresh_error']
        when 'burn' then array['detail','coverage','field_coverage','missing_fields','stale','alpha_burn_30d','buybacks_30d','buyback_alpha_30d','buyback_tao_30d','buyback_tao_30d_rao','owner_pool_buys_tao_30d','owner_pool_buys_alpha_30d','data_time','last_refresh_error']
        when 'owner_economics' then array['detail','coverage_complete_30d','health_has_measured_owner_amount','owner_extra_emission_detected','owner_extra_emission_alpha_30d','owner_extra_emission_share_sum_30d','last_refresh_error']
        when 'emission_split' then array['detail','complete_windows','windows','health_has_positive_emission_amount','last_refresh_error']
        else array['detail','last_refresh_error']
      end
    )
  ), '{}'::jsonb) as value,
  h.source,
  h.observed_at,
  h.verified_at,
  h.updated_at
from public.taozoom_health_current h;
