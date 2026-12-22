# 00 — Product thesis

**Status:** Draft for review · **Applies to:** V0, V1, V2 · **Trust level:** n/a

## 1. The problem

Meme launchpads optimise for the launch event. The token appears, liquidity is thin, attention is front-loaded, and the market's rules are either implicit or changeable. Participants are asked to price a token while the lifecycle itself is uncertain: who controls liquidity, when it can leave, what the creator keeps, and what happens at the end.

The result is a market where the most valuable skill is anticipating other participants' exits, not evaluating a meme or a market design.

## 2. The proposition

> **Every meme has an expiry. Every market publishes its lifecycle before capital enters.**

MEEMS is a market format, not a token standard and not a launch button. A MEEMS market commits, before trading:

- the expiry timestamp or the verifiable process that determines it
- who controls the designated liquidity position
- the fee split between creator, participants, treasury and community
- the settlement procedure at expiry
- what happens to residual tokens and LP principal

Participants can then evaluate the economics of the full life of the market. The meme is the content; the lifecycle is the product.

## 3. Four primitives

### 3.1 Meme identity

A meme is a creative object with a content hash, media, provenance metadata and an archive record. The token is an instrument attached to that object, not the object itself. The archive survives the market.

### 3.2 Lifecycle

Every market has one explicit state at a time and a committed expiry. Expiry is a timestamp, not a promise that a transaction will execute. Execution is permissionless and retryable; the state machine, not a cron job, defines correctness.

### 3.3 Liquidity

Liquidity sits in a conventional constant-product AMM pool (Meteora DAMM v2). MEEMS does not invent a curve. The lifecycle controller owns or constrains the designated position; the AMM owns pricing.

### 3.4 Reward symmetry

A defined share of fees actually collected is distributed to participants in proportion to **balance-time exposure** over the life of the market. Holding longer and larger increases the share, independent of the next price tick. Rewards are paid in the quote asset, never in newly minted meme tokens.

## 4. Why this is a different product

| Product | Primary proposition | What MEEMS changes |
| --- | --- | --- |
| Pump.fun | Instant launches and creator fees | Lifecycle is committed and settled, not open-ended |
| LetsBONK | Ecosystem distribution and launches | Participation over time has an explicit economic share |
| Meteora | AMM and liquidity infrastructure | A lifecycle controller on top of the AMM |
| Raydium | Trading and liquidity | Expiry-native market format |
| MEEMS | Time-bounded meme markets | Deterministic market life + time-weighted participant rewards |

The differentiation is not "a timer on a launchpad". It is a market format where the end is part of the design.

## 5. What expiry does and does not solve

**It makes predictable:**

- when the designated MEEMS market stops accepting new MEEMS-routed trades
- when MEEMS attempts to withdraw the liquidity it controls
- how collected fees are split and when rewards become claimable
- the order of settlement operations

**It does not prevent:**

- a creator selling their allocation before expiry
- insider concentration or collusion
- wash trading, self-trading or volume manipulation
- price manipulation or oracle failure
- loss of principal through impermanent loss
- key compromise or operational failure
- a third party creating another pool for the same token
- holders being unable to sell at expiry
- illegal or infringing content

Expiry removes one uncertainty: the scheduled end of the designated pool. It does not remove market risk, custody risk or counterparty risk.

## 6. The central hypothesis

> Traditional meme markets reward entering early and exiting before others. MEEMS adds a second objective: remaining exposed over the market's life earns a separate, precommitted share of fees.

This is a hypothesis, not a fact. It could increase genuine retention, or it could attract mercenary wallets that hold only for the reward. The protocol must be able to tell the difference.

### The core experiment

Run equivalent markets with and without survival rewards:

| Scenario | Reward design |
| --- | --- |
| A | No survival rewards |
| B | Balance-time rewards |
| C | Balance-time + last-holder bonus |
| D | Balance-time + creator/community incentives |

Measure median holding duration, reward-adjusted retention, unique and repeat traders, volume/TVL, wash-trading ratio, creator repeat rate and settlement success. Do not ship the reward mechanism on belief alone.

## 7. Success metrics

| Metric | Why it matters |
| --- | --- |
| Median holding duration | Whether the market's life is actually experienced |
| Reward-adjusted retention | Whether incentives change behaviour rather than farm |
| Unique traders per market | Breadth of participation |
| Repeat traders | Product retention |
| Volume / average TVL | Capital efficiency |
| Creator repeat rate | Supply-side health |
| Wash-trading ratio | Incentive abuse |
| Expiry settlement success | Operational credibility |
| Reward concentration (Gini) | Whether rewards reach a community or a few wallets |
| Markets with positive participant economics | Whether the promise is real after fees |

A market that expires perfectly but rewards nobody is a technical success and a product failure.

## 8. Non-goals

- **Not a custom AMM or bonding curve.** Use Meteora DAMM v2.
- **Not a protocol token.** No speculative governance token in V0/V1.
- **Not a guarantee of exit liquidity.** Settlement withdraws MEEMS-controlled liquidity; holders may be left with an illiquid token.
- **Not token destruction.** The SPL token continues to exist. MEEMS expires its designated market.
- **Not a securities offering.** Time-bounded fundraising is a separate product with separate legal analysis and is out of scope here.
- **Not a general-purpose launchpad.** The format is opinionated: meme identity, curated durations, explicit settlement.
- **Not trustless in V0.** V0 is server-managed and must say so everywhere.

## 9. Kill criteria

Stop or redesign if:

- fewer than 20% of markets attract more than 25 unique traders after 100 launches
- reward-adjusted retention is indistinguishable from the no-reward control
- wash trading exceeds a documented threshold of observed volume
- settlement fails or requires manual intervention in more than 1 in 200 markets
- legal review concludes the reward or settlement design is a security in target jurisdictions
- creator supply is dominated by repeat spam rather than original memes

## 10. Positioning statement

For meme creators and traders who are tired of markets whose rules change mid-flight, MEEMS is a time-bounded meme market protocol that commits the expiry, liquidity custody, fee split and settlement before trading starts. Unlike a conventional launchpad, MEEMS makes the end of the market a first-class, verifiable part of the product — while being explicit that pool expiry is not rug protection.
