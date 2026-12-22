# Formal model

**Status:** Executable reference model · **Tool:** TLA+ / TLC 2.19

`MEEMS.tla` models one market: lifecycle, expiry, token inventory, balance-time exposure, fee buckets, LP custody, reward allocation and claims. It is the acceptance contract for lifecycle behaviour, not a proof of implementation correctness.

## Files

| File | Purpose |
| --- | --- |
| `MEEMS.tla` | The specification |
| `MEEMS.cfg` | Bounded safety model |
| `MEEMS-live.cfg` | Fairness and liveness model |
| `MEEMS-hook.cfg` | Bounded safety model with on-chain enforcement by the v4 hook |
| `MEEMS-hook-live.cfg` | Liveness for the v4 hook, with no assumption about the attestor or guardian |

`Enforcement` selects the model. `"SERVER"` is the original V0 model, unchanged. `"HOOK"` models the contracts in [`contracts/`](../../contracts/README.md).

## Run

Requires Java 17+ and `tla2tools.jar`.

```bash
cd docs/formal

java -XX:+UseParallelGC -cp tla2tools.jar tlc2.TLC \
  -deadlock -workers auto -config MEEMS.cfg MEEMS.tla

java -XX:+UseParallelGC -cp tla2tools.jar tlc2.TLC \
  -deadlock -workers auto -config MEEMS-live.cfg MEEMS.tla
```

Use `MEEMS-hook.cfg` and `MEEMS-hook-live.cfg` the same way. `scripts/ci.sh` does not run these two yet.

`-deadlock` is intentional. `EXPIRED` and `HALTED` have no outgoing transitions in this model; a deadlock report would otherwise be a false positive.

### Last verified

2026-12-16, tla2tools v1.8.0, Temurin JRE 21. The V0 counts match the 2026-12-12 run exactly, so adding the hook model did not change it.

| Configuration | Generated | Distinct | Result |
| --- | --- | --- | --- |
| `MEEMS.cfg` | 63,156 | 30,328 | no error |
| `MEEMS-live.cfg` | 63,156 | 30,328 | no error, two temporal properties |
| `MEEMS-hook.cfg` | 1,581,552 | 555,851 | no error |
| `MEEMS-hook-live.cfg` | 1,581,552 | 555,851 | no error, two temporal properties |

Removing any one of these hook guards makes TLC report a violation: the swap clock check, the settlement clock check, the settle-once check, the reserve check on claims.

These numbers describe a bounded configuration, not a performance benchmark.

## What is modelled

- `CREATED → FUNDING → LIVE → EXPIRY_PENDING → SETTLING → EXPIRED`
- `LIVE → HALTED` as a fail-stop
- fixed and externally verified randomized expiry as an input assumption
- atomic expiry: time reaches the boundary and trading is disabled in one step
- balance-time exposure, excluding the creator
- buy and sell inventory changes
- fee observation, collection, four-way split and dust
- survival allocation by exposure, creator exclusion, one-time claims
- LP custody booleans and retry count
- fee and token conservation

## Invariants

| Name | Meaning |
| --- | --- |
| `ExpiryImmutable` | The expiry is the committed activation time plus duration |
| `ExpirySafety` | A live market is strictly before expiry |
| `NoTradingAfterExpiry` | Trading requires `now < expiry` |
| `TradingRequiresLiquidity` | Trading requires controlled liquidity |
| `NoEarlySettlement` | Settlement completes only at or after expiry |
| `SingleSettlement` | Settlement implies `EXPIRED`, withdrawn and allocated |
| `NoLPAuthorityAfterWithdrawal` | Withdrawn liquidity cannot be withdrawn again |
| `RewardCreatorExclusion` | The creator earns no survival reward |
| `NoDoubleClaim` | A claimed wallet has no remaining owed reward |
| `TokenConservation` | Pool plus wallets equals fixed supply |
| `FeeConservation` | Collected fees equal all buckets plus outstanding liabilities |
| `RewardSolvency` | Paid plus owed plus reserve never exceeds collected fees |
| `NoTradingInTerminalState` | `EXPIRED` and `HALTED` cannot trade |
| `NoExposureBeforeLive` | No exposure before `LIVE` |
| `RandomExpiryIntegrity` | Random mode requires a verified commitment |

### Hook model

| Name | Meaning |
| --- | --- |
| `NoSwapAtOrAfterExpiry` | No swap ever happened at or after expiry. Swaps are guarded by the clock, not by a flag |
| `LiquidityLockedBeforeExpiry` | A funded market keeps its liquidity until expiry |
| `HookSettlesOnce` | At most one settlement, and only at or after expiry |
| `PrincipalConservation` | Locked, owed and paid principal always add up to what the funder deposited |
| `ClaimsWithinSurvivalReserve` | Paid claims plus the remaining reserve equal the survival share, for any root |
| `ClaimsFollowFinalRoot` | A wallet is paid once, only from a final root, and exactly its attested amount |

## Temporal properties

`ExpiryProgress`: once `EXPIRY_PENDING`, the market eventually reaches `EXPIRED` under weak fairness on collection, settlement, withdrawal, allocation and finalization.

`TimeProgress`: a `LIVE` market eventually reaches `EXPIRY_PENDING` or `HALTED`.

`HookPrincipalReturned` and `HookFeesPaid`: in the hook model, principal and the creator, treasury and community fees are eventually paid, whatever the attestor and guardian do. Nothing similar holds for survival claims, which need a final root.

These assume the chain, the transaction path and at least one crank remain operational. They do not model network failure or recovery.

## Deliberate abstractions

- The AMM, slippage, impermanent loss and quote reserves are not modelled.
- Buy and sell are token movements, not swaps.
- LP withdrawal is atomic and cannot fail.
- Direct secondary-market trading after withdrawal is not modelled.
- Randomness is an input assumption; commit, reveal, proof verification and abort are not modelled.
- Rewards are allocated from a single reserve, not a streaming index.
- `HALTED` has no recovery transition.
- Only one market exists.
- In the hook model, principal is a fixed quote amount with no price impact, and the challenge window is a pending state without a duration.
- The hook model lets the attestor publish any allocation. It does not model how exposure becomes a root.

## Required extensions before production sign-off

1. Quote-asset accounting and AMM price impact.
2. Partial LP positions and failed withdrawals with retries.
3. Direct external swaps after MEEMS withdrawal.
4. A cumulative reward index and per-wallet accrual.
5. Claim authorisation, replay and payout failure.
6. HALTED recovery: resume, settle-at-snapshot, or wind down.
7. Multiple concurrent markets and shared treasury.
8. Randomness commit/reveal/proof/abort.
9. The V1 Merkle-root attestation and challenge window. Partly covered by the hook model; timing and root correctness are not.
10. Time as slots, with drift and transaction latency.

## Correspondence

Hook model to contracts:

| Transition | Contract function |
| --- | --- |
| `HookLaunch` | `MeemsFactory.launch` |
| `HookSwap` | `MeemsHook.beforeSwap` and `afterSwap` |
| `ReachExpiry` | none: the chain clock passes `expiresAt` |
| `HookSettle` | `MeemsVault.settle` |
| `PayFunder`, `ClaimCreator`, `PayTreasury`, `PayCommunity` | the payouts in `settle`, retried by `MeemsVault.release` |
| `ProposeRoot`, `VetoRoot` | `MeemsVault.proposeRoot`, `vetoRoot` |
| `FinalizeRoot` | none: the challenge window ends |
| `ClaimAttested` | `MeemsVault.claim` |
| `HaltMarket` | none: the contracts cannot be paused (D11 is open) |

TLA+ does not prove that Rust or TypeScript implements the model. Correspondence is established by:

- property tests over the domain functions
- integration tests against a local validator and the pinned AMM
- a transition-by-transition mapping table in the V1 program repository
- reconciliation invariants in production

Any implementation transition without a model counterpart is a specification gap.
