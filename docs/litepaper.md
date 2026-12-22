# MEEMS: Timed Runs and Balance-Time Survival Pots for Meemcoins on Solana

**Litepaper, draft of 2026-12-22.** Status: web app deployed against Solana mainnet, launches gated (`docs/10-launchpad.md` §10). V0 is `SERVER_MANAGED`. The Token-2022 expiry hook is built and proven on a local chain, but it is not audited and not deployed. $MEEMS is not launched. Legal review (D9) is open.

Every number in this paper comes from the repository: the normative docs, `packages/protocol`, `apps/web/server` or `apps/web/src/lib/solana/curve.ts`. Nothing here is a forecast, a price claim or a promise of return.

---

## Abstract

A meemcoin is a Solana coin made from a post: an X post, a ratio, a GIF, an image. MEEMS gives each meemcoin a *run*, a fixed period between 15 minutes and a year. While the run is live the coin trades on Meteora's Dynamic Bonding Curve (DBC). At zero, trading closes in MEEMS and a survival pot is split by balance-time among qualifying holders. The pot is paid in SOL from fees actually collected. A dead coin sits in a graveyard until someone pays to restream it. Status titles (King, Survivor) name the people who stay.

We describe the mechanism, give its integer fee and allocation maths, relate it to the TLA+ model checked by TLC, and set out the system architecture and trust model. We also report a simulation whose main result goes against us: as a way to make a crowd hold, the pot is too small in every crowd we tried. It works only as a game for the last few holders. We list what is enforced by MEEMS, what is enforced by Solana programs, and what is still open.

---

## 1. Introduction: nobody holds

The average Solana memecoin was held for **58 seconds in 2026, down from 100 seconds in 2025** (Dune data, [reported by Cointelegraph](https://x.com/Cointelegraph/status/2039055293842104684)). That is an average, not a median, and we do not claim MEEMS has changed it.

`docs/11-product.md` §3 lists four problems that follow, each with one answer:

| Problem | MEEMS answer |
| --- | --- |
| Nobody holds | The pot goes to holders by balance-time. Kings and Survivors are named |
| Rugs and blind rugs | Fixed supply, no mint authority, identical published terms, creator excluded from their own titles |
| Thin liquidity | Every coin is funded by real buyers through the curve and graduates automatically |
| Dead coins recycled with no edge | A clock, a graveyard and a paid restream that shares the money |

The design choice is to reward *time held*, and to make the end of a coin visible ahead of time instead of leaving it open.

## 2. Related work

All facts in this section are taken from `docs/10-launchpad.md` §5 and §7, with the dates given there.

| Venue | What the docs record |
| --- | --- |
| **pump.fun** | First by launchpad fees over 7 days, $7.5M (DefiLlama, 2026-12-16). Publishes a fixed schedule: 1.25% on its curve, of which the creator gets 0.30% ([pump.fun fees](https://pump.fun/docs/fees)) |
| **Raydium LaunchLab** | Second by launchpad fees over 7 days, $0.3M (DefiLlama, 2026-12-16) |
| **Bags** | The percentages a creator edits cover their own pool, and the platform's cut sits outside it ([Bags docs](https://docs.bags.fm/how-to-guides/customize-token-fees.md), read 2026-12-17). MEEMS copies this presentation |

MEEMS lists and trades coins from pump.fun and Raydium LaunchLab. A creator can also launch on pump.fun from MEEMS, under pump.fun's fees and rules, and MEEMS earns nothing from that launch. Coins from other venues have no MEEMS clock, pot or restream. MEEMS charges 1% on swaps of those coins made inside MEEMS.

As far as these docs record, none of the venues above gives a coin a committed end time or a pot for the holders who reach it. That lifecycle is what MEEMS adds (`docs/00-product-thesis.md`).

## 3. Mechanism design

### 3.1 Run clock

Each meemcoin has one run at a time, chosen at launch from `RUN_SECONDS`:

| Run | 15m | 1h | 4h | 12h | 1d | 3d | 7d | 30d | 90d | 1y |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Seconds | 900 | 3,600 | 14,400 | 43,200 | 86,400 | 259,200 | 604,800 | 2,592,000 | 7,776,000 | 31,536,000 |

While the run is live the coin is listed and ranked, and holders accrue exposure. At zero MEEMS stops quoting, building and listing trades for the coin (D17), and the server returns `410 Trading closed at zero`. **This is MEEMS policy.** Without the expiry hook (§4.4) the token can still trade on Solana outside MEEMS.

### 3.2 Survival pot

Each run has a pot, credited only from money that was actually collected:

- the survival share of the exchange fee on every swap in the coin's own curve, whether or not it went through MEEMS (D24);
- the survival share of the MEEMS fee on buys made in MEEMS;
- 50% of the restream price, for runs after the first.

At zero the pot is split by balance-time (§4.3). It is paid in SOL, never in $MEEMS (AGENTS.md rule 4).

### 3.3 Kings and Survivors

These titles are status only. They come with no extra payment, because a winner-takes-all prize rewards one large wallet (`docs/02-reward-mechanism.md` §2).

| Title | Rule |
| --- | --- |
| King | Most balance-time in the current run. Changes hands live |
| Survivor | Held a qualifying position without a break for at least half the run, up to zero |
| Boards | Survivors (runs survived, then time held), longest hold, traders (realised SOL profit), creators (runs completed, then survivors) |

A position qualifies when its cost basis is at least 0.05 SOL (`QUALIFYING_LAMPORTS`). The creator is excluded on their own coin. Many wallets can belong to one person, and the site does not claim otherwise.

### 3.4 Restream

Anybody can pay to start a new run on a dead coin. Run 1 is the launch, so the first restream starts run 2.

| Run | 2 | 3 | 4 | 5 | 6 | 7+ |
| --- | --- | --- | --- | --- | --- | --- |
| Price (SOL) | 0.25 | 0.5 | 1 | 2 | 4 | 8 (cap) |

The payment is one transaction signed by the payer: a transfer to the creator, a transfer to the treasury vault, and the memo `meems:restream:v1:<mint>:<run>:<seconds>`. The server starts the run only after it has verified the confirmed transaction. Hooked coins cannot be restreamed, because they are frozen for good (§4.4).

### 3.5 Graveyard

A coin at zero moves to the graveyard. Its curve or pool is locked and still exists on Solana. We never say the token is destroyed (AGENTS.md rule 2), and locked liquidity is not a promise about price.

## 4. Formal model

All money is integer lamports ($1\ \text{SOL} = 10^9$). Below, $\lfloor\cdot\rfloor$ is integer division as `bigint` performs it, and $D = 10^4$ is the basis-point denominator.

### 4.1 Bonding curve and graduation

MEEMS does not implement a curve (AGENTS.md rule 3). Each launch uses a Meteora DBC config built by `curveParameters` in `curve.ts`, with the following terms:

| Term | Value |
| --- | --- |
| Supply $S$ | $10^9$ tokens, 6 decimals ($10^{15}$ base units), immutable metadata, no mint authority |
| Sold on curve / reserved for pool | 79% / $p = 21\%$ |
| Curve shape | One constant-product segment |
| Exchange fee | 25 bps, flat, collected in SOL, before and after graduation |
| Graduation threshold $T$ | QUICK 30 SOL, STANDARD 85 SOL, **HIGH 200 SOL (default for every new launch, D21/D23)** |
| Migration | DAMM v2. LP is 20% creator permanently locked, 80% MEEMS permanently locked, 0% withdrawable |

With one constant-product segment, the comment in `curve.ts` gives the market capitalisation at the start and at graduation:

$$
M_{\text{start}} = \frac{T\,p}{(1-p)^2}, \qquad M_{\text{grad}} = \frac{T}{p}, \qquad \frac{M_{\text{grad}}}{M_{\text{start}}} = \frac{(1-p)^2}{p^2} = \frac{0.6241}{0.0441} \approx 14.2 .
$$

| Tier | $T$ (SOL) | $M_{\text{start}}$ (SOL) | $M_{\text{grad}}$ (SOL) |
| --- | --- | --- | --- |
| QUICK | 30 | ≈ 10.1 | ≈ 142.9 |
| STANDARD | 85 | ≈ 28.6 | ≈ 404.8 |
| HIGH | 200 | ≈ 67.3 | ≈ 952.4 |

`firstBuyTokens` computes the tokens the first buy receives. With $g$ lamports paid and $q = \min\!\left(g - \lfloor 25g/D \rfloor,\ T\right)$ reaching the curve after the exchange fee:

$$
\text{tokens}(q) = \left\lfloor \frac{S \cdot 0.79^2 \cdot q}{0.21\,T + 0.58\,q} \right\rfloor = \left\lfloor \frac{S \cdot 6241\, q}{2100\,T + 5800\,q} \right\rfloor .
$$

Graduation happens when the curve has raised $T$ of quote. Meteora's program checks this, not MEEMS. These formulas are our model of the config. Meteora's on-chain program is the authority, and `checkCurveConfig` compares every published term against the account on chain. The three mainnet configs passed all 48 checks on 2026-12-18.

### 4.2 Fee identity

**Exchange fee on one curve trade** of $x$ lamports (`splitCurveTrade`):

$$
f_C = \lfloor 25x / D \rfloor,\quad \pi = \lfloor 2000 f_C / D \rfloor,\quad r = f_C - \pi
$$
$$
c = \lfloor 2000 r / D \rfloor,\quad s = \lfloor 2000 r / D \rfloor,\quad m = 0,\quad t = r - c - s - m .
$$

Here $\pi$ is Meteora's 20%. The rest is split 20% creator, 20% survival and 60% treasury, and the treasury bucket absorbs the rounding dust.

**MEEMS fee on a buy made in MEEMS** of gross $g$ lamports (`splitBuyFee`), with the creator's share $k \in \{0, 200, \dots, 4000\}$ bps chosen once at launch:

$$
f_M = \lfloor 275 g / D \rfloor,\quad c_M = \lfloor k f_M / D \rfloor,\quad s_M = \lfloor (4000-k) f_M / D \rfloor,\quad t_M = f_M - c_M - s_M .
$$

The curve then charges $f_C$ on $x = g - f_M$. For every trade `splitTrade` preserves:

$$
\boxed{\ \text{creator} + \text{survival} + \text{treasury} + \text{community} + \text{protocol} = \text{fee}\ }
$$

Dust always goes to treasury, and community is 0 today. Treasury's 60% of the MEEMS fee does not depend on $k$ except for rounding. Because $\lfloor a \rfloor + \lfloor b \rfloor \in \{\lfloor a+b \rfloor - 1, \lfloor a+b \rfloor\}$, $t_M$ can differ by at most one lamport between choices of $k$. The test checks every allowed $k$ at 1 SOL, where the difference is zero.

**Worked example (from `launchpad.test.ts`, default $k = 2000$, the 50/50 setting):**

| 1 SOL trade | Total fee | Meteora | Creator | Survival | Treasury |
| --- | --- | --- | --- | --- | --- |
| Buy in MEEMS | 29,931,250 | 486,250 | 5,889,000 | 5,889,000 | 17,667,000 |
| Sell | 2,500,000 | 500,000 | 400,000 | 400,000 | 1,200,000 |

Amounts are lamports. A buy costs just under 3%, and a sale costs 0.25%.

**Restream** of price $R$ (`splitRestream`): $s = \lfloor R/2 \rfloor$, $c = \lfloor R/4 \rfloor$, $t = R - s - c$, so $s + c + t = R$.

### 4.3 Survival pot shares

The pot of run $n$ is a sum over its ledger (D24):

$$
P_n = \sum_{\tau \in \text{trades}(n)} \text{survival}(\tau) \;+\; \mathbb{1}[n \ge 2]\cdot \lfloor R_n / 2 \rfloor .
$$

For the shares, the server replays each wallet's verified fills (`replayHold` in `apps/web/server/holds.ts`). Let the run be the window $[t_0, T_n)$, let $b_i(t)$ be wallet $i$'s tracked balance in base units, and let $Q_i(t)$ be true when the position qualifies (not the creator, balance above zero, cost basis at least 0.05 SOL). Exposure is

$$
E_i = \sum_{k} b_i(t_k)\cdot \big|\,[t_k, t_{k+1}) \cap [t_0, T_n)\,\big| \quad \text{over intervals where } Q_i \text{ holds.}
$$

At settlement the server reads each holder's balance on Solana. If that balance is below the tracked balance, the wallet's exposure for the run is reset to 0, because when it sold is unknown. Shares are then (`allocatePot`):

$$
\text{payout}_i = \left\lfloor \frac{P_n \, E_i}{\sum_j E_j} \right\rfloor, \qquad \rho_n = P_n - \sum_i \text{payout}_i,
$$

so that $\sum_i \text{payout}_i + \rho_n = P_n$. The remainder $\rho_n$ is rounding dust, or the whole pot when nobody qualified. The King is $\arg\max_i E_i$, with ties going to the longer hold and then the address. A wallet with an unbroken hold from $a$ through zero is a Survivor iff $T_n - \max(a, t_0) \ge (T_n - t_0)/2$ (`survivedRun`).

As implemented, balance-time accrued while qualifying counts toward $E_i$ even if the wallet sold before zero. "Hold to zero" is the Survivor rule, not a condition of the payout. See §10.

### 4.4 Expiry hook predicate

Optional and not deployed. A hooked coin is a Token-2022 mint whose DBC config names `programs/expiry-hook`. `SetExpiry` writes the stop time $\tau$ once, in the launch transaction. On every transfer, `Execute` enforces

$$
\text{allow}(\text{transfer}) \iff \text{record} = \text{PDA}(\texttt{"expiry"}, \text{mint}) \;\wedge\; \text{now} < \tau ,
$$

and otherwise fails with `0x4D450001`. DBC revokes the hook in the swap that completes the curve. The effective rule is therefore:

$$
\text{frozen} \iff \text{hooked} \wedge \neg\,\text{graduated} \wedge \text{now} \ge \tau .
$$

The server lists a hooked coin only if $|\tau - (t_{\text{launch}} + \text{run length})| \le 300$ s, and its run then ends exactly at $\tau$. Burns are not transfers, so a frozen bag can still be burned.

## 5. State machine

`docs/formal/MEEMS.tla` models one market. The diagram shows its states and transitions under `Enforcement = "SERVER"` (V0).

```mermaid
stateDiagram-v2
    [*] --> CREATED
    CREATED --> FUNDING: BeginFunding
    FUNDING --> FUNDING: FundMarket
    FUNDING --> LIVE: ActivateMarket
    LIVE --> LIVE: Buy / Sell / ObserveFee / CollectFees / AdvanceTime
    LIVE --> EXPIRY_PENDING: ReachExpiry
    LIVE --> HALTED: HaltMarket
    EXPIRY_PENDING --> SETTLING: BeginSettlement
    SETTLING --> SETTLING: Withdraw / Allocate / Claim / Pay
    SETTLING --> EXPIRED: FinalizeMarket
    EXPIRED --> EXPIRED: ClaimSurvival / ClaimCreator / PayTreasury / PayCommunity
    EXPIRED --> [*]
    HALTED --> [*]
```

`ReachExpiry` reaches the boundary and disables trading in one atomic step. `HALTED` has no recovery transition (D11). Under `Enforcement = "HOOK"` (the EVM v4 contracts), `HookLaunch` goes straight from `CREATED` to `LIVE`, and there is no `HaltMarket`.

**Invariants checked by TLC** (`AllInvariants`):

| Group | Invariants |
| --- | --- |
| Clock | `ExpiryImmutable`, `ExpirySafety`, `NoTradingAfterExpiry`, `NoEarlySettlement`, `RandomExpiryIntegrity` |
| Lifecycle | `TradingRequiresLiquidity`, `SingleSettlement`, `SettlementConsistency`, `NoLPAuthorityAfterWithdrawal`, `NoTradingInTerminalState`, `HaltedNoTrading`, `NoExposureBeforeLive` |
| Money | `FeeObservationConservation`, `FeeConservation`, `RewardSolvency`, `RewardCreatorExclusion`, `NoDoubleClaim` |
| Tokens | `TokenConservation`, `NoNegativeBalances`, `TypeOK` |
| Hook model | `NoSwapAtOrAfterExpiry`, `LiquidityLockedBeforeExpiry`, `HookSettlesOnce`, `PrincipalConservation`, `ClaimsWithinSurvivalReserve`, `ClaimsFollowFinalRoot` |

The temporal properties are `ExpiryProgress` and `TimeProgress`, plus `HookPrincipalReturned` and `HookFeesPaid` in the hook model.

**Last TLC run** (2026-12-16, tla2tools v1.8.0):

| Config | Distinct states | Result |
| --- | --- | --- |
| `MEEMS.cfg` | 30,328 | no error |
| `MEEMS-live.cfg` | 30,328 | no error, two temporal properties |
| `MEEMS-hook.cfg` | 555,851 | no error |
| `MEEMS-hook-live.cfg` | 555,851 | no error, two temporal properties |

These are bounded models. TLA+ does not prove that the TypeScript or Rust implements them. `CollectFees` in the model uses the same floor-and-dust-to-treasury split as `splitCollectedFee`, and `checkMarketInvariants` mirrors the invariants in code. The gaps are listed in §10.

## 6. System architecture

```mermaid
flowchart LR
    U["Wallet user"] -->|"sign in"| PV["Privy"]
    U -->|"HTTPS"| W["Cloudflare Worker (worker.ts)"]
    W --> S["Next.js static export"]
    W --> DO["Durable Object + SQLite: coins, trades, runs, payouts"]
    W -->|"RPC proxy"| RPC["Solana RPC"]
    W -->|"routing"| JUP["Jupiter"]
    U -->|"signs launch, buy, sell, restream"| SOL["Solana"]
    SOL --- DBC["Meteora DBC curve"]
    DBC -->|"graduation"| DAMM["DAMM v2 pool, LP locked"]
    SOL --- HOOK["Expiry hook (optional, not deployed)"]
    OP["Operator machine: treasury key, go-live.ts"] -->|"collect fees, pay survivors"| SOL
    DO -->|"reads confirmed txs and balances"| RPC
```

The browser signs every user transaction. The Worker never holds a signing key. It verifies confirmed transactions, keeps the ledger and closes runs. The treasury key exists only on the operator's machine (D22).

**Launch and first buy:**

```mermaid
sequenceDiagram
    autonumber
    participant U as Creator wallet
    participant A as MEEMS app
    participant C as Solana (DBC, hook)
    participant W as Worker + DO
    U->>A: Post or media, run length, fee split
    A->>C: Read latest block time (stop time source)
    A->>U: One transaction: create pool, SetExpiry if hooked, first buy + MEEMS fee
    U->>C: Sign and send
    C-->>U: Confirmed signature
    U->>W: Register coin with signature
    W->>C: Read confirmed launch, config, hook, stop time
    alt Terms match and stop time within 5 minutes of run end
        W->>W: Create coin and run 1, credit pot from verified fees
        W-->>U: Listed
    else Mismatch
        W-->>U: Refused, not listed
    end
```

**Run end, settlement and payout:**

```mermaid
sequenceDiagram
    autonumber
    participant W as Worker + DO
    participant R as Solana RPC
    participant O as Operator (treasury key)
    participant H as Holders
    Note over W: now >= endsAt, trading closed in MEEMS (410)
    W->>W: planSettlement: expected balances from replayed fills
    W->>R: Read holder token balances
    R-->>W: Balances
    alt New trades arrived during the read
        W->>W: Abort, retry in 5 s
    else Consistent
        W->>W: Zero exposure on shortfalls, allocatePot, record King and Survivors
    end
    O->>W: go-live.ts report (what is owed)
    O->>R: go-live.ts collect (curve fees to treasury)
    O->>H: go-live.ts payout (SOL, from collected fees)
```

**Restream:**

```mermaid
sequenceDiagram
    autonumber
    participant P as Payer wallet
    participant C as Solana
    participant W as Worker + DO
    P->>C: Transfer 25% to creator, 75% to treasury, memo meems:restream:v1
    C-->>P: Confirmed
    P->>W: Record restream with signature
    W->>C: Read memo, transfers, mint owner
    alt Token-2022 hooked coin
        W-->>P: Refused, stopped for good at zero
    else Price and split correct for run n
        W->>W: Start run n, pot = 50% of price
        W-->>P: Coin is live again
    end
```

## 7. Economics

### 7.1 Fee schedule

| Fee | Rate | Charged on | Split |
| --- | --- | --- | --- |
| Exchange fee | 0.25% | Every curve or pool swap, on any venue | Meteora 20%, then creator 20%, survival 20%, treasury 60% |
| MEEMS fee | 2.75% | SOL spent on buys made in MEEMS | MEEMS 60%; creator side 40%, which the creator splits with the pot in steps of 5% of that side |
| External swap fee | 1% | Swaps of other launchpads' coins inside MEEMS | MEEMS |
| Restream | 0.25 to 8 SOL | Starting a new run | Pot 50%, creator 25%, treasury 25% |

Nothing on Solana forces the MEEMS fee on buys made elsewhere. The launch form shows only the creator side, as 100%. Meem launches start at 50/50, startup launches at 80/20.

### 7.2 Worked example: $5M of volume

This is **arithmetic, not a forecast** (`docs/10-launchpad.md` §5, `launchpad.test.ts`). It assumes half the volume is buys made in MEEMS, half is sales, and the 50/50 setting, with the dollar figures run through the same integer split.

| Recipient | Amount |
| --- | --- |
| Treasury | $47,167 |
| Creators | $15,722 |
| Survival pots | $15,722 |

Because survival money passes through the treasury wallet, the ledger reports it as a liability, never as treasury income.

### 7.3 $MEEMS

$MEEMS is a utility token and is not launched. It will launch on the MEEMS `STANDARD` curve on the same terms as every other coin: no presale, no private price, no hidden allocation. Any team purchase is made on the curve from a published wallet. Survival rewards are never paid in $MEEMS. Each loop below is a use, not a return.

| Loop | Mechanism | State |
| --- | --- | --- |
| Restream | Pay in $MEEMS at 20% off; the $MEEMS is burned | Designed |
| Trading | Holding tiers lower the 1% external-swap fee | Designed |
| Curation | Lock $MEEMS to boost a meem in the feed; returned when the lock ends | Designed |
| Treasury purchases | Up to half of treasury income buys and burns $MEEMS on a published schedule | **Off** until legal review |

These loops only matter if people use the product. Nothing here states or implies that the price will rise.

## 8. Simulation results

`docs/13-thesis-test.md` (2026-12-17, `bun scripts/thesis.ts 5000`) tests this thesis: a coin that ends and pays whoever stayed makes people stay, and leaves them better off than an endless coin. The test simulates 5,000 coins per row (over 100,000 in all) using the fee and payout code from `packages/protocol`. Nobody is assumed loyal: in the last quarter of a run, every holder who is watching compares what selling pays now with what staying should pay.

**What held up**

- The books balance. In every coin, payouts plus dust equal the pot exactly.
- Fake volume loses money. A creator who is also the only survivor and buys from themselves pays 2.75 SOL per 100 and gets at most 1.10 back.

**What did not**

- The pot is worth about **13%** of what remaining holders could get by selling just before zero, or about 26% with the whole creator side sent to the pot.
- About 9% of buyers stay to zero. About 34% of buyers end ahead, against 43% for an endless coin. The endless coin in the model has no rug, which flatters it.

| Crowd | Stay to zero | Pot vs selling | Stayers better off |
| --- | --- | --- | --- |
| 40% watch the clock, few flippers | 38% | 2% | 0% |
| 40% watch, mostly flippers | 21% | 5% | 0% |
| 80% watch (main case) | 9% | 13% | 2% |
| Everybody watches | under 1% | about 287% | 99% |

**Conclusion of the test:** as a way to make a crowd hold, the thesis fails in every case tried. As a game for the last few, it works. "Stay last, get paid" is supported. "Everybody who holds gets paid well" is not, and nothing should say it.

| Change, main case | Pot vs selling | Stayers better off | Buyers ahead | Cost |
| --- | --- | --- | --- | --- |
| Today | 13% | 2% | 34% | |
| Graves feed next pot, 25% of MEEMS cut | 27% | 6% | 34% | A quarter of MEEMS revenue |
| Last-quarter sales pay 10% to pot (D19 B) | 111% | 53% | 31% | Late fee on selling; avoidable outside MEEMS |
| SOL behind the coin shared at zero | 112% | 61% | 36% | Needs our own audited program |

**Caveats.** Real people are not this model. The crowd, turnover and buy sizes are assumptions, not measurements. The simulation cannot show that a clock brings more buyers or that anybody enjoys it. Only the first real launches can measure the share still holding at zero, the pot against the last exit value, and how many people return for a second coin. Its recommendation is to launch as designed, measure, and decide D19 with real numbers.

## 9. Security and trust model

| Component | Who enforces it |
| --- | --- |
| Supply, no mint authority, curve shape, fee rate, graduation threshold, locked LP | Meteora DBC / DAMM v2 and SPL Token programs |
| Run clock, trading closed in MEEMS, graveyard | **MEEMS server** (`SERVER_MANAGED`) |
| Pot accounting, balance-time, King and Survivor | **MEEMS server**, from confirmed transactions and on-chain balances |
| Survival payouts, fee collection | **Operator**, signing with the treasury key |
| Stop on every venue (hooked coins, before graduation) | Expiry hook, if deployed |

**Treasury key (D22).** The DBC `feeClaimer` and `leftoverReceiver` are one plain Solana wallet, `BqyJoyWPe7vCuEhWUDkVWhZbvsxXCUjt29iXYkBdQvXN`. Its key is stored at `~/.config/meems/treasury/treasury.json` on the operator's machine and backed up offline. It is never committed and never stored as a Worker secret. Whoever holds that file controls every collected fee and every unpaid pot. This is an accepted departure from AGENTS.md rule 8, disclosed on `/trust`, and mitigated by keeping the balance low through prompt payouts. Moving to a multisig means creating new curve configs.

**Mainnet configs** (all 48 checks passed, 2026-12-18): QUICK `GTynauVgQ2G1J5UZ64PAqa8UkBtu4soZpubZgdxDoFuc`, STANDARD `3Z7PAbEpse56mdmgk9Cr4rvVJMPcMKTZARgURhue3sGt`, HIGH `2QA2xpQXQn9NMh97UKEL2qC1Lh1TWtjk4MFFYpyw4PS3`.

**Ledger integrity.** A trade is recorded once per signature and must touch exactly one MEEMS coin. Settlement aborts if trades arrive while balances are being read. A wallet whose on-chain balance is short of its tracked position loses that run's exposure.

**Expiry hook audit** (`docs/audit/expiry-hook.md`, internal review 2026-12-22; an outside audit is still required):

| # | Severity | Finding | Status |
| --- | --- | --- | --- |
| 1 | Medium | Launch griefing: pre-funding the hook's PDAs made `SetExpiry` fail | Fixed: "already set" now means owned by the program |
| 2 | Medium | The browser clock set the stop time; skew over 5 minutes orphaned coins | Fixed: stop time follows Solana's clock |
| 3 | Low | System program account not checked in `create_pda` | Fixed |
| 4–6 | Info | Looping panic handler; unchecked accounts 0, 2, 3 by design; hand-written 51-byte extra-account list | Noted / for the auditor |
| 7 | Design | SOL in the curve stays there after zero, with no refund path | Disclosed on launch screen |
| 8 | Design | Treasury holds the upgrade key for at most 30 days, then `--final` | Decided; `go-live.ts hook` enforces it |

The program is 13,264 bytes. Rent is about 0.035 SOL, or about 0.069 SOL with room to upgrade. `hook-proof.ts` runs Meteora's mainnet programs in LiteSVM, and every line passed against this build. While the upgrade window is open, `/trust` must say that MEEMS can still change the hook, and give the date it locks.

## 10. Limitations and open questions

1. **The pot does not make a crowd hold** (§8). D19, a late-sell fee into the pot, is deferred until after the first ten real runs.
2. **The clock is policy.** Without the hook, a coin trades elsewhere after zero. With the hook, graduated coins still trade, because DBC revokes the hook and a Meteora token badge does not help (D21). The 200 SOL default bar is there so that most runs end on the curve.
3. **Hooked coins trap SOL.** After zero nobody can sell, and the SOL stays in the curve for good.
4. **The MEEMS fee is avoidable** on buys made outside MEEMS. Exchange-fee pot shares still accrue from pool swaps (D24), but swaps after graduation in DAMM v2 are not yet indexed.
5. **Formal gaps.** `MEEMS.tla` has no transition for run end, trading closed and restream (D17), and none for the on-chain stop. Its `SERVER` model withdraws LP at settlement, which matches the original DAMM design, not curve launches where liquidity stays locked. The hook model is the EVM v4 design, not the Solana Token-2022 hook. TLC was not re-run after D24.
6. **Payout rule versus copy.** `allocatePot` pays every wallet with qualifying balance-time in the run, including wallets that sold before zero. The README and `docs/11-product.md` §3 ("wallets that hold to zero" / "hold to the end") and the simulation's stayers-only payout describe a stricter rule. Which rule is intended should be decided and written down.
7. **Sybil wallets.** One person can hold many wallets. The 0.05 SOL qualifying floor stops dust farming, not splitting.
8. **Custody.** One treasury key holds fees and unpaid pots (D22). Payouts are manual (`go-live.ts payout`).
9. **Open decisions.** Legal classification of payouts and $MEEMS (D9); non-SOL pairs (D18); live-holder payouts, in the quote asset only (D20); burn rewards beyond badges (D23).

## 11. Roadmap

| Step | Gate or decision |
| --- | --- |
| First mainnet launches, without the hook | `LAUNCHES_OPEN="true"` on next deploy; legal review D9 still open |
| Measure the first ten runs: stay-to-zero share, pot vs last exit, return rate | Then decide D19 |
| Outside audit of the expiry hook, deploy, lock upgrade key within 30 days | D21 |
| SOL and USDC pairs | D18 option A, after the first real SOL launch |
| $MEEMS on the STANDARD curve; restream, trading, curation loops | Treasury purchases stay off until legal review |
| Live-holder payouts in the quote asset, automated survival payouts | D20, D16 |
| Index DAMM v2 swaps for pots and hold-time | D24 follow-up |
| Treasury to multisig or KMS once balances are material | D22 |
| Perps and options on live runs, permanent media storage | Coming soon; D8 |
| EVM on-chain kill (`contracts/`) | Paused behind the Solana launch (D15) |

## References

Repository:

- [`README.md`](../README.md), status and honest-claims list
- [`docs/10-launchpad.md`](10-launchpad.md), curve, clock, restream, fees, treasury, $MEEMS, gates
- [`docs/11-product.md`](11-product.md), product loops and copy rules
- [`docs/08-open-decisions.md`](08-open-decisions.md), D16 to D24
- [`docs/13-thesis-test.md`](13-thesis-test.md), simulation and its limits
- [`docs/02-reward-mechanism.md`](02-reward-mechanism.md), balance-time reward derivation
- [`docs/12-onchain-expiry-kill.md`](12-onchain-expiry-kill.md), on-chain stop options
- [`docs/audit/expiry-hook.md`](audit/expiry-hook.md), hook audit pack
- [`docs/formal/README.md`](formal/README.md) and [`MEEMS.tla`](formal/MEEMS.tla), the TLA+ model and TLC results
- [`packages/protocol/src/launchpad.ts`](../packages/protocol/src/launchpad.ts), [`reward-math.ts`](../packages/protocol/src/reward-math.ts), [`launchpad.test.ts`](../packages/protocol/src/launchpad.test.ts)
- [`apps/web/server/holds.ts`](../apps/web/server/holds.ts), balance-time and pot allocation
- [`apps/web/src/lib/solana/curve.ts`](../apps/web/src/lib/solana/curve.ts), curve terms and config verification

External:

- Meteora documentation: <https://docs.meteora.ag>
- Meteora Dynamic Bonding Curve program `dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN`, source: <https://github.com/MeteoraAg/dynamic-bonding-curve>
- Meteora DAMM v2 source: <https://github.com/MeteoraAg/damm-v2>
- Cointelegraph on Dune hold-time data: <https://x.com/Cointelegraph/status/2039055293842104684>
- pump.fun fees: <https://pump.fun/docs/fees>
- Bags fee customisation: <https://docs.bags.fm/how-to-guides/customize-token-fees.md>
