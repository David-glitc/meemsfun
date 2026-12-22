# 02 — Reward mechanism

**Status:** Draft for review · **Applies to:** V0, V1 · **Model:** `docs/formal/MEEMS.tla`

## 1. Objective

Reward participants for **remaining exposed to the market over its life**, not for winning a last-second race. The mechanism must be:

- computable from onchain balances and time
- neutral to splitting a balance across wallets
- impossible to inflate by self-reported holding
- funded only by fees actually collected
- simple enough to explain before a user signs

## 2. Why not last-holder-standing

A last-holder bonus rewards refusing to sell even as the market deteriorates. It creates a coordination game with a single winner, favours concentrated wallets, and invites wash trading between related wallets to manufacture the "last" position.

If a last-holder element is added later, it MUST be a small secondary bonus with a snapshot, a minimum holding threshold and a published fallback if no wallet qualifies. It MUST NOT be the primary reward.

## 3. The reward base

Let:

- `B_i(t)` = wallet `i`'s eligible token balance at time `t`
- `T0` = activation time
- `Te` = expiry time
- `F_s` = survival reward reserve, in quote base units, funded from collected fees
- `E_i` = `∫[T0, Te] B_i(t) dt` = balance-time exposure
- `E_total` = `Σ_i E_i`

Then:

```
R_i = floor(F_s * E_i / E_total)        if E_total > 0
R_i = 0                                 if E_total = 0
```

The reserve goes to the treasury when no eligible exposure exists. Rounding dust also goes to the treasury.

### Why balance-time and not mark-to-market

A price-weighted score `∫ B_i(t) P(t) dt` rewards a whale or creator who can move the price. Balance-time is observable from token balances alone, is independent of price manipulation, and is cheaper to verify. It does not measure profit; it measures committed exposure. That is the intended behaviour.

### Creator and protocol exclusion

The following balances are excluded from `B_i`:

- the creator's wallet and disclosed related wallets
- the treasury, community and protocol-owned wallets
- the MEEMS-controlled LP position and any program-owned custody account
- market-maker or incentive wallets designated by the protocol

Exclusion is by published address list and, where possible, by account ownership. A creator can still buy through a fresh wallet; onchain exclusion is not sybil-proof. That limitation is disclosed and monitored.

## 4. Accrual algorithm

Do not iterate over all holders on every block. Settle exposure when a balance changes:

```
on_balance_change(wallet, new_balance, now):
    exposure[wallet] += balance[wallet] * (now - last_update[wallet])
    balance[wallet]   = new_balance
    last_update[wallet] = now
```

At settlement:

```
for each wallet:
    exposure[wallet] += balance[wallet] * (expiry - last_update[wallet])
total = sum(exposure)
```

This is `O(1)` per transfer and `O(n)` once at settlement. It is exactly the integral, assuming balances only change at observed events.

### Time source

- V0: the indexer records the chain timestamp and slot of each balance change.
- V1: if accounting is onchain, the program uses the clock sysvar; the indexer is used only for reconciliation.
- Rounding and ordering must be deterministic. Two events in the same slot need a defined order or a slot-level aggregation.

### Integer arithmetic

- Amounts: `u64` base units.
- Exposure: `u128`.
- Intermediate `F_s * E_i`: use `u128` or wider; reject if it would overflow rather than wrapping.
- Scale: define `SCALE = 10^18` only if a cumulative index is used. A single settlement division does not need a scale.
- Never use floating point.

## 5. Cumulative index variant

A single settlement index is sufficient when the reserve is fixed at expiry:

```
RPE = floor(F_s * SCALE / E_total)      // reward per unit of exposure
R_i = floor(E_i * RPE / SCALE)
```

If rewards must accrue continuously (for display or streaming), use a per-second index over total eligible balance:

```
I_{k+1} = I_k + floor(rate_k * SCALE / total_eligible_balance_k)
accrued_i += floor((I_now - I_last_i) * balance_i / SCALE)
I_last_i = I_now
```

This is the standard accumulator pattern. It is scalable but introduces rounding at every step; the single settlement index has less dust and is preferred for V1. If streaming is added, the dust destination and the invariant must be re-verified.

## 6. Fee source and allocation

**Important correction to the original proposal:** Meteora DAMM v2 swap fees accrue to the LP position. They do not automatically create a separate creator fee stream. MEEMS must define where its distributable revenue comes from.

The coherent V0/V1 model:

1. The creator funds the initial LP position.
2. The position earns swap fees.
3. MEEMS, as custodian of the position, claims fees on a schedule.
4. Claimed fees are split according to the committed basis points.
5. LP **principal** is returned to the funder at expiry, net of impermanent loss and settlement costs.

This makes the creator's economics explicit: they own the principal and the largest share of fees, while participants receive a defined share of the same fee stream. It does not create a yield from nothing.

Illustrative split of **collected** fees:

| Bucket | Share | Purpose |
| --- | --- | --- |
| Creator | 50% | Compensation for content, liquidity and risk |
| Survival rewards | 25% | Balance-time participant rewards |
| Treasury | 15% | Operations, audits, settlement costs |
| Community | 10% | Meme incentives, curation, moderation |

These are illustrative, not final. They must be simulated against volume, duration and liquidity.

### Definitions

| Term | Meaning |
| --- | --- |
| Gross swap fee | The fee charged by the AMM on a swap |
| Claimable fee | The portion of gross fees attributable to the MEEMS-controlled position and available to claim |
| Collected fee | A claimable fee actually transferred into the MEEMS fee vault |
| Distributable fee | Collected fee minus documented settlement costs |
| Survival reserve | The survival bucket accumulated from distributable fees |
| Outstanding liability | Allocated but unclaimed rewards |
| Creator revenue | The creator bucket, paid only from collected fees |

Never distribute an anticipated fee. Never pay a reward from LP principal.

### Fee conservation

For every collected base unit:

```
collected =
    creator_owed + creator_paid
  + survival_reserve + survival_owed + survival_paid
  + treasury_owed + treasury_paid
  + community_owed + community_paid
```

Rounding dust is assigned to the treasury, so the identity is exact. This is the `FeeConservation` invariant in the formal model.

## 7. Sybil and wash-trading limits

### Splitting is neutral by construction

Because exposure is additive, splitting a balance across wallets preserves the cluster's total exposure. Without per-wallet thresholds, splitting does not increase the total reward. This is a deliberate property: the mechanism should not depend on wallet-count detection.

The moment the design adds a per-wallet minimum, a streak bonus or a wallet-count multiplier, it becomes sybil-sensitive. Any such addition requires an explicit anti-sybil analysis.

### Wash trading is not free

A wash trade pays swap fees. If the trader is also the reward recipient, part of the fee returns as reward. The net cost depends on the fee split and the trader's share of exposure. A creator who is both sides of a trade can recycle fees and farm the survival bucket.

Mitigations, in order of strength:

1. Exclude creator, treasury and disclosed related wallets from rewards.
2. Require a minimum net quote contribution per wallet, measured over the market's life, not per trade.
3. Cap a wallet's reward relative to the fees it actually paid, with the excess to the treasury.
4. Monitor circular funding, self-trades and volume concentration; publish the methodology.
5. Do not reward raw volume. Rewards are based on exposure, not trading activity.

None of these is a proof. The honest claim is that wash trading is made costly and observable, not impossible.

## 8. Last-holder bonus (deferred)

Not in V0 or V1. If added:

- snapshot at expiry, after excluding controller, creator and program accounts
- minimum holding threshold and minimum holding duration
- allocate a small fixed share, never the majority
- if no wallet qualifies, the allocation goes to the published fallback
- never reward a single "last seller" or the last transaction

## 9. Worked example

Assumptions:

- Survival reserve `F_s = 1,000` quote units
- Two eligible wallets
- Alice holds 100 tokens for the full 10-hour market
- Bob holds 300 tokens for the first 5 hours, then sells

Exposure:

- Alice: `100 × 10 = 1,000`
- Bob: `300 × 5 = 1,500`
- Total: `2,500`

Rewards:

- Alice: `floor(1,000 × 1,000 / 2,500) = 400`
- Bob: `floor(1,000 × 1,500 / 2,500) = 600`
- Dust: `0`

Bob held more capital for half the time and earned more; Alice held less for longer and still earned a meaningful share. Neither outcome depends on the final price.

## 10. Simulation plan

Before implementation, simulate at least 1,000 markets across:

- six duration tiers
- three liquidity classes
- four reward scenarios (A–D in `docs/00-product-thesis.md`)
- creator allocation, insider concentration and wash-trading intensity
- price volatility and holding-period distributions

Outputs:

- median and reward-adjusted holding duration
- creator revenue per market
- LP capital efficiency and average slippage
- survival reward concentration (Gini)
- settlement failure probability
- participant economics after fees
- wash-trading ratio and reward leakage

The simulation is a gate, not a marketing asset. Publish the assumptions and the negative results.

## 11. Open questions

- Is the 50/25/15/10 split defensible after simulation, or should the creator share fall for short markets?
- Should the survival reserve accrue per second or be funded only at settlement?
- What is the minimum net quote contribution that deters wash trading without excluding small participants?
- Are creator-related wallets identifiable enough to exclude, and what is the appeal process?
- Does paying quote-asset rewards create a securities or money-transmission issue in target jurisdictions?
