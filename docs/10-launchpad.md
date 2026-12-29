# 10 — Launchpad: curve, clock, restream, treasury, $MEEMS

**Status:** Adopted 2026-12-16 by the product owner · **Supersedes:** D2 and D3 for curve launches, the DAMM-only rule, the no-protocol-token rule · **Not yet:** audited, legally reviewed, or run on mainnet

A **meemcoin** is a coin made from a meem: an X post, a ratio, a GIF, an image. It gets instant liquidity, a clock, and a second life if somebody pays for one.

## 0. The problem: nobody holds

The average Solana memecoin was held for **58 seconds in 2026, down from 100 seconds in 2025** (Dune data, [reported by Cointelegraph](https://x.com/Cointelegraph/status/2039055293842104684)). Cite the source wherever the number appears. Do not mix it with the median figures other reports use, and do not claim MEEMS has changed it until our own data shows that.

Our answer is to reward time. A run has a visible end, the survival pot is split among the people who stay until it, and they are named.

## 1. Curve and graduation

We do not write a curve. Launches use Meteora's Dynamic Bonding Curve (DBC, `dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN`), which graduates into the DAMM v2 pools MEEMS already targets.

| Setting | Value | Why |
| --- | --- | --- |
| Quote | SOL | What meemcoin buyers hold |
| Supply | 1,000,000,000, 6 decimals, SPL Token, mint authority revoked, metadata immutable | Nothing left to rug with |
| Graduation | `QUICK` 30 SOL, `STANDARD` 85 SOL raised on the curve | Both clear the 10 SOL floor of Meteora's migration keeper |
| Trading fee | 0.25% each way, plus 2.75% on buys made in MEEMS | See §5 |
| LP at graduation | 20% creator permanently locked, 80% MEEMS permanently locked, 0% unlocked | See §2 |

## 2. How pool depth is enforced

1. The pool is funded by buyers, through the curve, so no launch can open empty or with a fake deposit.
2. A coin cannot graduate below its tier's threshold. The program checks it, not MEEMS.
3. Every unit of graduated liquidity is permanently locked in the DBC config. The creator, MEEMS and the treasury multisig can claim fees from it and can never withdraw it.
4. The config is an on-chain account that anyone can read. The site shows its address.

Consequence: **expiry does not remove liquidity.** The earlier design returned LP principal to the creator who funded it. On a curve the buyers are the funders, so withdrawing would take their money. D2 does not apply here.

This does not promise a price. A locked pool can still trade to almost nothing.

## 3. The clock

Each meemcoin has one run at a time, chosen at launch: 15 minutes, 1 hour, 4 hours, 12 hours, 1 day, 3 days, 7 days, 30 days, 90 days or a year (`RUN_SECONDS`).

- **Alive:** listed, ranked, shareable, earning survival exposure.
- **At zero:** the run ends. The survival pot for that run is shared among the wallets that held to zero, by the balance-time of what they still hold (D25), and the coin moves to the graveyard. Its curve or pool still trades on-chain.
- The clock is MEEMS policy (`SERVER_MANAGED`). No program enforces it and the site must say so.

## 4. Restream

Anybody can pay to bring a dead meemcoin back for another run.

- Price: 0.25 SOL for the first restream, doubling each time, capped at 8 SOL.
- Split: 50% into the new run's survival pot, 25% to the original creator, 25% to the treasury.
- One transaction the payer signs: a transfer to the creator, a transfer to the treasury vault, and a memo `meems:restream:v1:<mint>:<run>:<seconds>`. The memo makes it checkable on-chain, and the server only starts the run after it has verified the confirmed transaction.

## 5. Fees

A buy made in MEEMS costs just under 3%. A sale costs 0.25%.

| Fee | Charged on | Where it is set |
| --- | --- | --- |
| Exchange fee, 0.25% | Every buy and sale, anywhere | Meteora config, the lowest it accepts |
| MEEMS fee, 2.75% | SOL spent on buys made in MEEMS | A transfer in the same transaction. Nothing on Solana forces it on buys made elsewhere |

Meteora keeps 20% of the exchange fee. The rest splits 20% creator / 20% survival pot / 60% treasury.

**MEEMS fee: 60% to MEEMS, 40% to the creator side.** The 60% never changes. The creator divides their 40% between themselves and the survival pot, in steps of 5% of that side, and the choice is signed into the metadata for good.

**The launch form shows only the creator side, as 100%.** Meem launches start at 50/50, startup launches at 80/20. This is what Bags does: the percentages a creator edits cover their own pool, and the platform's cut sits outside it ([Bags](https://docs.bags.fm/how-to-guides/customize-token-fees.md), read 2026-12-17). [pump.fun](https://pump.fun/docs/fees) publishes a fixed schedule instead: 1.25% on its curve, of which the creator gets 0.30%. MEEMS' own cut is published on `/trust`.

The creator's part of a MEEMS fee reaches their wallet inside the buy. Their part of the exchange fee waits until they collect it. `/earn` shows both, plus pots won and whether each was paid.

Identity preserved: `creator + survival + treasury + community + protocol = fee`, with dust to treasury. Changing the creator's choice never changes the treasury part.

On $5M of volume, half buys: treasury about $47k, creators about $16k, survivors about $16k at the 50/50 setting. Tested in `packages/protocol/src/launchpad.test.ts`. This is arithmetic, not a forecast.

Other income: 25% of restreams, and 1% on swaps of coins from other launchpads made inside MEEMS.

## 6. Treasury

**Changed 2026-12-18 (D22):** the DBC `feeClaimer` and `leftoverReceiver` are one plain Solana wallet, the **treasury key**, kept at `~/.config/meems/treasury/treasury.json` on the operator's machine and backed up offline. It is never committed, never put in a Worker secret, and never leaves that machine except as the offline backup. `bun scripts/go-live.ts` signs with it for setup, fee collection and payouts. The wallet address is public configuration.

Whoever holds that file controls every collected fee and every unpaid survival pot. That is a trust assumption and `/trust` discloses it. Keep the balance low by running `payout` promptly. Moving to a multisig later means creating new curve configs pointed at it; existing configs keep the current address.

Because survival money passes through the same wallet, the ledger reports it as a liability, never as treasury income.

## 7. Other launchpads

By launchpad fees over 7 days (DefiLlama, 2026-12-16) pump.fun is first at $7.5M and Raydium LaunchLab second at $0.3M.

- MEEMS lists and trades coins from both.
- A creator may launch on pump.fun from MEEMS. pump.fun's fees, curve and rules apply. MEEMS earns nothing from that launch and says so.
- Those external-venue coins have no MEEMS clock, pot or restream.

## 8. $MEEMS

Directed by the product owner on 2026-12-16, replacing the earlier "no protocol token" rule. Survival rewards stay in SOL from collected fees, never in $MEEMS.

**Launch shape:** on the MEEMS `STANDARD` curve, same terms as every other coin. No presale, no private price, no hidden allocation. Any team purchase is made on the curve from a published wallet.

**What it does (each one is use, not a return):**

| Loop | Mechanism | State |
| --- | --- | --- |
| Restream | Pay in $MEEMS at 20% off; the $MEEMS is burned | Designed |
| Trading | Holding tiers lower the 1% external-swap fee | Designed |
| Curation | Lock $MEEMS to boost a meem in the feed; returned when the lock ends | Designed |
| Treasury purchases | Up to half of treasury income buys and burns $MEEMS on a published schedule, executed by the multisig | **Off** until legal review |

More meems, more restreams; more restreams, more $MEEMS burned. It only works if people use the product. Never state or imply that the price will rise, and never call purchases support for the price.

## 9. Kings and survivors

Status only. These carry a name and a badge, not an extra payment, because a winner-takes-all prize rewards one large wallet (`02-reward-mechanism.md` section 2).

| Title | Rule |
| --- | --- |
| **King** of a coin | Most balance-time in the current run. Changes hands live |
| **Survivor** of a run | Held a qualifying position without a break for at least half of the run, up to zero |
| Survivors board | Most runs survived, then most time held |
| Longest hold board | Longest unbroken qualifying position |
| Traders board | Realised profit in SOL |
| Creators board | Runs completed, then survivors across them |

A qualifying position cost at least 0.05 SOL, so dust spread over many coins does not count. The creator is excluded on their own coin. Positions come from trades verified by MEEMS and are checked against the on-chain balance when the run ends. Many wallets can belong to one person; the site does not claim otherwise.

## 10. Gates before mainnet money

1. Treasury key exists, is backed up offline, and `go-live.ts rehearse` passes (done 2026-12-18).
2. Launch, buy, sell, graduate, claim and restream each done on devnet with a real wallet.
3. The mainnet DBC config is created and read back, and shows 0% unlocked liquidity. Done 2026-12-29: QUICK `6Yb7Weo6rrc4mQTSWZrp9Mwju38ERYWodu5k4A2q62jd`, STANDARD `4KNKdYTGrLzBiifuptNjBQ6BGvZox78edEEhB5yp8txc`, HIGH `6ZyUDbhSZZ52UwW8w6jSdsaARi4kwLd3kkEYwRMLQEbT`, treasury `CcsEbxE577WQjvNvqmKtsjf5Sfkco64gR6apcL499Yhe`; every settings check passed.
4. Legal review of survival payouts and $MEEMS (D9).
5. A dedicated RPC endpoint and a Jupiter key are set as Worker secrets.
