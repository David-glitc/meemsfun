# 04 — V0 contractless MVP

**Status:** Draft for review · **Applies to:** V0 · **Trust level:** `SERVER_MANAGED`

## 1. Scope

V0 proves demand and the reward economics without deploying a custom MEEMS program. It uses existing Solana programs, a backend control plane and a public disclosure of what is and is not enforced.

V0 is not a trustless protocol. It is an operated market venue with published rules, segregated authorities and auditable accounting.

### What V0 can do

- create an SPL token with fixed supply and revoked mint authority
- create a Meteora DAMM v2 pool and fund a position
- hold the position under a dedicated MEEMS LP authority
- publish a committed expiry and fee split in the market record
- index balances, trades and fees
- calculate balance-time exposure
- collect fees and split them
- withdraw the controlled position at expiry
- pay creator and participant rewards from collected fees
- publish a settlement report

### What V0 cannot guarantee

| Capability | V0 reality |
| --- | --- |
| Expiry enforced by code | Backend commitment and operation, not an immutable program |
| LP cannot be withdrawn early | It can, by the MEEMS LP authority. This is a custody trust assumption |
| Direct AMM trading stops at expiry | No. MEEMS can stop routing and withdraw its liquidity; others can still trade while liquidity exists |
| Rewards are trustless | No. Backend accounting and payouts |
| Random expiry is verifiable | Only if a provider proof is checked and published; still operated |
| Token cannot be re-pooled | No. Anyone can create another pool for the mint |
| Settlement is permissionless | The API trigger is public; execution is operated |

Every market surface displays `SERVER_MANAGED` with a link to this disclosure.

## 2. Architecture

```
Next.js on Workers
  feed · market · trade · countdown · rewards · archive
        │
        ▼
ElysiaJS control plane (Bun)
  launch · market service · fee collector · exposure engine
  expiry scheduler · settlement · reconciliation · signing
        │
        ├── PostgreSQL: markets, balances, fees, jobs, ledger
        ├── Solana RPC/WebSocket: transactions, confirmations
        ├── Meteora SDK: pool, position, deposit, withdraw, claim
        ├── Arweave/IPFS: meme media and metadata
        └── KMS/HSM/MPC: signing authorities
```

The backend is the control plane. Solana and Meteora are the execution and settlement infrastructure.

## 3. Authorities

Never use one unrestricted key for everything.

| Authority | Purpose | Custody | Limits |
| --- | --- | --- | --- |
| Launch signer | Create mints, pools, positions | KMS/HSM | Allowed programs and mints; no transfers to arbitrary destinations |
| LP authority | Deposit and withdraw the controlled position | HSM/MPC, highest security | Only the designated position; withdrawal only after expiry, destination fixed |
| Fee collector | Claim AMM fees | KMS | Only claim instructions for allowlisted pools |
| Distribution signer | Pay creator and rewards | KMS/HSM, capped hot wallet | Amount caps, destination allowlist, daily limit |
| Treasury authority | Protocol treasury | Multisig | Separate governance |

Requirements:

- Separate keys, separate policies, separate audit logs.
- No key in an application environment variable. Use a managed signer.
- The signer interface is abstracted so a development keypair can be replaced by KMS/HSM/MPC without changing callers.
- Every signing request is logged with the intent, policy decision and signature (never the key).
- Key rotation and revocation are rehearsed before mainnet.

## 4. Launch flow

1. Creator connects a wallet and submits a meme (image, GIF, post screenshot or collection).
2. The API validates file type by magic bytes, size, dimensions and animation limits.
3. The API computes SHA-256 and a perceptual hash; rejects exact and near duplicates.
4. Media is pinned to Arweave or IPFS; an immutable metadata URI is stored.
5. Creator selects a duration tier, quote asset, fee split and settlement policy.
6. The API simulates the launch transaction and returns a human-readable commitment.
7. Creator signs the launch authorization.
8. Launch signer creates the mint, pool and position; the position is moved to LP custody.
9. The market record is committed with `expires_at`, authorities and trust badge.
10. The indexer confirms custody and funding, then the market becomes `LIVE`.

The launch is atomic from the user's perspective. There is no public state in which trading is enabled but the position is not under custody.

## 5. Trading

**Recommended: Option A — direct AMM trading.**

Users trade through the Meteora pool with their own wallets. MEEMS does not custody trading funds.

Consequences:

- non-custodial trading and better composability
- MEEMS cannot prevent direct trading after expiry while liquidity remains
- reward accounting must index balance changes independently
- the UI must not imply that the MEEMS countdown disables the pool

**Optional: MEEMS-routed trading.**

The backend builds and routes transactions for convenience and analytics. It does not stop direct interactions, adds availability risk, and must not custody user balances. Offer it only if there is measured demand.

Do not build a custodial trading balance to make the interface easier to control.

## 6. Event-driven engine

Expiry is an absolute timestamp, not a timer in a process. Use durable jobs and a reconciliation worker.

| Worker | Responsibility |
| --- | --- |
| Launch | Build, simulate and submit token/pool/position transactions |
| Chain observer | Consume confirmed transactions and program events |
| Balance indexer | Track holder balances and snapshots by slot |
| Exposure engine | Accrue balance-time on every observed balance change |
| Fee collector | Claim eligible fees and record gross/collected amounts |
| Reward allocator | Compute final rewards, dust and exclusions |
| Expiry worker | Attempt controlled withdrawal at expiry |
| Settlement | Pay creator and participants, publish report |
| Reconciliation | Compare database state to chain state and repair drift |

Job rules:

- A job is keyed by `(market_id, operation, idempotency_key)`.
- Store the signature before broadcast. A timeout is not a failure.
- On retry, query the signature status; if landed, reconcile instead of resubmitting.
- Failed jobs have bounded exponential backoff and a dead-letter state with an alert.
- The expiry worker is a convenience. A public API endpoint and an operator runbook can trigger the same idempotent operation.

## 7. Data model

PostgreSQL is the application source of truth. Solana is the source of truth for executed financial transactions. The two are reconciled.

```sql
CREATE TABLE markets (
    id UUID PRIMARY KEY,
    creator TEXT NOT NULL,
    funder TEXT NOT NULL,

    mint TEXT UNIQUE NOT NULL,
    pool TEXT UNIQUE,
    position TEXT,

    state TEXT NOT NULL CHECK (state IN (
        'CREATED','FUNDING','LIVE','EXPIRY_PENDING',
        'SETTLING','EXPIRED','HALTED'
    )),

    created_at BIGINT NOT NULL,
    activated_at BIGINT,
    expires_at BIGINT NOT NULL,

    expiry_mode TEXT NOT NULL CHECK (expiry_mode IN ('FIXED','RANDOM','EPOCH')),
    expiry_commitment TEXT,

    lp_authority TEXT NOT NULL,
    quote_mint TEXT NOT NULL,

    creator_bps INTEGER NOT NULL CHECK (creator_bps >= 0),
    survival_bps INTEGER NOT NULL CHECK (survival_bps >= 0),
    treasury_bps INTEGER NOT NULL CHECK (treasury_bps >= 0),
    community_bps INTEGER NOT NULL CHECK (community_bps >= 0),
    CHECK (creator_bps + survival_bps + treasury_bps + community_bps = 10000),

    settled BOOLEAN NOT NULL DEFAULT FALSE,
    trust_level TEXT NOT NULL DEFAULT 'SERVER_MANAGED',

    created_at_db TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (expires_at > created_at)
);

CREATE INDEX markets_state_expiry_idx ON markets (state, expires_at);
CREATE INDEX markets_creator_idx ON markets (creator);

CREATE TABLE market_balances (
    market_id UUID NOT NULL REFERENCES markets(id),
    wallet TEXT NOT NULL,

    balance NUMERIC(40,0) NOT NULL DEFAULT 0 CHECK (balance >= 0),
    exposure NUMERIC(60,0) NOT NULL DEFAULT 0 CHECK (exposure >= 0),
    last_slot BIGINT NOT NULL,
    last_update BIGINT NOT NULL,

    PRIMARY KEY (market_id, wallet)
);

CREATE TABLE market_fees (
    id UUID PRIMARY KEY,
    market_id UUID NOT NULL REFERENCES markets(id),

    transaction_signature TEXT UNIQUE NOT NULL,
    gross_amount NUMERIC(40,0) NOT NULL CHECK (gross_amount >= 0),
    collected_amount NUMERIC(40,0) NOT NULL CHECK (collected_amount >= 0),
    observed_slot BIGINT NOT NULL,
    collected_at TIMESTAMPTZ,

    CHECK (collected_amount <= gross_amount)
);

CREATE INDEX market_fees_market_idx ON market_fees (market_id, observed_slot);

CREATE TABLE reward_ledger (
    id UUID PRIMARY KEY,
    market_id UUID NOT NULL REFERENCES markets(id),
    wallet TEXT NOT NULL,

    accrued NUMERIC(40,0) NOT NULL DEFAULT 0 CHECK (accrued >= 0),
    claimed NUMERIC(40,0) NOT NULL DEFAULT 0 CHECK (claimed >= 0),
    claim_signature TEXT UNIQUE,

    UNIQUE (market_id, wallet),
    CHECK (claimed <= accrued)
);

CREATE TABLE execution_jobs (
    id UUID PRIMARY KEY,
    market_id UUID NOT NULL REFERENCES markets(id),

    operation TEXT NOT NULL,
    idempotency_key TEXT UNIQUE NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('PENDING','SENT','CONFIRMED','FAILED','DEAD')),

    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    transaction_signature TEXT,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX execution_jobs_market_idx ON execution_jobs (market_id, state);
```

Additional requirements:

- Foreign keys, `NOT NULL`, checks and unique constraints are not optional.
- Use `NUMERIC`, never `float` or `double`.
- Ledger rows are append-only. Corrections are new rows with a reason.
- Store raw chain events for audit; derive aggregates from them.
- Back up and restore-test before mainnet.

## 8. Signing pipeline

```
typed intent
  → transaction builder
  → simulation
  → policy check
  → authorised signer
  → broadcast
  → confirmation
  → reconciliation
```

Policy checks:

- allowed program IDs
- expected instruction types
- expected token mints
- maximum SOL and token amounts
- approved destinations
- approved LP position
- market state and expiry conditions
- simulation success
- duplicate idempotency key

Never sign an arbitrary transaction supplied by a client. Never accept an unsigned transaction from an unauthenticated caller.

## 9. Expiry and settlement runbook

At `expires_at`:

1. Stop offering new MEEMS-routed trades. Mark the market `EXPIRY_PENDING`.
2. Collect claimable fees.
3. Simulate the LP withdrawal.
4. Withdraw the controlled position.
5. Return quote principal to `funder`.
6. Apply the residual-token policy (default: burn).
7. Compute exposure and rewards from final balances.
8. Publish the reward ledger and Merkle root.
9. Pay creator, participants, treasury and community per split.
10. Mark `EXPIRED`, publish the settlement report.

Failure handling:

| Failure | Action |
| --- | --- |
| Withdrawal simulation fails | Do not broadcast; inspect accounts and AMM state; retry after fix |
| Withdrawal lands but confirmation times out | Query signature; reconcile; do not resubmit blindly |
| Withdrawal reverts repeatedly | Escalate; market stays `SETTLING`; publish status |
| Fee claim returns zero | Record zero; do not block settlement |
| Reward calculation mismatch | Recompute from raw events; do not pay until reconciled |
| Payout fails | Retry with the same operation key; after the cap, escalate |
| Key/policy rejection | Stop; investigate; never bypass the policy |

A market must never be marked `EXPIRED` while the position is still under MEEMS control.

## 10. Reconciliation

The reconciliation worker compares, per market:

- onchain position ownership and balances
- vault balances
- collected fees
- database fee rows
- reward liabilities vs paid amounts
- market state vs expiry
- job signatures vs chain status

Mismatches create an incident, not a silent correction. Every repair writes an audit row with the reason and the operator.

## 11. Public disclosure

Each market page shows:

- trust badge `SERVER_MANAGED`
- absolute expiry and a countdown
- LP authority address and custody disclosure
- fee split in basis points and as percentages
- settlement policy, including principal destination
- "trading ends at expiry; MEEMS liquidity is withdrawn; you may not be able to sell"
- "MEEMS expires its market, not the token"
- links to the pool, mint and position
- settlement report after expiry

Do not use "rug-proof", "guaranteed", "risk-free", "trustless" or "token burn" for V0.

## 12. Exit criteria to V1

V0 graduates only when:

- at least 100 markets and 1,000 unique traders have been observed
- settlement success is ≥ 99.5% without manual intervention
- reconciliation finds no unresolved financial mismatch
- median and reward-adjusted retention are measured against a control
- wash trading is below the published threshold, or the mechanism is redesigned
- legal review accepts the fee and settlement design in target jurisdictions
- the V1 program and its DAMM integration have passed an external audit
- key custody has been tested with a rotation and a simulated compromise

Until then, V1 is a design, not a promise.
