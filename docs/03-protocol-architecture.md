# 03 — Protocol architecture (onchain target)

**Status:** Draft for review · **Applies to:** V1 · **Normative model:** `docs/formal/MEEMS.tla`

This document describes the onchain target. V0 is specified separately in `docs/04-v0-contractless.md`. Nothing here should be implemented before the Meteora integration questions in §8 are answered against a pinned program version.

## 1. Design principles

1. **The controller owns the lifecycle; the AMM owns pricing.** MEEMS does not price tokens and does not implement a curve.
2. **The committed expiry is immutable after activation.** No admin path may extend or shorten it.
3. **Settlement is permissionless and idempotent.** A failed attempt is retryable; a successful attempt cannot run twice.
4. **Principal destinations are fixed at launch.** A permissionless crank may move funds only to the addresses the committed policy names.
5. **No hidden authority.** Every privileged instruction is enumerated, emits an event and has a documented emergency scope.
6. **The program does not pretend to control secondary markets.** It controls its designated position and its own state.

## 2. Components

```
                         ┌──────────────────────────────┐
                         │        Next.js on Workers     │
                         │  discovery · market · wallet  │
                         └──────────────┬───────────────┘
                                        │ typed API
                         ┌──────────────▼───────────────┐
                         │      ElysiaJS control plane   │
                         │  launch · indexer · scheduler │
                         │  reconciliation · signing     │
                         └───────┬──────────────┬────────┘
                                 │              │
                 ┌───────────────▼───┐   ┌──────▼──────────────┐
                 │  MEEMS program     │   │  PostgreSQL          │
                 │  lifecycle · fees  │   │  markets · ledger    │
                 │  claims · registry │   │  jobs · audit        │
                 └───────┬────────────┘   └─────────────────────┘
                         │ CPI
          ┌──────────────▼──────────────────────────────┐
          │ Meteora DAMM v2                              │
          │ pool · position NFT · swaps · fee claims     │
          └──────────────┬──────────────────────────────┘
                         │
          ┌──────────────▼──────────────────────────────┐
          │ SPL Token · Arweave/IPFS · randomness source │
          └─────────────────────────────────────────────┘
```

## 3. Version strategy

| Version | Lifecycle authority | Reward accounting | Claim |
| --- | --- | --- | --- |
| V0 | Backend keys | Backend ledger | Backend payout |
| V1 | Anchor program | Committed Merkle root from an indexer | Onchain proof + receipt |
| V2 | Anchor program | Onchain or verified streaming index | Permissionless claim |

V1 deliberately keeps reward accounting offchain while making the **claim** onchain. The reason is in §7: a program that does not see direct AMM transfers cannot compute balance-time exposure by itself.

## 4. Account model

All amounts are integer base units. Timestamps are `i64` Unix seconds.

### 4.1 `ProtocolConfig`

```rust
#[account]
pub struct ProtocolConfig {
    pub version: u8,
    pub bump: u8,
    pub admin: Pubkey,
    pub treasury: Pubkey,
    pub community: Pubkey,
    pub emergency_authority: Pubkey,
    pub paused: bool,
    pub allowed_quote_mints: [Pubkey; 4],
    pub default_creator_bps: u16,
    pub default_survival_bps: u16,
    pub default_treasury_bps: u16,
    pub default_community_bps: u16,
    pub min_initial_liquidity: u64,
}
```

Seeds: `["config"]`.

The admin key is a multisig. `paused` blocks new launches and activation, not claims or settlement.

### 4.2 `Market`

```rust
#[account]
pub struct Market {
    pub version: u8,
    pub bump: u8,
    pub state: MarketState,          // u8
    pub expiry_mode: ExpiryMode,     // u8
    pub creator: Pubkey,             // receives creator fees and LP principal
    pub funder: Pubkey,              // may differ from creator; receives LP principal
    pub mint: Pubkey,
    pub quote_mint: Pubkey,
    pub pool: Pubkey,
    pub position_mint: Pubkey,
    pub position_account: Pubkey,
    pub lp_authority_bump: u8,
    pub quote_vault: Pubkey,
    pub fee_vault: Pubkey,
    pub created_at: i64,
    pub activated_at: i64,
    pub expires_at: i64,
    pub expiry_commitment: [u8; 32],
    pub creator_bps: u16,
    pub survival_bps: u16,
    pub treasury_bps: u16,
    pub community_bps: u16,
    pub total_exposure: u128,
    pub reward_reserve: u64,
    pub reward_root: [u8; 32],
    pub reward_allocated: bool,
    pub lp_withdrawn: bool,
    pub settled: bool,
    pub halted_reason: u8,
    pub settlement_attempts: u16,
    pub flags: u8,
}
```

Seeds: `["market", mint]`.

Notes:

- `expires_at = activated_at + duration`; both are set before activation. The program rejects any later write to either field.
- `funder` is recorded at funding. It is the only destination for LP principal.
- `reward_root` is a Merkle root over `(wallet, amount)` leaves. It is written once.
- `settlement_attempts` is diagnostic, not a guard. Guards are the boolean flags.
- `flags` reserves bits for `principal_returned`, `residual_burned`, `fees_swept`. A boolean per concern is clearer during audit; use separate fields if the account size allows.

### 4.3 `LpAuthority` / position custody

The LP position authority is a PDA:

```
seeds = ["lp", market]
```

The position NFT or position account is held in a token account owned by this PDA:

```
position_account = ATA(position_mint, authority = lp_authority)
```

No human key can sign for the position. Withdrawal is possible only through `withdraw_liquidity`, which enforces state and destination.

### 4.4 `MemeRecord`

```rust
#[account]
pub struct MemeRecord {
    pub version: u8,
    pub bump: u8,
    pub creator: Pubkey,
    pub content_hash: [u8; 32],
    pub perceptual_hash: u64,
    pub metadata_uri: [u8; 200],     // bounded; offchain JSON
    pub source_type: u8,             // IMAGE, GIF, POST, COLLECTION
    pub source_url_hash: [u8; 32],   // hash, not the raw URL
    pub created_at: i64,
    pub verification_status: u8,     // UNVERIFIED, HASHED, REVIEWED, REMOVED
    pub market: Option<Pubkey>,
}
```

Seeds: `["meme", content_hash]`.

The registry is independent of the market. It survives expiry and supports resurrection with a new market identity.

### 4.5 `ClaimReceipt`

```rust
#[account]
pub struct ClaimReceipt {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub amount: u64,
    pub claimed_at: i64,
    pub bump: u8,
}
```

Seeds: `["claim", market, owner]`.

One receipt per wallet per market. The account existence is the replay guard; the amount is recorded for audit.

### 4.6 Optional `Participant`

Only needed if V2 moves exposure onchain or if the program streams rewards. In V1 the indexer owns exposure and the program only verifies the committed root.

```rust
#[account]
pub struct Participant {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub balance: u64,
    pub exposure: u128,
    pub last_update: i64,
    pub reward_index: u128,
    pub claimed: u64,
    pub bump: u8,
}
```

Seeds: `["participant", market, owner]`.

### 4.7 Vaults

| Vault | Authority | Holds |
| --- | --- | --- |
| `quote_vault` | market PDA | Initial quote liquidity and settlement proceeds |
| `fee_vault` | market PDA | Collected fees awaiting split and claims |
| `position_account` | LP authority PDA | The AMM position NFT/account |

Quote and fee vaults are separate so that claims cannot touch principal. This is a hard requirement: rewards are paid from `fee_vault` only.

## 5. Instructions

All instructions are idempotent where they can be retried. All privileged instructions emit an event with the actor, market and resulting state.

| Instruction | Caller | Guard | Effect |
| --- | --- | --- | --- |
| `initialize_protocol` | admin | once | Create config |
| `create_meme_record` | creator | content hash unique, metadata bounded | Registry entry |
| `create_mint` | creator | config not paused | SPL mint, fixed supply, revoke mint authority |
| `create_market` | creator | meme record exists, bps sum = 10,000, tier valid, quote allowed | Market account, vaults, PDAs |
| `fund_market` | creator/funder | state `CREATED`, amount ≥ minimum | Create DAMM pool + position, deposit, custody, `FUNDING` |
| `activate_market` | anyone | `FUNDING`, funded, expiry committed, not paused | `LIVE` |
| `collect_fees` | anyone | state `LIVE`/`EXPIRY_PENDING`/`SETTLING` | CPI claim to `fee_vault`, emit amount |
| `expire_market` | anyone | `LIVE`, `now >= expires_at` | `EXPIRY_PENDING`, trading disabled |
| `begin_settlement` | anyone | `EXPIRY_PENDING`, `now >= expires_at` | `SETTLING` |
| `withdraw_liquidity` | anyone | `SETTLING`, not withdrawn | CPI withdraw to vaults, principal to `funder`, burn residual, mark |
| `commit_rewards` | attestor/multisig | withdrawn, not allocated | Write root + reserve |
| `claim_reward` | holder | allocated, valid proof, no receipt | Transfer from `fee_vault`, create receipt |
| `claim_creator` | creator | allocated, owed > 0 | Transfer creator bucket |
| `claim_treasury` | treasury | allocated, owed > 0 | Transfer treasury bucket |
| `claim_community` | community | allocated, owed > 0 | Transfer community bucket |
| `halt_market` | emergency authority | `LIVE`, enumerated reason | `HALTED` |
| `resolve_halt` | admin + timelock | `HALTED`, published plan | Resume/settle/wind down |
| `close_market` | anyone | `EXPIRED`, all buckets claimed | Close accounts, rent back |

### 5.1 `create_market` validation

- `creator_bps + survival_bps + treasury_bps + community_bps == 10_000`.
- Duration is one of the approved tiers for the selected mode.
- `expires_at` is strictly in the future and within the tier.
- For `RANDOM`, `expiry_commitment` is present and the provider/request is recorded.
- Quote mint is allowlisted.
- The meme record is not already bound to a live market.

### 5.2 `fund_market`

- Transfers quote into `quote_vault`.
- Creates the DAMM v2 pool and position through CPI (or verifies a pool created in the same transaction).
- Deposits the initial liquidity.
- Transfers the position NFT/account to `position_account`, owned by `lp_authority`.
- Records `funder`, `pool`, `position_mint`, `position_account`.
- Sets `funded`/`FUNDING`.

The transaction MUST fail atomically if any step fails. There is no state in which the market is funded but the position is not under custody.

### 5.3 `withdraw_liquidity`

Sequence:

1. Require `SETTLING`, `now >= expires_at`, `!lp_withdrawn`.
2. CPI to DAMM v2 to withdraw the full position into the market's token accounts.
3. Transfer quote principal to `funder`. The destination is fixed; the caller cannot choose it.
4. Burn residual meme tokens held by the controller, per policy.
5. Set `lp_withdrawn = true`, `lp_controlled = false`.
6. Emit amounts and signatures.

If the CPI fails, the transaction reverts and the market stays `SETTLING`. Retry is safe. Do not set flags before the CPI unless the instruction is structured as checks-effects-interactions with a pending flag that cannot be reused to double-withdraw.

### 5.4 `commit_rewards`

- Only after `lp_withdrawn`.
- Root covers eligible wallets after exclusions.
- Reserve equals the survival bucket actually collected; it cannot exceed `fee_vault` balance attributable to survival.
- Once written, the root is immutable.
- If no eligible exposure exists, the reserve is assigned to the treasury and the root is empty.

The attestor is a trust boundary in V1. It must be a multisig or a bonded service with a published methodology and a challenge window. See §7.

### 5.5 `claim_reward`

- Verify the Merkle leaf `(owner, amount)` against `reward_root`.
- Reject if `ClaimReceipt` exists.
- Reject if `amount == 0` or `amount > fee_vault` available for survival.
- Transfer from `fee_vault`, create receipt.
- The receipt is created in the same transaction; a duplicate claim fails on account init.

## 6. Expiry controller

The program, not a cron job, is the source of truth.

```
LIVE
  │  expire_market (anyone, now >= expires_at)
  ▼
EXPIRY_PENDING   trading disabled in the controller
  │  begin_settlement (anyone)
  ▼
SETTLING
  │  withdraw_liquidity (anyone; destination fixed)
  │  collect_fees (anyone)
  │  commit_rewards (attestor, after withdrawal)
  ▼
EXPIRED          claims open
```

Crank design:

- A public endpoint and a permissionless instruction let anyone trigger expiry.
- The backend also schedules attempts, but it is an accelerator, not the authority.
- Every attempt is keyed by `(market, operation, attempt)`.
- A failed CPI does not advance state. A landed transaction is reconciled by signature before retry.
- Alerts fire if `now > expires_at + 5 minutes` and the market is still `LIVE`, or if `SETTLING` lasts beyond a published SLA.

**What the controller cannot do:** stop direct swaps in the DAMM pool while liquidity remains. Even `expire_market` only disables MEEMS's own state and routing. If the LP position is still in the pool, external clients can trade against it. The guarantee is that MEEMS withdraws its controlled liquidity and closes its market, not that the pool is instantly untradable.

## 7. Reward observation: the unresolved core

The formal model assumes exposure is observed. Onchain, that is the hardest part of V1.

A program that only owns a position NFT does **not** see who holds the SPL token. Direct DAMM swaps move tokens between user accounts and the pool without calling MEEMS. Therefore a pure "MEEMS program reads balances" design cannot compute balance-time exposure.

Options:

| Option | How exposure is observed | Strength | Cost |
| --- | --- | --- | --- |
| A. Program-owned pool | All swaps CPI through MEEMS | Strong; program sees every trade | Custody, composability loss, custom routing |
| B. Transfer hook | Token-2022 hook updates exposure | Strong if every transfer goes through the hook | Token-2022 dependency, integration constraints, rejected for V1 |
| C. Indexer + committed root | Indexer reads chain, publishes Merkle root; program verifies claims | Pragmatic; claims are trustless, accounting is attested | Indexer trust, challenge design, liveness |
| D. No onchain rewards | Lifecycle onchain; rewards offchain | Simplest | Weakest guarantee; V1 without reward enforcement |

**Recommendation for V1: C.** The lifecycle is program-enforced; the reward ledger is computed by an indexer and committed as a Merkle root. Claims are onchain and replay-protected. The attestor is a multisig or bonded service, and a challenge window lets anyone dispute a root before claims open.

This is weaker than option A and must be labelled accordingly. It is materially stronger than V0 because the claim path cannot be censored by a backend payout job and the root is public.

Option A is the V2 direction if the product proves that routing through MEEMS is acceptable. Option B remains rejected until the token program can be changed without breaking composability.

**Do not describe V1 rewards as fully onchain.** The claim is onchain; the accounting is attested.

## 8. DAMM v2 integration contract

The following must be verified against a pinned Meteora program version and SDK before implementation. Do not code against assumptions.

### 8.1 Program and SDK

- [ ] Pin the DAMM v2 program ID and SDK version in `packages/protocol` and CI.
- [ ] Record the program upgrade authority and changelog process.
- [ ] Vendor the IDL or generate types from a pinned source.
- [ ] Add a local-validator fixture that creates a pool and position.

### 8.2 Position custody

- [ ] How is a position represented: NFT mint, position account, or both?
- [ ] Who can withdraw: the position owner, a delegate, or a lock authority?
- [ ] Does locking/vesting prevent withdrawal by the owner? For how long?
- [ ] Can the position be transferred while locked?
- [ ] What happens to the position if the pool is paused or the program is upgraded?
- [ ] What is the exact account list for deposit, withdraw and claim-fee CPIs?

### 8.3 Fees

- [ ] Which token are fees denominated in?
- [ ] Are fees claimable per position, per pool, or globally?
- [ ] Can fees be claimed while the position is locked?
- [ ] Is there a protocol fee or referrer share that changes the amount?
- [ ] How does the fee schedule change over time, and can it be changed after pool creation?
- [ ] What is the claim instruction's authority requirement?

### 8.4 Pool lifecycle

- [ ] Can a pool be paused, frozen or disabled? By whom?
- [ ] Does the AMM expose a "close pool" instruction, and what does it require?
- [ ] What happens to swaps after all liquidity is withdrawn?
- [ ] Can a third party add liquidity to the same pool? If yes, MEEMS does not control total liquidity.
- [ ] Can a third party create another pool for the same mint? (Assume yes.)
- [ ] How does the AMM handle a token with a revoked mint authority and fixed supply?

### 8.5 Failure modes

- [ ] Withdraw with zero liquidity.
- [ ] Withdraw with one side depleted.
- [ ] Claim fees with no fees.
- [ ] CPI with stale oracle/price accounts, if any.
- [ ] Program upgrade between quote and execution.

Until these are answered, the V1 account and instruction design is provisional.

## 9. Settlement accounting

At settlement, the controller holds:

- quote in `quote_vault`
- meme tokens in the token vault or position
- collected fees in `fee_vault`

Rules:

1. Quote principal returns to `funder`.
2. Residual meme tokens are burned, not sold, unless a superseding decision says otherwise.
3. `fee_vault` is split by the committed basis points.
4. Survival rewards are paid only from the survival bucket.
5. Creator, treasury and community claims are separate instructions.
6. Dust goes to the treasury.
7. Settlement is complete only when the root is committed, liquidity is withdrawn and the state is `EXPIRED`. Unclaimed rewards remain claimable; they do not block settlement.

The accounting identity is the `FeeConservation` invariant. The implementation must expose a reconciliation query that sums every bucket and compares it to collected fees.

## 10. Authority and upgrades

| Authority | Holder | Powers | Limits |
| --- | --- | --- | --- |
| Program upgrade | Multisig + timelock | Deploy new code | Cannot rewrite committed market state without a migration |
| Config admin | Multisig | Pause launches, update defaults | Cannot touch live market expiry or balances |
| Emergency | Multisig | Halt a live market | Cannot withdraw principal or redirect fees |
| Attestor | Multisig/bonded service | Commit reward root | Root immutable once written; challenge window |
| LP authority | PDA | Withdraw position | Only via `withdraw_liquidity`, only after expiry, only to fixed destinations |

The upgrade authority is a centralisation risk. Disclose it. A timelock and a published upgrade policy are minimums, not decentralisation.

## 11. Events and indexing

Events:

```
MarketCreated(market, creator, mint, pool, expires_at, mode)
MarketFunded(market, funder, quote_amount, position)
MarketActivated(market, activated_at, expires_at)
FeesCollected(market, quote_amount, slot)
ExpiryReached(market, expires_at, slot)
LiquidityWithdrawn(market, quote_amount, token_amount, slot)
RewardsCommitted(market, root, reserve)
RewardClaimed(market, owner, amount)
MarketSettled(market, slot)
MarketHalted(market, reason)
```

Indexer requirements:

- consume Geyser/Yellowstone or a provider stream
- handle forks and finality explicitly; do not credit unfinalised balance changes
- checkpoint by slot and signature
- idempotent writes keyed by signature and instruction index
- backfill from a known slot
- expose lag and reconciliation metrics

## 12. Invariants mapped to implementation

| Formal invariant | Implementation check |
| --- | --- |
| `ExpiryImmutable` | `expires_at` written only in `create_market`/`activate_market`; no setter |
| `ExpirySafety` | `expire_market` requires `now >= expires_at`; trading paths require `LIVE` and `now < expires_at` |
| `NoTradingAfterExpiry` | controller instruction guards; UI reads state, not clock |
| `TradingRequiresLiquidity` | `LIVE` requires `lp_controlled` |
| `NoEarlySettlement` | settlement guards |
| `SingleSettlement` | `settled` flag + account state |
| `NoLPAuthorityAfterWithdrawal` | `lp_withdrawn` and PDA signer guard |
| `RewardCreatorExclusion` | root construction excludes creator; program rejects creator leaf |
| `NoDoubleClaim` | `ClaimReceipt` PDA init fails on duplicate |
| `TokenConservation` | mint supply fixed; burn only via controller; reconciliation |
| `FeeConservation` | bucket accounts + reconciliation query |
| `RewardSolvency` | reserve ≤ fee vault survival balance; claims cannot exceed |
| `NoExposureBeforeLive` | exposure starts at activation |
| `SettlementConsistency` | `EXPIRED` requires withdrawn + allocated |

## 13. Open questions

- Does V1 use the indexer-attested root (recommended) or delay onchain rewards to V2?
- Who is the attestor, and what bond or challenge period makes the root credible?
- Does the AMM let a third party add liquidity to the MEEMS pool, and how is that disclosed?
- Can the position be locked for the full market duration, and does the lock survive an AMM upgrade?
- What is the migration path if DAMM v2 changes its position representation?
- Is the LP principal return to the funder legally clean in target jurisdictions?
