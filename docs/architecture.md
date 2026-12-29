# Architecture

How MEEMS is put together, as built. Code paths are relative to the repository root. Where a diagram and the code disagree, the code wins; please fix the diagram.

Trust level: V0 is `SERVER_MANAGED`. The clock, graveyard, survival payouts and restreams are operated by MEEMS. Only the optional expiry hook (not deployed) would make the stop binding on chain, and only while a coin is on its curve.

## 1. System

```mermaid
flowchart TB
  subgraph client["Browser"]
    app["Next.js static app<br/>TanStack Query"]
    privy["Privy sign-in<br/>wallet or embedded wallet"]
  end

  subgraph cf["Cloudflare"]
    worker["Worker<br/>apps/web/worker.ts"]
    assets["Static assets<br/>apps/web/out"]
    durable["Durable Object LaunchpadObject<br/>SQLite: coins, runs, trades,<br/>positions, payouts, profiles"]
    ae["Workers Analytics Engine<br/>meems_events"]
  end

  subgraph sol["Solana mainnet"]
    rpc["Solana RPC"]
    dbc["Meteora DBC<br/>dbcij3LW..."]
    damm["Meteora DAMM v2<br/>cpamdpZC..., liquidity locked"]
    hook["Expiry hook<br/>Token-2022, not deployed"]
    vault["Treasury vault<br/>CcsEbxE5..."]
  end

  subgraph ext["External services"]
    jup["Jupiter<br/>quotes, swaps, prices"]
    dex["DexScreener<br/>pair data"]
    gecko["GeckoTerminal<br/>prices"]
    meteoraApi["Meteora data API"]
  end

  agent["AI agent"] -->|"POST /api/mcp"| worker
  operator["Operator tool<br/>scripts/go-live.ts"]

  app --> privy
  app -->|"GET pages"| worker
  worker --> assets
  app -->|"/api/coins, /api/trades,<br/>/api/restreams, /api/burns"| worker
  worker -->|"forwards /api/*"| durable
  worker -->|"POST /api/rpc proxy"| rpc
  worker -->|"POST /api/swap/*"| jup
  worker --> ae
  app -->|"pair data"| dex
  app -->|"prices"| gecko
  durable -->|"confirmed transactions,<br/>balances"| rpc
  durable --> meteoraApi
  durable --> jup
  rpc --> dbc
  dbc -->|"graduation"| damm
  dbc -.->|"on hooked coins"| hook
  dbc -->|"fee claims"| vault
  operator -->|"collect fees,<br/>pay survivors"| rpc
  operator -->|"admin report, mark paid"| worker
```

Notes:

- The Worker serves the static export and handles `/api/health`, `/api/config`, `/api/events`, `/api/rpc` and `/api/swap/*` itself. Every other `/api/*` request goes to the single Durable Object (one per cluster).
- The browser never holds a server key. Users sign every transaction in their own wallet.
- The Durable Object never sends money. It reads the chain, keeps the ledger and computes what is owed. The operator tool signs collections and payouts with the treasury key (D22).
- Writes must come from the MEEMS origin and are rate limited per IP.

## 2. Launching a coin

```mermaid
sequenceDiagram
  autonumber
  actor C as Creator
  participant A as Browser app
  participant W as Worker + Durable Object
  participant R as Solana RPC
  participant D as Meteora DBC

  C->>A: Paste post or upload media, pick run, set creator split
  A->>W: POST /api/media, POST /api/metadata
  W-->>A: Metadata URI on meems.fun (hash of the terms)
  A->>W: GET /api/config
  W-->>A: DBC configs, treasury vault, launchesOpen
  A->>R: Read the DBC config and check it against our settings
  Note over A: Launch refuses to build if any check fails
  A->>A: Build one transaction: create pool on the MEEMS config, then optional first buy
  C->>A: Sign in wallet (mint key co-signs, then is dropped)
  A->>R: Send transaction
  R->>D: Create pool, first buy
  D-->>R: Confirmed
  A->>W: POST /api/coins with the signature
  W->>R: Read the confirmed transaction
  W->>W: Check config is a MEEMS config, metadata was made here, terms match
  W->>W: Store coin, open run 1, record the first buy
  W-->>A: 201 coin
```

Code: `apps/web/src/lib/solana/launch.ts` (`launchMeemsCoin`, `launchInstructions`), `apps/web/server/api.ts` (`registerCoin`), `apps/web/server/chain.ts` (`readLaunch`).

## 3. A buy with the MEEMS fee

```mermaid
sequenceDiagram
  autonumber
  actor B as Buyer
  participant A as Browser app
  participant W as Worker + Durable Object
  participant R as Solana RPC
  participant D as Meteora DBC
  participant V as Treasury vault
  participant K as Creator wallet

  B->>A: Buy X SOL of a live meemcoin
  A->>A: assertAlive: refuse if the run is at zero
  A->>R: Load curve state (via /api/rpc)
  A->>A: Quote. MEEMS fee = 2.75% of SOL spent
  A->>A: Build one transaction
  Note over A: 1. Transfer creator share of the MEEMS fee to the creator<br/>2. Transfer the rest of the MEEMS fee to the vault<br/>3. DBC swap SOL for the coin (0.25% exchange fee inside)
  B->>A: Sign
  A->>R: Send
  R->>K: Creator share
  R->>V: Treasury share + pot share
  R->>D: Swap
  A->>W: POST /api/trades with the signature
  W->>R: Read the confirmed transaction
  W->>W: Check it trades exactly one MEEMS coin and pays the right accounts
  W->>W: Record trade, update position and balance-time, add survival share to the run's pot
  W-->>A: 201 trade
```

Sales follow the same path with no MEEMS fee, only the exchange fee. Swaps on the coin's pool made from other apps are read from the chain and join the ledger with their exchange-fee survival share (D24).

Coins from other launchpads go through Jupiter instead: `POST /api/swap/quote` and `/api/swap/build` add a 1% platform fee on SOL input. The Worker refuses swaps of MEEMS coins whose run is at zero (`assertTradable`).

Code: `apps/web/src/lib/solana/swap.ts` (`buyFeeInstructions`, `swapInstructions`), `apps/web/server/api.ts` (`recordTrade`), `apps/web/server/swap.ts`.

## 4. Run ends and survival payout

```mermaid
sequenceDiagram
  autonumber
  participant T as Durable Object alarm
  participant S as SQLite ledger
  participant R as Solana RPC
  actor O as Operator
  participant G as go-live.ts
  participant V as Treasury vault
  actor H as Survivors

  Note over T: Alarm set to the next run end
  T->>S: dueRuns(now)
  T->>S: planSettlement: holders and expected balances
  T->>R: Read every holder's token balance
  alt Balances readable
    T->>S: settleRun: share pot among holders to zero,<br/>creator excluded, dust recorded
    T->>S: Coin moves to the graveyard
  else RPC fails
    T->>T: Run stays open, retry in 5 to 60 s
  end
  Note over T,S: From zero on, MEEMS refuses to quote or build trades for this coin
  O->>G: bun scripts/go-live.ts collect
  G->>R: Claim the treasury's DBC fees into the vault
  O->>G: bun scripts/go-live.ts payout
  G->>S: GET admin report: unpaid shares
  G->>R: Check vault balance covers all shares
  loop Batches of 8 shares
    G->>V: Sign SOL transfers with the treasury key
    V->>H: SOL
    G->>S: Mark paid with the signature
  end
```

The pot is paid in SOL from fees actually collected, never in $MEEMS. The payout tool keeps a local ledger and stops if an earlier batch was interrupted, so a share is not paid twice.

Code: `apps/web/server/api.ts` (`settleDueRuns`), `apps/web/server/store.ts`, `apps/web/src/lib/solana/go-live.ts` (`collect`, `payout`).

## 5. Restream

```mermaid
sequenceDiagram
  autonumber
  actor P as Payer
  participant A as Browser app
  participant W as Worker + Durable Object
  participant R as Solana RPC
  participant K as Creator wallet
  participant V as Treasury vault

  P->>A: Restream a dead meemcoin
  A->>A: Price = 0.25 SOL doubling per restream, max 8 SOL
  A->>A: Build one transaction
  Note over A: 1. Transfer 25% to the original creator<br/>2. Transfer 75% to the vault (50% pot, 25% treasury)<br/>3. Memo meems:restream:v1:mint:run:seconds
  P->>A: Sign
  A->>R: Send
  R->>K: 25%
  R->>V: 75%
  A->>W: POST /api/restreams with the signature
  W->>R: Read the confirmed transaction and the mint's owner program
  alt Token-2022 mint (hooked coin)
    W-->>A: 422 cannot be restreamed
  else Payment and memo match
    W->>W: Open the next run, seed its pot with 50%
    W-->>A: 201 coin
  end
```

Code: `apps/web/src/lib/solana/restream.ts`, `apps/web/server/api.ts` (`recordRestream`).

## 6. Hooked launch (D21, built, not deployed)

Only used when `MEEMS_HOOK_PROGRAM` and `MEEMS_DBC_HOOK` are set. Both are empty today.

```mermaid
sequenceDiagram
  autonumber
  actor C as Creator
  participant A as Browser app
  participant R as Solana RPC
  participant D as Meteora DBC
  participant T as Token-2022
  participant H as Expiry hook
  participant W as Worker + Durable Object
  actor X as Anyone

  A->>R: getBlockTime of latest confirmed slot
  A->>A: Stop time = chain time + run length
  A->>A: One transaction: create pool on hooked 200 SOL config,<br/>SetExpiry(stop time), first buy with hook accounts
  C->>A: Sign
  A->>R: Send
  R->>D: Create Token-2022 pool naming the hook
  R->>H: SetExpiry: write stop time once (PDA "expiry", mint)
  R->>D: First buy
  D->>T: transfer_checked
  T->>H: Execute: now < stop time, allow
  A->>W: POST /api/coins
  W->>R: Read launch and expiry record
  W->>W: List only if it runs our hook and stop time is within 5 min of launch + run
  Note over W: The run ends exactly at the stop time

  X->>D: Buy or sell after the stop time
  D->>T: transfer_checked
  T->>H: Execute
  H-->>T: Refuse 0x4D450001
  Note over X,H: Wallet sends are refused the same way. Burns still work

  opt Curve fills before zero
    X->>D: Swap that completes the curve
    D->>T: Revoke transfer hook and authority
    D->>D: Migrate to DAMM v2, liquidity locked
    Note over D: Coin trades freely after zero from here on
  end
```

Consequences stated on the launch screen: after zero nobody can sell on the curve, so the SOL in it stays there; graduated coins keep trading. Hooked coins cannot be restreamed. Proof: `bun apps/web/demo/hook-proof.ts <hook.so> <program id>`. Audit pack: [audit/expiry-hook.md](audit/expiry-hook.md).

## 7. Coin lifecycle

The formal model in [`formal/MEEMS.tla`](formal/MEEMS.tla) uses these market states: `CREATED`, `FUNDING`, `LIVE`, `EXPIRY_PENDING`, `SETTLING`, `EXPIRED`, `HALTED`. On a curve launch, creation, funding and activation happen in one transaction. The product names are on the right of each state.

```mermaid
stateDiagram-v2
  [*] --> CREATED: launch transaction built
  CREATED --> FUNDING: pool created on a MEEMS config
  FUNDING --> LIVE: launch confirmed and registered
  LIVE --> LIVE: buy, sell, fee observed
  LIVE --> EXPIRY_PENDING: clock reaches zero
  LIVE --> HALTED: fail-stop
  EXPIRY_PENDING --> SETTLING: settlement starts
  SETTLING --> SETTLING: balances read, pot allocated
  SETTLING --> EXPIRED: finalized
  EXPIRED --> LIVE: restream paid and verified
  HALTED --> [*]

  LIVE: LIVE (alive, tradable in MEEMS)
  EXPIRY_PENDING: EXPIRY_PENDING (at zero, trading closed in MEEMS)
  SETTLING: SETTLING (survival pot allocated, payouts owed)
  EXPIRED: EXPIRED (graveyard)
  HALTED: HALTED (no recovery transition yet, D11)
```

Gaps between the model and the product, stated so nobody relies on them:

- `EXPIRED --> LIVE` (restream) has no transition in `MEEMS.tla` yet. In the model `EXPIRED` is terminal. D17 records this as open.
- The model's settlement withdraws LP principal. On curve launches liquidity is never withdrawn; it stays locked (`docs/10-launchpad.md` §2).
- Graduation from DBC to DAMM v2 happens inside `LIVE` and is not modelled.
- The hooked on-chain stop (`LIVE` to `EXPIRY_PENDING` enforced by the token) has no TLA+ counterpart yet ([audit pack](audit/expiry-hook.md) §5).

## 8. Fee split

From `packages/protocol/src/launchpad.ts` and [10-launchpad.md](10-launchpad.md) §5. Percentages of the amount traded, with the creator's default 50/50 split of their side.

| Fee | Rate | Meteora | Creator | Survival pot | Treasury | Paid when |
| --- | --- | --- | --- | --- | --- | --- |
| Exchange fee, every trade on curve or pool | 0.25% | 0.05% (20%) | 0.04% (20% of rest) | 0.04% (20% of rest) | 0.12% (60% of rest) | Accrues in the pool; creator and treasury claim it |
| MEEMS fee, buys made in MEEMS | 2.75% | none | 0.55% (default) | 0.55% (default) | 1.65% (60%) | Inside the buy transaction |
| Restream | 0.25 to 8 SOL | none | 25% | 50% | 25% | Inside the restream transaction |
| External swap via Jupiter | 1% | none | none | none | 100% | Inside the swap |

The creator can move their 40% side of the MEEMS fee between themselves and the pot in steps of 5% of that side, once, at launch. The treasury's 60% never changes.

Identity, tested in `packages/protocol`: `creator + survival + treasury + community + protocol = fee`, with rounding dust to the treasury. Pot shares held in the vault are liabilities, never treasury income. For each run: `payouts + dust = pot`.
