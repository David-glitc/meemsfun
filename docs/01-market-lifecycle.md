# 01 — Market lifecycle

**Status:** Draft for review · **Applies to:** V0, V1 · **Normative model:** `docs/formal/MEEMS.tla`

## 1. Commitments before capital

A MEEMS market MUST publish, before the first trade:

| Commitment | Meaning |
| --- | --- |
| `mint` | The SPL token mint, fixed supply, mint authority revoked |
| `pool` | The designated DAMM v2 pool |
| `position` | The LP position NFT or position account under MEEMS custody |
| `expires_at` | The absolute expiry timestamp, or the verifiable process that fixes it |
| `expiry_mode` | `FIXED`, `RANDOM` or `EPOCH` |
| `fee_split` | Creator, survival, treasury and community basis points, summing to 10,000 |
| `settlement_policy` | Where LP principal, residual tokens and dust go |
| `trust_level` | `SERVER_MANAGED` or `ONCHAIN_ENFORCED` |
| `halt_policy` | Who may halt, under which enumerated conditions, and how settlement resumes |

A market that cannot publish all of these is not a MEEMS market.

## 2. State machine

```
CREATED ──► FUNDING ──► LIVE ──► EXPIRY_PENDING ──► SETTLING ──► EXPIRED
                           │
                           └──► HALTED   (fail-stop; recovery must be defined)
```

| State | Meaning | Entry guard | Trading | LP withdrawal |
| --- | --- | --- | --- | --- |
| `CREATED` | Meme validated, market record created | Content hash and metadata committed | No | No |
| `FUNDING` | Initial liquidity deposited, pool configured | Funding transaction confirmed | No | No |
| `LIVE` | Trading enabled, fees and exposure accrue | LP custody confirmed, expiry committed | Yes | No |
| `EXPIRY_PENDING` | Expiry reached, trading disabled | `now >= expires_at` | No | No |
| `SETTLING` | Liquidity withdrawn, fees allocated, rewards committed | Settlement started after expiry | No | In progress |
| `EXPIRED` | Market closed, claims available | Liquidity withdrawn and rewards allocated | No | Complete |
| `HALTED` | Emergency stop | Enumerated emergency condition | No | Frozen pending recovery |

### Transition rules

1. `CREATED → FUNDING` requires a valid `MemeRecord` and a committed expiry.
2. `FUNDING → LIVE` requires confirmed LP custody, a funded pool and a committed fee split. It MUST NOT be possible to activate a market whose expiry can still change.
3. `LIVE → EXPIRY_PENDING` is permissionless and MUST be atomic with disabling trading in the controller. The clock reaching expiry and the state change happen together from the controller's perspective.
4. `EXPIRY_PENDING → SETTLING` requires `now >= expires_at` and no trading enabled.
5. `SETTLING → EXPIRED` requires liquidity withdrawn, rewards allocated, fees collected and settlement idempotency recorded.
6. `LIVE → HALTED` is exceptional. It MUST NOT allow the creator or operator to withdraw liquidity early. A halted market requires a published recovery or wind-down procedure.
7. No state ever returns to `LIVE`. Expiry is monotonic.

## 3. Expiry modes

### 3.1 Fixed

The creator selects a duration from an approved tier. The expiry is `activated_at + duration`, committed before trading. It cannot be changed after activation.

### 3.2 Randomized

Randomness exists to prevent last-second timing games, not to let the creator choose a favourable outcome.

Requirements:

- The permitted range is published before funding.
- The creator commits to the randomness request before trading.
- The final expiry is derived from a value the creator cannot predict or grind.
- The result is committed before the first trade.
- If the randomness source fails, the market does not activate; it does not fall back to a creator-chosen duration.

Acceptable constructions:

1. A verifiable randomness provider whose proof is checked onchain or by a documented verifier, with the request committed before activation.
2. Commit-reveal using a future chain value that was unknown at commit time. The reveal must be bounded by a deadline; failure aborts the launch rather than silently choosing a duration.

The creator must not be the only party able to reveal, and must not be able to retry the reveal to obtain a different result.

### 3.3 Epoch

Expiry aligns to a public time boundary (for example the next UTC day or week) with a minimum duration. The boundary is fixed by the protocol, not the creator. Epoch markets are suitable for recurring community formats.

## 4. Duration tiers

Arbitrary durations create unpredictable liquidity requirements and make markets incomparable. V0 and V1 support a curated set.

| Tier | Duration | Intended market | Minimum initial liquidity class |
| --- | --- | --- | --- |
| Flash | 10–60 minutes | Experimental, high-attention moments | S |
| Sprint | 1–6 hours | Short viral cycles | S |
| Daily | 24 hours | Daily meme cycle | M |
| Weekly | 7 days | Community meme | M |
| Seasonal | 45 days | Longer narrative | L |
| Annual | 365 days | Long-lived community | L + staged provisioning |

The one-minute market is explicitly **not** supported initially. Block time, confirmation, indexer lag and settlement make a one-minute lifecycle mostly execution uncertainty. Ten minutes is the floor until measured otherwise.

Liquidity classes are illustrative and must be calibrated by simulation:

| Class | Indicative quote liquidity | Requirement |
| --- | --- | --- |
| S | 5,000–10,000 | Short markets only |
| M | 25,000 | Daily and weekly |
| L | 100,000+ | Seasonal and annual |

A 365-day market is a different product, not a longer Flash market. It requires stronger custody, staged provisioning, a longer disclosure and a separate risk review. It MUST NOT launch in V0.

## 5. Settlement policy

The default policy, subject to the legal decision in `docs/08-open-decisions.md`:

1. At expiry, stop accepting new trades through MEEMS.
2. Collect all claimable fees.
3. Withdraw the MEEMS-controlled LP position.
4. Return **LP principal** to the wallet that funded it, net of fees and settlement costs. Holders have no claim on LP principal.
5. Apply the disclosed residual-token policy. The default is to burn residual tokens held by the controller, not to sell them into a secondary market.
6. Allocate the survival reserve by balance-time exposure.
7. Transfer rounding dust to the treasury.
8. Mark the market `EXPIRED` and publish the settlement report.

This policy is deliberately conservative: it avoids turning the market into a redemption promise and avoids a post-expiry token dump by the controller. It does **not** guarantee that holders recover capital.

**Trading at expiry:** holders are not promised an exit at the expiry timestamp. Liquidity is being withdrawn. The UI MUST say that trading ends at expiry and that remaining tokens may have no MEEMS liquidity.

**Secondary markets:** a third party can create another pool for the same SPL token. MEEMS cannot prevent it and does not control it. The archive records the MEEMS market's history, not the token's entire future.

## 6. Time semantics

- Expiry is an absolute Unix timestamp in seconds, stored onchain or in the market record.
- The chain clock is the reference. UI clocks are informational.
- A timestamp does not execute code. Expiry requires a transaction. Permissionless cranks, keepers and user actions are all acceptable triggers; the protocol must not depend on one operator.
- Settlement is retryable. A failed attempt does not change the committed expiry.
- `now >= expires_at` is a boundary. Trades at exactly `expires_at` are rejected.
- The model uses a logical clock and no transaction latency. Production MUST define behaviour for transactions that land after expiry and for clock drift.

## 7. HALTED

`HALTED` exists for security, integration or emergency failures. It is a **fail-stop**, not a refund path.

Minimum requirements before exposing it to users:

- Enumerated conditions, not operator discretion.
- A multisig or timelock authority.
- A published recovery procedure: resume, settle at a defined snapshot, or wind down.
- No ability for the creator to withdraw LP principal while halted.
- An incident log and user notice.

The current TLA+ model has no recovery transition from `HALTED`. That is intentional for the initial safety model and is a production gap.

## 8. Invariants

The formal model checks these bounded invariants. The implementation must preserve them.

| Invariant | Statement |
| --- | --- |
| `ExpiryImmutable` | The expiry equals the committed activation time plus duration |
| `ExpirySafety` | A `LIVE` market is strictly before expiry |
| `NoTradingAfterExpiry` | Trading is enabled only before expiry |
| `TradingRequiresLiquidity` | Trading requires controlled liquidity |
| `NoEarlySettlement` | Settlement completes only at or after expiry |
| `SingleSettlement` | A settled market is `EXPIRED` with LP withdrawn and rewards allocated |
| `NoLPAuthorityAfterWithdrawal` | Withdrawn liquidity cannot be withdrawn again |
| `RewardCreatorExclusion` | The creator earns no survival reward |
| `NoDoubleClaim` | A claim receipt cannot be reused |
| `TokenConservation` | Pool inventory plus wallet balances equals fixed supply |
| `FeeConservation` | Every collected base unit is allocated to exactly one bucket |
| `RewardSolvency` | Paid plus outstanding rewards plus reserve never exceed collected fees |
| `NoExposureBeforeLive` | No exposure accrues before trading starts |
| `SettlementConsistency` | Settlement completion implies withdrawal and allocation |

## 9. Open questions

- Who owns LP principal at expiry? (Default above: the funder.)
- Is the settlement policy a redeemable claim in any jurisdiction?
- What is the minimum liquidity for each tier after simulation?
- Can a halted market be settled at a snapshot, and who attests the snapshot?
- Does `EPOCH` belong in V1 or V2?
