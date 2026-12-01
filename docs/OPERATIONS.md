# Operations

## Active scheduled jobs
| Job | Schedule | Purpose |
|---|---|---|
| taozoom-health-collector | `*/2 * * * *` | Rotating subnet health / metrics collector |
| taozoom-surface-health | `*/15 * * * *` | Public API surface availability checks |

## Collector state and history
- `taozoom_collector_state`: cursor / runtime state.
- `taozoom_collector_runs`: run history and error status.
- `taozoom_health_current`: latest verified indicator per subnet.
- `taozoom_health_history`: historical indicator changes.
- `taozoom_owner_capture_cache` and `taozoom_owner_identity_history`: protocol owner identity and changes.

## Source and data quality
The frontend distinguishes verified measurements, unknown values and stale measurements. Do not treat missing values as measured zero. The current schema snapshot records the table definitions, indexes, constraints, RLS policies, extensions, migration names and active cron job schedules at the time of export.
