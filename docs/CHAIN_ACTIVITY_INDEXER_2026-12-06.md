# Direct Subtensor activity indexer — 2026-12-06

## Purpose

Build an independent chain-data path for stake activity, transfers, Root Basket events, Gamma spending, and burn-related events. This collector does not use the TAO Data API or metagraph.sh to obtain block events.

## Pipeline

1. **Raw collector** — Supabase Edge Function `taozoom-chain-events`, scheduled every minute.
   - Reads finalized block heads from three public Subtensor RPC operators.
   - Uses 2-of-3 agreement for finalized block hashes and for the raw `System.Events`, extrinsics, runtime version, and timestamp storage values.
   - Stores the SCALE-encoded event vector, raw extrinsics, block hash, timestamp, and runtime spec version in `taozoom_chain_snapshots`, dataset `chain_events`.
   - Captures runtime metadata by spec version with 2-of-3 agreement so historical event bytes can be decoded after runtime upgrades.
   - Retains raw blocks for 24 hours. Processes up to eight blocks per invocation.

2. **Decoder** — Supabase Edge Function `taozoom-chain-decoder`, scheduled every minute.
   - Uses `@polkadot/types` and the metadata captured for each runtime version.
   - Decodes `Vec<FrameSystemEventRecord>` and the block extrinsics, correlating event phases with extrinsic signers and calls.
   - Stores the relevant normalized event fields in dataset `chain_activity`.
   - Retains decoded activity for seven days. Processes up to eight blocks per invocation.

3. **Current event categories**
   - `stake_buy`: `StakeAdded`
   - `stake_sell`: `StakeRemoved`
   - `emission_auto_stake`: `AutoStakeAdded` (explicitly not counted as a market buy)
   - `tao_transfer`: `Balances.Transfer`
   - `tao_burn`: `Balances.Burned`
   - `root_basket`: Root Basket events
   - `gamma_spend`: Gamma spending events
   - `swap`, `stake_or_swap`, and `emission_or_burn` for additional runtime events

## Validation performed

- Raw event collector deployed and invoked successfully.
- Eight consecutive finalized blocks were captured with 2-of-3 agreement; provider counts in stored rows are at least two.
- The metadata-aware decoder successfully decoded 8 blocks and 169 relevant events in 0.93 seconds.
- A subsequent run decoded 8 more blocks and 263 relevant events in 0.75 seconds.
- A later run decoded 5 blocks and 80 relevant events in 1.15 seconds.
- Decoded samples confirm:
  - `StakeAdded` and `StakeRemoved` carry the subnet ID and TAO/Alpha amounts.
  - Extrinsic signers and calls are correlated, including proxy calls.
  - `Balances.Transfer` events retain sender, recipient, and amount.
  - `AutoStakeAdded` is a distinct emission category, not a buy.
- Both one-minute Cron jobs are active. The core chain snapshot collector remains scheduled every 15 minutes.

These are functional tests over recent blocks, not proof of uninterrupted 24/7 operation over a long period.

## Remaining work and limits

- The `taozoom-owner-events` endpoint has now been switched to the on-chain path: owner identity comes from `dynamic_info.owner_coldkey`, converted to SS58 with the Subtensor runtime metadata; owner activity comes from `taozoom_get_owner_chain_events` over the decoded `chain_activity` snapshots. It no longer calls metagraph.sh or the TAO Data API.
- The endpoint was tested for SN51: it returned the current owner from the chain, stored a direct-chain baseline, and correctly returned `collecting` with no false zero because the event history is not yet 24 hours old.
- The public frontend has been updated on `health-candidate` to accept partial `collecting` responses without presenting them as complete. That frontend change has not yet been deployed to Vercel.
- The decoded activity is not yet used for complete 24h/7d volume totals. Those calculations must wait until the history has accumulated and been checked.
- Initial decoded blocks collected before the category correction may label `AutoStakeAdded` as `stake_buy`; the corrected decoder now labels new blocks as `emission_auto_stake`. Do not use the initial rows for market-buy totals without rebuilding them.
- Raw event snapshots are retained for 24h and decoded activity for 7 days. Longer history requires a compact aggregate or longer-term storage policy.
- The three RPC operators are still third parties. This removes dependence on market-data APIs for the captured chain activity, but it does not make the infrastructure independent of public RPC operators. Full RPC independence requires hosting and maintaining our own Subtensor node.
- The public Vercel deployment was not updated by this work. The free daily deployment quota previously blocked the latest frontend/API deployment; no plan upgrade or billing change was made. Production `main` was not changed.

## Next implementation step

Continue replacing remaining provider-dependent market and off-chain metrics, then add verified owner, subnet, burn, and 24h/7d aggregates to the UI only after the history has accumulated and been checked.

- GitHub Actions validation passed after the owner endpoint switch: the dedicated Deno workflow type-checked the raw collector, metadata decoder, and on-chain owner endpoint; the existing health/UI workflow also passed JavaScript syntax, collector checks, and owner-lock tests.
- The owner-event SQL query was tested against a known SN51 stake-removal event and its matching TAO transfer. Compound block/event pagination was also tested and returned the next event from the same block without skipping it.
