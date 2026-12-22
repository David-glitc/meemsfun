# MEEMS

**Turn a post into a coin that lives for a set time.**

Site: [meems.fun](https://meems.fun) · Chain: Solana mainnet · Token: $MEEMS (not launched yet)

> MEEMS V0 is `SERVER_MANAGED`. The clock, the graveyard, survival payouts and restreams are run by MEEMS, not enforced by a program. Nothing here is a promise about price. Read [Security notes](#security-notes) before you use it with real money.

---

## What this is and who it's for

MEEMS is a Solana launchpad for **meemcoins**. A meemcoin is a coin made from a meem: an X post, a ratio, a GIF, an image, a clip.

Each meemcoin gets:

- a **run**: a clock chosen at launch, from 15 minutes to a year;
- a **survival pot**: a share of the fees the coin actually collected, paid in SOL to the wallets that hold to zero, by balance-time;
- a **graveyard**: at zero the run ends and MEEMS closes trading for it;
- a **restream**: anybody can pay to bring a dead coin back for another run.

It is for people who post, people who trade the posts, and people who are willing to hold until the end.

## Story & inspiration

The average Solana memecoin was held for 58 seconds in 2026, down from 100 seconds in 2025 (Dune data, [reported by Cointelegraph](https://x.com/Cointelegraph/status/2039055293842104684)).

Memes already have a lifespan. A post trends, then it is gone. MEEMS makes that lifespan explicit: the coin has an end you can see, and the people who stay until it are named and paid from fees. If the meem comes back, somebody can pay to start it again.

## Problem

| Problem | What it looks like |
| --- | --- |
| Nobody holds | Average hold time is under a minute. Nothing rewards staying. |
| Rugs and blind rugs | Mint authority kept, hidden allocations, terms that differ per coin. |
| Thin liquidity | Coins open with an empty or fake pool. |
| Dead coins recycled with no edge | Old memes are relaunched as new coins and nobody who held the first one gets anything. |

## Solution

| Problem | MEEMS answer |
| --- | --- |
| Nobody holds | A visible clock. The survival pot is split by balance-time among wallets that hold to zero. Kings and Survivors are named on boards. |
| Rugs and blind rugs | Fixed supply of 1,000,000,000, mint authority revoked, metadata immutable, the same published terms for every coin, the creator excluded from their own titles and pot. |
| Thin liquidity | Every coin is funded by real buyers on Meteora's Dynamic Bonding Curve and graduates into a DAMM v2 pool with all liquidity permanently locked. |
| Dead coins recycled | A graveyard and a paid restream that splits the money between the new pot, the original creator and the treasury. |

What we do not claim: that the coin is destroyed at zero, that there is exit liquidity, or that anyone will profit. Our own simulation ([docs/13-thesis-test.md](docs/13-thesis-test.md)) shows the pot is too small to make a whole crowd hold. It works as a game for the last few holders. We publish that result.

## How it works

1. **Make.** Paste a post link or upload media (10 MB max). Pick a run length. The creator splits their part of the fee between themselves and the survival pot (default 50/50). That choice is signed into the metadata and never changes.
2. **Launch.** One transaction, signed by the creator's wallet: create the Meteora DBC pool on a MEEMS config, plus an optional first buy, so nobody can trade in between. The server reads the confirmed transaction and lists the coin only if it uses a MEEMS config and metadata made on meems.fun.
3. **Trade.** Buys and sells go straight to the curve from the user's wallet. Buys made in MEEMS add a 2.75% MEEMS fee as transfers in the same transaction. The server records a trade only after reading it on chain. Swaps made on the coin's pool from other apps are also read and count for hold-time and the pot (D24).
4. **Hold.** Each wallet's balance-time is tracked per run. The King of a coin is the wallet with the most balance-time in the current run.
5. **Zero.** The run ends. MEEMS stops quoting, building and listing trades for the coin. The server reads every holder's on-chain balance, allocates the pot by balance-time, and moves the coin to the graveyard. The operator then pays survivors in SOL from the treasury.
6. **Restream.** Anybody pays 0.25 SOL (doubling each time, capped at 8 SOL) to start a new run. The payment and a memo are in one transaction; the server starts the run only after verifying it.

The curve and the locked pool still exist on Solana after zero, so the token can still trade elsewhere. MEEMS says this on [`/trust`](https://meems.fun/trust).

## Target users

| User | What they get |
| --- | --- |
| Posters and creators | A coin from their post in one step, a fixed share of fees, 25% of every restream of their coin. |
| Traders | Short, clearly bounded runs, a live clock, PnL cards, copy trading, and coins from other launchpads in the same app. |
| Holders | A share of the survival pot for holding to zero, and a public record as King or Survivor. |
| AI agents | A public MCP endpoint at `https://meems.fun/api/mcp` to read coins, quote trades and prepare launches. |

## Features

Built and live on meems.fun:

- Launch a meemcoin from a post link or an upload, with 10 run lengths from 15 minutes to a year.
- Trading on the curve with the MEEMS fee split in the same transaction.
- Survival pot accounting by balance-time, settled from on-chain balances at zero.
- Restream with on-chain memo verification.
- Graveyard, Kings, Survivors and leaderboards (Survivors, Longest hold, Traders, Creators).
- Burn badges: burn 1%, 10% or all of a bag for a badge (Ash, Spark, Flame, Blaze). No money moves (D23).
- Listing and trading of pump.fun and Raydium LaunchLab coins through Jupiter, with no MEEMS clock.
- Profiles, follows, comments, push notifications, PnL cards.
- An MCP server for agents, with agent keys and launch drafts.
- `/trust`: the trust model, fees and treasury address, stated plainly.
- An operator tool (`scripts/go-live.ts`) for setup, fee collection, payouts and reports.

Built, proven locally, not deployed:

- A Token-2022 expiry hook that refuses every transfer of a coin after its stop time, on any venue, while it is on its curve ([docs/audit/expiry-hook.md](docs/audit/expiry-hook.md)).
- An EVM launch factory ([contracts/](contracts)), unaudited and not broadcast.

## Contract addresses & revenue model

### Programs we use (not ours)

| Program | Address |
| --- | --- |
| Meteora Dynamic Bonding Curve | `dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN` |
| Meteora DAMM v2 | `cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG` |
| Jupiter aggregator v6 | `JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4` |
| SPL Memo | `MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr` |

### MEEMS accounts on mainnet

Read live from [`https://meems.fun/api/config`](https://meems.fun/api/config), also in `apps/web/wrangler.jsonc`.

| Account | Address | Notes |
| --- | --- | --- |
| Treasury vault | `BqyJoyWPe7vCuEhWUDkVWhZbvsxXCUjt29iXYkBdQvXN` | DBC `feeClaimer` and `leftoverReceiver`. Holds MEEMS fees and unpaid survival pots (D22). |
| DBC config `HIGH` (default) | `2QA2xpQXQn9NMh97UKEL2qC1Lh1TWtjk4MFFYpyw4PS3` | Graduates at 200 SOL. Every new launch uses it. |
| DBC config `STANDARD` | `3Z7PAbEpse56mdmgk9Cr4rvVJMPcMKTZARgURhue3sGt` | Graduates at 85 SOL. |
| DBC config `QUICK` | `GTynauVgQ2G1J5UZ64PAqa8UkBtu4soZpubZgdxDoFuc` | Graduates at 30 SOL. |
| Jupiter fee account | `6mAuRrM2qHZ9a2KqYDjSgPjoeG8BRpuESL7ujDnBJZ3m` | Receives the 1% fee on swaps of other launchpads' coins made in MEEMS. |
| Expiry hook program | not deployed | |
| $MEEMS mint | after token launch | |

All three configs were created and read back on 2026-12-18 and show 0% unlocked liquidity.

### Fees

| Fee | Rate | Charged on | Where it goes |
| --- | --- | --- | --- |
| Exchange fee | 0.25% | Every buy and sale on the curve or pool, from any app | Meteora keeps 20%. The rest: 20% creator, 20% survival pot, 60% treasury. Set in the Meteora config. |
| MEEMS fee | 2.75% | SOL spent on buys made in MEEMS | 60% treasury. 40% creator side, which the creator splits between themselves and the pot (default 50/50). Paid in the buy transaction. |
| Restream | 0.25 SOL, doubling, max 8 SOL | Each restream | 50% new run's pot, 25% original creator, 25% treasury. |
| External swap fee | 1% | Swaps of pump.fun and other launchpads' coins made in MEEMS | MEEMS, through Jupiter's platform fee. |

Sales made in MEEMS pay only the 0.25% exchange fee. A pump.fun launch made from MEEMS earns MEEMS nothing.

The accounting identity, tested in `packages/protocol`: `creator + survival + treasury + community + protocol = fee`, with rounding dust to the treasury. Survival money held in the treasury wallet is a liability, never income.

## Sponsor & partner integrations

These are the services the code calls. None of them sponsors MEEMS.

| Integration | Used for |
| --- | --- |
| [Solana](https://solana.com) | The chain. |
| [Meteora](https://meteora.ag) | Dynamic Bonding Curve for every launch, DAMM v2 for graduated pools, pool data API. |
| [Jupiter](https://jup.ag) | Swaps of external coins, quotes, prices, token icons. |
| [pump.fun](https://pump.fun) | Optional launch venue from MEEMS (pump SDK). Their rules and fees apply. |
| [Privy](https://privy.io) | Sign-in with email, Google, X and Solana wallets; an embedded Solana wallet for users without one. |
| [Cloudflare](https://cloudflare.com) | Workers, Durable Objects with SQLite, static assets, Workers Analytics Engine, custom domains. |
| [DexScreener](https://dexscreener.com) | Pair data and chart links on coin pages. |
| [GeckoTerminal](https://geckoterminal.com) | Market data and token prices. |
| [LiteSVM](https://github.com/LiteSVM/litesvm) | Local Solana chain for proofs and demos against Meteora's mainnet programs. |

## Tech stack

- **Frontend:** Next.js 16 (static export), React 19, TanStack Query. No `useEffect` for data.
- **Backend:** one Cloudflare Worker (`apps/web/worker.ts`) and one Durable Object with SQLite (`apps/web/server/`).
- **Chain:** `@solana/web3.js`, `@solana/kit`, Meteora DBC and DAMM v2 SDKs, SPL Token, Token-2022.
- **Expiry hook:** Rust, Pinocchio, `no_std` (`programs/expiry-hook`).
- **EVM track:** Solidity with Foundry (`contracts/`).
- **Tooling:** Bun workspaces, TypeScript strict, Biome, Wrangler, TLA+/TLC.
- **Money:** integer base units everywhere. No floating point for balances, fees or rewards.

## Architecture

Full diagrams, sequence flows and the coin lifecycle: [docs/architecture.md](docs/architecture.md).

```mermaid
flowchart LR
  user["Browser / wallet"] -->|"pages"| worker["Cloudflare Worker"]
  agent["AI agent"] -->|"MCP"| worker
  worker -->|"static files"| assets["Static export (Next.js)"]
  worker -->|"/api/*"| durable["Durable Object + SQLite"]
  worker -->|"RPC proxy"| rpc["Solana RPC"]
  worker -->|"external swaps"| jupiter["Jupiter"]
  user -->|"signs transactions"| rpc
  rpc --> dbc["Meteora DBC"]
  dbc -->|"graduation"| damm["Meteora DAMM v2 (locked)"]
  durable -->|"reads confirmed transactions and balances"| rpc
  operator["Operator tool"] -->|"collect fees, pay survivors"| rpc
  operator -->|"admin report"| worker
```

## Competitors

Figures are those cited in our docs, with their source and date. We have no market share figures of our own.

| Product | What it does | How MEEMS differs |
| --- | --- | --- |
| [pump.fun](https://pump.fun) | Largest Solana launchpad. Fixed fee schedule: 1.25% on its curve, of which the creator gets 0.30% ([docs](https://pump.fun/docs/fees)). First by launchpad fees over 7 days, $7.5M (DefiLlama, 2026-12-16). | Coins have a run, a survival pot and a restream. MEEMS lists and trades pump.fun coins too. |
| Raydium LaunchLab | Launchpad on Raydium. Second by launchpad fees over 7 days, $0.3M (DefiLlama, 2026-12-16). | Same as above. MEEMS lists and trades LaunchLab coins. |
| [Bags](https://bags.fm) | Launchpad where creators edit the split of their own fee pool; the platform cut sits outside it ([docs](https://docs.bags.fm/how-to-guides/customize-token-fees.md)). | MEEMS uses the same model for the creator side, and adds the clock and the pot. |
| LetsBONK | Launchpad with ecosystem distribution. | Holding over time has an explicit share of fees. |
| Meteora DBC | Infrastructure for launchpads. | Not a competitor: MEEMS is built on it. |

## Go to market

Draft. TODO: founder to confirm channels and dates.

- Launch $MEEMS on the MEEMS `HIGH` curve, on the same terms as every coin, as the first public proof of the launch path.
- Lead with the hold-time problem and the 58-second figure, always with its source.
- Creators first: one-step launch from a post, a fixed fee share and 25% of restreams of their coin.
- Traders come for coins they already trade: MEEMS lists pump.fun and LaunchLab coins.
- Shareable surfaces: PnL cards, King and Survivor badges, graveyard and restream moments.
- Agents: the public MCP endpoint lets AI agents read coins and prepare launches.
- Measure the first real runs (share of buyers holding at zero, pot against last exit value, return rate) and publish them.

## Business model

Revenue comes only from fees on activity, all listed under [Fees](#fees):

1. 60% of the MEEMS fee on buys made in MEEMS (1.65% of the SOL spent).
2. 60% of the exchange fee after Meteora's share, on every trade of a MEEMS coin from any app.
3. 25% of every restream.
4. 1% on swaps of other launchpads' coins made in MEEMS.

Worked example from `docs/10-launchpad.md` §5: on $5M of volume, half of it buys, the treasury gets about $47k, creators about $16k and survivors about $16k at the default setting. That is arithmetic on our fee schedule, not a forecast.

MEEMS takes no presale, no private allocation and no listing fee.

## Roadmap

**Built**

- Web app and Worker API on meems.fun against Solana mainnet; launches open.
- Treasury and three mainnet DBC configs created and verified.
- Trades, restreams, survival accounting, burns, boards, profiles, MCP, push notifications.
- Operator tool with a rehearsal on a local copy of mainnet.
- Expiry hook: built, self-reviewed, proven locally against Meteora's mainnet programs.
- TLA+ model of the market lifecycle, checked with TLC.

**Next**

- First real launches, then measure them.
- $MEEMS launch on the MEEMS curve.
- Outside audit of the expiry hook, then deploy it with a time-boxed upgrade key that is then made final (D21).
- Written legal review of survival payouts and $MEEMS (D9).
- Decide whether late sellers pay into the pot (D19) after the first ten runs.
- Automated survival payouts.

**Later**

- USDC and other quote tokens (D18).
- Live holder payouts in the quote asset (D20).
- Perps and options on live runs.
- Permanent media storage (D8).
- Treasury moved to a multisig or KMS.
- EVM launch factory, after an audit (D15).

## Team

TODO: founder names and links.

## Run locally

Requirements: [Bun](https://bun.sh) 1.3 or later. Java 17+ only for the TLA+ checks.

```bash
bun install
bun run dev                      # Next.js app on http://localhost:3000
bun apps/web/demo/server.ts      # the real app on sample data, on http://localhost:8877
```

The demo server runs launches and trades against Meteora's programs copied from mainnet into an in-process local chain. Every key is made in memory and nothing is sent to a real network.

To run the Worker yourself:

```bash
bun run build
cd apps/web && bunx wrangler dev
```

Public settings live in `apps/web/wrangler.jsonc`. Secrets are set with `bunx wrangler secret put <NAME>`: `SOLANA_RPC_URL`, `JUPITER_API_KEY`, `ADMIN_TOKEN`, and optionally `ALERT_WEBHOOK`. Never commit them.

## Verify / tests

```bash
bun run check      # Biome and every TypeScript project
bun test           # every test in the workspace
bun run build      # static export into apps/web/out
bun run ci         # all of the above, then TLC on the four TLA+ configs
```

`bun run ci` is the only CI. It skips TLA+ with a warning when Java is missing.

**Expiry hook proof.** Build the program with `cargo-build-sbf` in `programs/expiry-hook`, then:

```bash
bun apps/web/demo/hook-proof.ts <path to expiry_hook.so> <any program id>
```

It loads Meteora's mainnet programs into a local LiteSVM chain and shows: trading before zero, every transfer refused after zero, the hook removed at graduation, and the pre-funding attack failing. It sends nothing to any network.

**Formal model.** See [docs/formal/README.md](docs/formal/README.md):

```bash
cd docs/formal
java -XX:+UseParallelGC -cp tla2tools.jar tlc2.TLC -deadlock -workers auto -config MEEMS.cfg MEEMS.tla
```

**Thesis simulation.** `bun scripts/thesis.ts 5000` reruns the hold-to-zero simulation in [docs/13-thesis-test.md](docs/13-thesis-test.md).

## Repo layout

```
apps/web               Next.js static export + Cloudflare Worker (worker.ts)
  server/              Worker API, Durable Object (SQLite) store, chain reads, swaps, RPC proxy, MCP
  src/app/             Pages: launch, markets, coin, graveyard, board, earn, trust, agents, ...
  src/lib/solana/      Launch, curve, swap, claim, restream, burn, treasury, go-live
  demo/                Local demo server, film recorder, expiry-hook proof
packages/protocol      Pure maths: fees, rewards, lifecycle, invariants, simulator
programs/expiry-hook   Token-2022 transfer hook (Pinocchio). Not audited, not deployed
contracts/             EVM launcher (Foundry). Not audited, not broadcast
scripts/               ci.sh, go-live.ts (operator tool), thesis.ts (simulation), devnet proofs
docs/                  Specification, decisions, audit pack, formal model, design system
rules/                 Normative engineering rules
design/                Brand, tokens, art, film
apps/api               Earlier Elysia prototype. Not deployed
```

Start with [docs/11-product.md](docs/11-product.md), [docs/10-launchpad.md](docs/10-launchpad.md) and [docs/08-open-decisions.md](docs/08-open-decisions.md). Docs `00` to `07` are the original specification; where they conflict with `10`, `11` and decisions D16 onward, the later documents win. Contributors and agents start at [AGENTS.md](AGENTS.md).

## Security notes

**Trust model.** V0 is `SERVER_MANAGED`, not trustless.

- The clock is MEEMS policy. At zero MEEMS stops quoting, building and listing trades. The token, its curve and its locked pool still exist on Solana and can trade elsewhere.
- Liquidity is permanently locked in the Meteora config. That is not a promise about price: a locked pool can still trade to almost nothing.
- Survival rewards are paid in SOL from fees actually collected, never in $MEEMS. The server computes them; the operator pays them.
- Every coin has a fixed supply, revoked mint authority and immutable metadata.

**Treasury key (D22).** The treasury is one plain Solana key, kept as one file on the operator's machine outside this repository, with an offline backup. Whoever holds it controls every collected fee and every unpaid survival pot. We keep the balance low by paying out promptly. `/trust` discloses this. A move to a multisig or KMS is planned once balances are material.

**Expiry hook.** Not audited and not deployed. Our own review fixed two medium findings and one low ([docs/audit/expiry-hook.md](docs/audit/expiry-hook.md)). When deployed, the treasury key holds its upgrade key until the audit's fixes ship, at most 30 days, and then it is made final. On hooked coins the SOL in the curve stays there after zero, and graduated coins keep trading; the launch screen says so.

**Server.** Writes accept only same-origin requests and are rate limited. Every launch, trade, restream and burn is accepted only after the server reads the confirmed transaction on chain. No secrets are stored in this repository.

**Reporting a vulnerability.** Open a private GitHub security advisory on this repository. Please do not open a public issue.

## License

TODO: choose a license.

## Previous hackathon wins

TODO.

## Previous grants

TODO.

## Public mentions

TODO.

## Token flywheel

Added after token launch.

The designed $MEEMS loops, from [docs/10-launchpad.md](docs/10-launchpad.md) §8. Each is a use of the token, not a return. None changes the rule that survival rewards are paid in SOL.

| Loop | Mechanism | State |
| --- | --- | --- |
| Restream | Pay in $MEEMS at 20% off; that $MEEMS is burned | Designed |
| Trading | Holding tiers lower the 1% external swap fee | Designed |
| Curation | Lock $MEEMS to boost a meem in the feed; returned when the lock ends | Designed |
| Treasury purchases | Up to half of treasury income buys and burns $MEEMS on a published schedule | Off until legal review |

It only works if people use the product. We do not state or imply that the price of $MEEMS will rise.

## Token details

Added after token launch.
