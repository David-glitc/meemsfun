# 08 — Open decisions

**Status:** Living document · **Rule:** an open decision is not an implementation detail

Each entry records the context, the realistic options, a recommendation, the gate at which it must close, and the owner. When a decision closes, replace the entry with the decision, the date and the consequences.

---

## D1. How does V1 observe balance-time exposure?

**Context:** A program that owns an LP position does not see direct DAMM swaps. Exposure cannot be computed from program state alone.

**Options:**

- **A. Program-owned pool.** All swaps CPI through MEEMS. Strongest observation, but MEEMS becomes a routing venue and the pool loses composability.
- **B. Token-2022 transfer hook.** Every transfer updates exposure. Strong, but couples the mint to Token-2022 and complicates integrations. Rejected for V1.
- **C. Indexer + committed Merkle root.** The indexer computes exposure; an attestor commits a root; the program verifies claims. Claims are trustless; accounting is attested.
- **D. Lifecycle onchain, rewards offchain.** Weakest reward guarantee.

**Recommendation:** C for V1. A for V2 if routing demand justifies it. B remains rejected.

**Must close by:** Phase 4 design freeze. **Owner:** protocol.

**Consequences of C:** an attestor trust boundary, a challenge window, a public methodology, and a clear label that rewards are not fully onchain.

---

## D2. Who owns LP principal at expiry?

**Context:** At expiry the controller withdraws the position and receives quote plus tokens. Someone must own the quote.

**Options:**

- **A. Return principal to the funder.** Matches normal LP economics; avoids a redemption promise.
- **B. Distribute pro-rata to holders.** Creates a redeemable claim and likely securities/consumer-protection issues.
- **C. Send to treasury.** Expropriates the funder and discourages liquidity.
- **D. Buy back and burn tokens.** Converts principal into a market operation with legal and manipulation risk.

**Decision (2026-12-15):** **A — Return LP principal to the funder.** Holders have no claim on LP principal; survival rewards come exclusively from collected DAMM v2 swap fees. Still subject to written legal review (`D9`) before V0 mainnet.

**Must close by:** Phase 0 legal scoping. **Owner:** product + legal.

---

## D3. What is the distributable fee source?

**Context:** DAMM v2 swap fees accrue to the LP position. There is no automatic creator fee stream.

**Options:**

- **A. Split claimed LP fees.** MEEMS custodies the position, claims fees, splits them. Coherent with the creator as funder.
- **B. Platform fee on MEEMS-routed trades.** Bypassable by direct AMM trading; smaller surface.
- **C. Launch fee.** Simple but not lifecycle-aligned.

**Revision (2026-12-17):** the trade fee is 3% and collected fees split 20% creator / 20% survival / 60% treasury, to meet a revenue target of about $100k on $5M (it gives about $72k). The simulator has not been rerun with these numbers. Set in `packages/protocol/src/launchpad.ts`; fixed for each coin once its launch settings exist on Solana.

**Revision (2026-12-17, later the same day):** 3% on buys made in MEEMS, 0.25% on sales, and the creator divides their 40% of the MEEMS fee with the survival pot. Expected treasury income on $5M falls to about $47k. See `docs/10-launchpad.md` section 5.

**Decision (2026-12-15):** **A — Split claimed LP fees** (50% creator / 25% survival / 15% treasury / 10% community), validated against the Phase 1 deterministic 1,200-market simulator in `packages/protocol/src/simulator.ts`. Optional fixed launch cost deferred to V0 testnet ops.

**Must close by:** Phase 1 economics. **Owner:** economics.

---

## D4. Which randomness construction for randomized expiry?

**Context:** The creator must not choose or grind the expiry.

**Options:**

- **A. Verifiable randomness provider** with an onchain or documented proof, request committed before activation.
- **B. Commit-reveal against a future chain value**, with a reveal deadline and abort-on-failure.
- **C. No randomized mode** until A or B is audited.

**Recommendation:** C for V0. A for V1/V2 after a provider and verifier review. B is acceptable only if the reveal cannot be retried for a different result.

**Must close by:** Phase 4. **Owner:** protocol.

---

## D5. Next.js on Workers: vinext or OpenNext?

**Context:** Both can deploy App Router to Workers.

**Recommendation:** spike vinext first; keep OpenNext as the fallback. Decide on measured compatibility, build size and cold start, not preference.

**Must close by:** Phase 2 start. **Owner:** engineering.

---

## D6. Where does the Elysia control plane run?

**Context:** Workers cannot host a long-running indexer and scheduler. Bun is requested.

**Options:**

- **A. Cloudflare Containers** (Wrangler-managed), close to Workers and R2.
- **B. A container host** (Fly, Railway, Render) with managed Postgres.
- **C. Workers-only** with Queues/Cron and a redesigned signing pipeline.

**Recommendation:** A, with B as the fallback if Containers limits (cold start, persistent connections, KMS egress) are material. C is a separate architecture, not a deployment tweak.

**Must close by:** Phase 2 start. **Owner:** engineering.

---

## D7. Postgres and Hyperdrive

**Context:** Workers need a pooled connection; the control plane needs a normal pool.

**Options:** managed Postgres (Neon, Supabase, RDS) plus Hyperdrive for edge reads; or edge reads go through the control plane API only.

**Recommendation:** control plane owns all financial reads and writes. The edge calls the API. Add Hyperdrive only for non-financial, read-only cacheable queries if measured.

**Must close by:** Phase 2. **Owner:** engineering.

---

## D8. Content storage

**Options:** Arweave (permanent, cost upfront), IPFS + pinning (cheap, dependency on pin service), R2 + content hash (durable, not content-addressed by default).

**Recommendation:** Arweave for the immutable original, with an R2 cache and gateway fallback. Store the hash and metadata URI; never rely on a single gateway.

**Must close by:** Phase 2. **Owner:** product + engineering.

---

## D9. Legal classification of rewards and settlement

**Context:** Paying quote-asset rewards to holders, and returning LP principal, may be regulated in some jurisdictions.

**Recommendation:** commission a written review before V0 mainnet. No marketing that implies profit, yield or principal protection. Geofence if advised.

**Must close by:** Phase 3. **Owner:** legal.

---

## D10. Minimum duration and liquidity tiers

**Context:** One-minute markets are mostly execution latency. Liquidity needs differ by duration.

**Recommendation:** 10-minute floor, 5,000 quote minimum for Flash/Sprint, 25,000 for Daily/Weekly, 100,000+ for Seasonal. Calibrate in Phase 1.

**Must close by:** Phase 1. **Owner:** economics.

---

## D11. HALTED recovery

**Context:** The TLA+ model has no recovery transition. Production needs one.

**Options:** resume at a new expiry (changes the commitment), settle at a snapshot, or wind down and return principal.

**Recommendation:** wind down at a published snapshot with multisig approval; never allow the creator to withdraw early. Write the procedure before V1.

**Must close by:** Phase 4. **Owner:** protocol + legal.

---

## D12. Upgrade authority

**Options:** immutable program, multisig + timelock, or a DAO.

**Recommendation:** multisig + timelock for V1, with a published upgrade policy and a migration plan. Immutability is a later option once the interface is stable.

**Must close by:** Phase 4. **Owner:** governance.

---

## D13. Indexer provider

**Options:** Helius, Yellowstone/Geyser, Triton, self-hosted.

**Recommendation:** a provider stream with backfill and a second source for reconciliation. Do not build a general indexer.

**Must close by:** Phase 2. **Owner:** engineering.

---

## D14. Token-2022

**Recommendation:** standard SPL Token in V0/V1. Revisit only if a transfer hook is the chosen exposure mechanism and the integration cost is measured.

**Must close by:** V2 planning. **Owner:** protocol.

---

## D15. Does MEEMS launch on an EVM chain?

**Context:** Uniswap v4 hooks can enforce expiry and the liquidity lock inside the pool. Full analysis in [`09-evm-v4-hook.md`](09-evm-v4-hook.md).

**Options:**

- **A. Stay Solana-only on Meteora DAMM v2.**
- **B. BNB Chain first, then Robinhood Chain, with one v4 hook.**
- **C. Base first.** More total volume, less of it on v4.

**Recommendation:** B, on testnet only until the hook is audited.

**Must close by:** before any EVM contract work. **Owner:** protocol + product.

**Paused (2026-12-16):** EVM work waits until after the Solana launch.

**Changed (2026-12-18, product owner):** drop the v4 hook and build a plain launch factory instead, then deploy it.

What a factory without a hook means, so nothing claims more than it does:

- One call makes a fixed-supply token, opens a full-range pool on an existing exchange (Uniswap v2 or v3 style) with the creator's quote, and sends the LP position to a lock it can never leave. No custom curve or AMM (AGENTS.md rule 3).
- Expiry is no longer enforced by the pool. As on Solana V0 it becomes `SERVER_MANAGED`: MEEMS stops trading the coin here at zero; the pool stays open elsewhere.
- Fees: the MEEMS buy fee is added by our app, as on Solana, and the locked position's trading fees are claimable by the creator.

**Still open before deploying:** which chain first (BNB, Base or Robinhood Chain), which exchange there, testnet or mainnet, and an audit before mainnet. Deploying needs a funded deployer key held by the product owner; MEEMS servers hold none.

---

## D16. Bonding curve, locked liquidity, restream and $MEEMS

**Decision (2026-12-16, product owner):** adopt [`10-launchpad.md`](10-launchpad.md). It replaces D2 for curve launches, the DAMM-only rule and the no-protocol-token rule.

**Still open:** automated survival payouts, $MEEMS treasury purchases (off), and permanent media storage (D8; the Worker stores media for now).

## D17. Death means trading closes in MEEMS

**Decision (2026-12-16, product owner):** the core idea is that a meemcoin dies and nobody can trade it after its death time. On Solana we cannot delete a graduated pool or stop a token moving on-chain, so the rule is enforced as **MEEMS policy**: at zero MEEMS stops building, routing and listing trades for that coin, the app shows it as dead, and restream is the only way back.

**Consequences:**

- Copy says "trading closes at zero". It never says the chain forbids trading, and never uses architecture words (`/trust` is the one place that states the facts plainly: this is server-managed policy and the token still exists on Solana).
- Locked liquidity from [`10-launchpad.md`](10-launchpad.md) stays. It is why buyers are not trapped, and it is not marketed.
- A real on-chain kill needs a venue that supports it (the paused EVM hook, D15). Revisit after the $MEEMS launch.

**Still open:** a TLA+ transition for "run ends, trading closes, restream reopens" (`MEEMS.tla` has no counterpart yet).

## D18. Launching against USDC and other tokens

**Asked for (2026-12-17, product owner):** let a creator launch against USDC and as many other tokens as possible, not only SOL.

**Decided (2026-12-17, product owner):** the creator picks the pair at launch. Until the work below is done the launch form shows SOL as the only live pair and marks the rest as Soon. Paying for a first buy with USDC is separate and already works, by swapping to SOL first.

**What the curve allows:** any standard SPL token with 6 to 9 decimals and no transfer fee. Each quote token needs its own pair of curve configs (quick and standard), with graduation set in that token.

**What has to change, because every amount is in lamports today:**

- `launch.ts`, `curve.ts`, `swap.ts`: the quote mint, and the MEEMS fee as a token transfer instead of a SOL transfer.
- `chain.ts`: read the fee and the trade from token balances. The identity stays `fee = creator part + vault part`, checked per quote token.
- `store.ts`: each coin's pot, trades and payouts stay in its own quote token and are never added to another's. Boards compare people in US dollars at the time of the trade.
- The vault holds and pays out one token account per quote.
- Every screen that prints SOL.

**Options:**

- **A. SOL and USDC first,** then a short reviewed list. One pot per coin, in that coin's own token.
- **B. Any token on day one.** A thin quote token can be moved by one person, who then also moves the pot's value and the clock's winners.
- **C. SOL pairs only, and pay with any token,** swapped to SOL on the way in. Needs the Jupiter key.

**Recommendation:** A, right after the first real SOL launch proves the live path.

**Must close by:** before the first non-SOL launch. **Owner:** product + protocol.

## D19. Should selling late pay the people who stay?

**Context:** in [`13-thesis-test.md`](13-thesis-test.md) the survival pot is worth about 13% of what holders give up by staying (2% to 287% depending on how many watch the clock), so most watching holders sell before zero.

**Options:**

- **A. Keep it as it is.** No fee on selling, and a pot that is a bonus, not a reason to stay.
- **B. Selling in the last quarter of a run pays 10% into that coin's pot.** MEEMS and the creator take none of it.
- **C. B for new launches only, as a switch the creator sets,** shown on the coin before anybody buys.

**Recommendation:** A for the first real launches, then decide with their numbers. B helps stayers but leaves fewer buyers ahead overall, and it would end the "we don't charge you to sell" promise. If B is chosen, the identity to keep: `pot = survival part of buy fees + late seller fees`, and `payouts + dust = pot`.

**Must close by:** after the first ten real runs end. **Owner:** product.

## D20. Paying live holders, and in which token

**Asked for (2026-12-18, product owner):** let a creator send part of their fee split to holders while the clock runs, and let them pick the token those holders are paid in.

**Today:** the creator splits their part of the MEEMS fee between themselves and the survival pot (`buyFeeSplit`). The pot is paid once, at zero, in the coin's quote asset, from fees actually collected. "Live holders" and "Leveraged position" show as Soon on the fee flow.

**What live holder payouts need:**

- A payout schedule (every hour? every day?) and a snapshot rule. Holding time is already tracked per wallet in `positions`, so shares could use the same exposure weighting as the pot.
- A new bucket in `FeeSplitBps` and a transition in `MEEMS.tla` with its invariant: `creator + survival + live holders + treasury = fee`, and every live payout taken from fees already collected in that window, never borrowed against later ones.
- Vault payouts many times per run instead of once, each signed by the multisig. In V0 that is operator work and gas on every round.

**Choosing the payout token:**

- **A. The quote asset only (SOL, later USDC).** No swaps, matches the rule in AGENTS.md that rewards are paid in the quote asset from fees collected.
- **B. The coin itself.** MEEMS would buy the coin with the fees and send it out. That is a buyback: it moves the price, can be front-run, and needs a swap route and slippage rules. It also starts to look like a price promise.
- **C. Any token the creator names.** Every round swaps through Jupiter into that token. Thin tokens can be moved by one person, and a failed swap leaves a payout half done.

**Never:** paying in $MEEMS (AGENTS.md rule 4).

**Recommendation:** live holder payouts in the quote asset only (A), paid daily on runs of a day or longer, after D19 has data from the first ten runs. B and C change the trust level and need their own review.

**Must close by:** before "Live holders" stops showing Soon. **Owner:** product + protocol.

## D21. Ending trading everywhere at zero, not only on MEEMS

**Asked for (2026-12-18, product owner):** at zero the coin must stop trading for good, on every venue, not only in our app. EVM first, on Base Sepolia.

**EVM, built (`contracts/src/launch/`):** `ExpiringToken` refuses every transfer from `expiresAt` on, except into the launcher that holds the locked position. Swaps on any pool need a transfer, so trading ends everywhere; balances stay readable. `MeemsLauncher` makes the token and a hookless Uniswap v4 pool holding the whole supply one-sided, with no way to remove the position. Fees earned before zero can still be collected after it. Identity, tested by fuzzing: `feesCollected = creator + treasury + survival`, dust to the pot. 12 tests, both pair orders. Not audited, not broadcast.

**Solana, explored 2026-12-18 (from Meteora's source, not yet run):**

- The curve launches Token-2022 coins whose transfer hook is any program a config names. The hook authority is the curve's own pool authority. Swaps and fee claims pass the hook's extra accounts, so our hook needs the standard `Execute` instruction and its own extra-account list, set up by us at launch.
- A hook that rejects every transfer after the run's end therefore stops the coin on every venue while it is on its curve.
- **Graduation removes it.** The locked pool (DAMM v2) refuses mints with an active hook unless Meteora issues a token badge, and the curve's notes say the hook must be revoked before migrating, by an operator permission Meteora grants. A coin that graduates before zero can no longer be stopped this way.
- To build the hook: Solana's platform tools (`cargo-build-sbf`) must be installed here. Rust is already installed. It can then be tested against the real curve program on the local chain.

**Proved 2026-12-18 on a local chain running Meteora's mainnet programs** (`programs/expiry-hook`, `apps/web/demo/hook-proof.ts`, built and run on the remote dev machine):

- A curve config naming our hook, and a launch that sets the end time in the same transaction: both accepted.
- Before zero: buy, sell and a wallet-to-wallet send all go through, with the hook running on each.
- After zero: buy, sell and wallet send are all refused with the hook's `Expired` error (`0x4d450001`). The coin cannot move on any venue. Balances stay readable.
- Graduation to DAMM v2 goes through, and it sets the mint's hook program and authority to none. After that the coin moves after zero. So the stop holds only for coins that reach zero on their curve.

**Options for Solana:** (A) hook only, and say plainly that graduated coins keep trading; (B) ask Meteora for a token badge so the hook survives graduation; (C) graduation thresholds high enough that most runs end on the curve.

**A token badge does not help (checked 2026-12-19 against Meteora's source, dynamic-bonding-curve and damm-v2 at 2026-12-17):** DBC revokes a mint's hook program and its authority in the swap that completes the curve (`process_swap.rs` calls `revoke_transfer_hook_and_authority`), with no badge or config check. DAMM v2 only accepts hooked mints with a per-mint badge that only Meteora can issue, and its swaps call plain `transfer_checked` without the hook's extra accounts, so a hooked pool could not trade anyway. With DBC to DAMM v2 the hook works only on the curve. Keeping it after graduation needs a different venue (our own pool program), which AGENTS.md rule 3 forbids today. Option B is dropped.

**Decided (2026-12-18, product owner):** C. Launches default to the highest graduation bar (85 SOL today), so most runs end on their curve where the hook stops the coin. Graduated coins keep trading after zero and the launch screen must say so. B stays open for later.

**Cost to deploy the hook (mainnet rent, read 2026-12-18):** the program is 79,168 bytes, so its account needs about 0.204 SOL rent, or about 0.408 SOL with room to grow for upgrades. Rent is held, not spent, and comes back if the program is closed. Each launch adds two small accounts, about 0.0008 SOL. Not deployed: deploying needs a funded key held by the product owner, and an audit first.

**What changes in what we say:** "trading ends at zero" becomes enforced by the token on these launches. We still never say the token is destroyed (AGENTS.md rule 2): it exists, frozen. Holders who did not sell before zero cannot sell after it, anywhere. The launch screen must say that before anyone buys.

**Status (2026-12-18):** the hook is not wired into launch code, not audited and not deployed. First launches go without it: trading closes in MEEMS at zero, the token can still trade elsewhere, and `/trust` says so. The 200 SOL default bar stays.

**Wired (2026-12-19 to 2026-12-22):** the program is rewritten in Pinocchio (10,920 bytes, built on the remote dev machine) and no longer needs a MEEMS key to co-sign launches: whoever launches writes the stop time once, in the launch transaction, and the server refuses to list a coin whose stop time is not its run's end (within 5 minutes). With `MEEMS_HOOK_PROGRAM` and `MEEMS_DBC_HOOK` set, every launch uses one Token-2022 200 SOL config naming the hook: pool, stop time and first buy in one transaction; swaps carry the hook's accounts; a hooked coin's run ends exactly at its stop time; hooked coins cannot be restreamed. `bun scripts/go-live.ts hook` creates and verifies that config and sets both variables. `apps/web/demo/hook-proof.ts` runs all of it, through our own launch code, on Meteora's mainnet programs in a local chain: trading before zero, every transfer refused after it, the hook gone after graduation. Not audited, not deployed.

**Cost now (read 2026-12-22, SOL at $57.30):** after the audit fixes the program is 13,264 bytes: rent about 0.035 SOL (about $2), or about 0.069 SOL (about $4) with room to upgrade. The hooked settings account is under 0.01 SOL. Transaction fees for the deploy are a few thousandths of a SOL. Each launch pays about 0.0008 SOL (about $0.05) for the hook's two accounts. Rent comes back if the accounts are closed.

**2026-12-29:** a launch in flight could have its stop time written first by a stranger, so `SetExpiry` now needs the mint's signature. The program is 13,280 bytes. The proof run passes, and the deploy was rehearsed on a local test chain.

**Audit (2026-12-22):** our own review and the pack for an outside firm are in [`audit/expiry-hook.md`](audit/expiry-hook.md). Two medium findings fixed (launch griefing by pre-funding the hook's addresses; device clock skew), one low fixed, both proven in `hook-proof.ts`. **Upgrade key (decided 2026-12-22):** the treasury key (D22) deploys the hook and holds its upgrade key for a window: until the outside audit's fixes are deployed, and at most 30 days after the first deploy. Then `solana program set-upgrade-authority <id> --final` makes it final, and nobody, MEEMS included, can change it again. `go-live.ts hook` refuses any other upgrade key and prints the lock command. While the window is open, `/trust` must say that MEEMS can still change the hook, and the date it locks.

**Must close by:** before Solana launches use it, and before any EVM mainnet deploy (audit). **Owner:** protocol + product.

**Deployed 2026-12-29:** program `CSC2daNvYHbLNRw1oH3HuRyWq8rZU7MzKHiNPXSBRb41`, byte for byte the reviewed build, upgrade key held by the treasury. It must be made final by **2027-01-28**. The outside audit has not been done. **Switched on for new launches 2026-12-29** (hooked settings `G1niSBgP2wBHR1XMY9DuUV9u24xqJe8kL4fUzWXYbwc6`), after the app's launch, trade and fee claim paths were run against a local copy of mainnet. That run found that fee claims on hooked coins need Meteora's second claim call; fixed.

## D22. Who holds the treasury

**Asked for (2026-12-18, product owner):** no Squads unless it can be set up without the owner; route fees simply and run the treasury from the server.

**Constraint:** AGENTS.md rule 8 puts signing keys in KMS, HSM or MPC custody. A key in a Worker secret or a file is not that.

**Options:**

- **A. Route fees straight to their owners where the chain allows.** Creator shares already go to creators on chain; the MEEMS share can be claimed straight to a treasury wallet. Only survival pots need holding.
- **B. A server-run hot wallet for pots, in a managed KMS** (for example a cloud KMS key the Worker asks to sign). Simple to run, one key to lose.
- **C. Squads.** Setting it up needs keys held by people and SOL to create it, so it cannot be done without the owner.

**Recommendation:** A for fees plus B for pots, with a per-payout cap and a daily limit.

**Decided (2026-12-18, product owner):** one plain Solana key on the operator's machine is the treasury. It receives MEEMS fees, holds survival pots and signs payouts. Accepted risk: that machine or its backup leaking loses every collected fee and unpaid pot. This departs from AGENTS.md rule 8 for the treasury only. Mitigations: offline backup, prompt payouts, `/trust` discloses it. Revisit (multisig or KMS) once volume makes the held balance material.

**2026-12-29:** the treasury was replaced with `CcsEbxE577WQjvNvqmKtsjf5Sfkco64gR6apcL499Yhe` and new curve settings were made for it. The earlier wallet, `BqyJoyWPe7vCuEhWUDkVWhZbvsxXCUjt29iXYkBdQvXN`, and fees from coins launched before the switch stay with whoever holds its key.

## D23. A burn route: burn a meemcoin for a badge

**Asked for (2026-12-18, product owner):** let holders burn a coin for badges, with a chance at rewards too. Graduation bar raised to 200 SOL (HIGH tier, now the default).

**Fits the hook:** a Token-2022 burn is not a transfer, so the expiry hook does not block it. After zero, a frozen bag can still be burned, and the burn is a public, checkable record for a badge.

**Badges:** fine to build. A badge per burn, tiered by share of supply burned, shown on the profile.

**"A chance for rewards":** paying to enter (burning something of value) for a random prize is a lottery in UK law and needs a licence. Not built that way.

**Options for rewards:** (A) none, badges only; (B) rewards in proportion to what each wallet burned, paid in the quote asset from fees collected, no randomness; (C) a licensed or free-entry draw.

**Recommendation:** A first, then B with its own accounting identity (`burn rewards paid + left = burn reward pot`) and a TLA+ transition.

**Owner:** product + legal.

**Built (2026-12-19): option A, badges only.** A holder burns 1%, 10% or all of their bag from the coin page; their wallet signs a plain `burnChecked`. `POST /api/burns` reads the confirmed transaction, accepts only a burn signed by the fee payer, of one MEEMS coin, and records it once per signature. The share is of the supply just before the burn (`burned / (supply after + burned)`, integer basis points). One badge per coin on the profile, burns of the same coin added up: Ash for any burn, Spark from 0.01%, Flame from 0.1%, Blaze from 1%. No money moves and nothing is paid out, so no TLA+ transition is needed; option B would need one.


## D24. Pool swaps count for the pot and for hold-time

**Decided (2026-12-19, product owner):** a coin launched here trades on its Meteora curve from any app, and the curve charges its exchange fee on every swap. The treasury's part of that fee is collected whether or not the swap went through MEEMS. So swaps read from the coin's own pool on Solana join the MEEMS ledger: they count towards each wallet's hold-time, and the survival share of their exchange fee is added to the run's pot. They carry no MEEMS fee, so they pay the creator nothing through MEEMS (the creator's exchange-fee share is paid by the curve directly).

**Accounting identity:** `pot(run) = sum over the run's ledger trades of survivalLamports`, where a pool swap's `survivalLamports = splitCurveTrade(gross).survivalPart`, the survival share of fees the curve actually collected, and a MEEMS trade adds its MEEMS-fee survival share on top. Nothing is credited that the curve did not collect.

**Formal model:** `MEEMS.tla` models a trade as one transition that adds a non-negative survival amount to the open run's pot; where the trade was made is not modelled, so no new transition or invariant is needed. TLC was not re-run (no Java on this machine).

**Not covered:** swaps after graduation happen in DAMM v2, whose fees the treasury also collects from the locked position; indexing those is follow-up work.

## D25. Only holders to zero are paid from the pot

**Decided (2026-12-29, product owner).** A wallet is paid only if it is a Survivor: it has held a qualifying position without a break from at least halfway through the run up to zero. This replaces paying every wallet with balance-time, which also paid wallets that had sold.

**Weight.** The balance-time of the tokens still held. A sale removes the same share of the balance-time earned so far (`kept = floor(kept * after / before)`), so selling most of a bag just before zero keeps only the remainder's history. A full exit, or a drop below the qualifying floor, resets it to zero.

**Accounting identity:** `sum(payouts) + remainder = pot`, unchanged. When nobody holds to zero the whole pot is the remainder: it is recorded on the run and stays in the treasury wallet. Rolling it into a later pot is not built.

**Unchanged.** King is still the most balance-time in the run, and is a title only. Runs already settled keep their payouts.

**Formal model:** `MEEMS.tla` constrains how much is allocated and claimed (`RewardSolvency`, `NoDoubleClaim`), not which wallets qualify, so no transition or invariant changes.

