# 06 — Roadmap and gates

**Status:** Draft for review · **Applies to:** all versions

The sequence is deliberately conservative. Each phase buys evidence for the next. Do not build V1 because the specification is interesting; build it because V0 produced the numbers.

## Phase 0 — Specification (current)

**Deliverables**

- product thesis, lifecycle, reward and security specifications
- onchain account/instruction design with a verified DAMM boundary
- V0 operational design, data model and runbook
- design system and engineering rules
- executable TLA+ model with passing safety and liveness checks
- economic simulation plan

**Exit gates**

- [ ] Every open decision in `docs/08-open-decisions.md` is closed or explicitly deferred
- [ ] DAMM v2 integration questions answered against a pinned version
- [ ] Legal review scoped (not necessarily completed) for fee and settlement design
- [ ] Reward observation strategy chosen
- [ ] TLA+ model reviewed by someone who did not write it
- [ ] Design system reviewed against a real market page wireframe

## Phase 1 — Economic simulator

**Goal:** test whether the mechanism creates retention or mercenary capital.

Build a standalone simulator, not the product.

- 1,000+ markets across duration, liquidity, volatility and concentration scenarios
- four reward scenarios (A–D)
- outputs: holding duration, retention, creator revenue, slippage, reward concentration, settlement failure probability, positive participant economics
- publish assumptions and negative results

**Exit gates**

- [ ] Reward-adjusted retention differs materially from the no-reward control, or the mechanism is redesigned
- [ ] Wash trading does not dominate the reward distribution under plausible assumptions
- [ ] Fee split produces acceptable creator and participant economics across tiers
- [ ] Minimum liquidity per tier is calibrated
- [ ] The 365-day market is either justified or dropped from the near-term roadmap

## Phase 2 — V0 testnet

**Goal:** operate the full lifecycle on devnet/testnet with real infrastructure.

- Next.js market surfaces, Elysia control plane, PostgreSQL, indexer
- separate signing authorities and policy checks
- fixed expiry only, 10-minute minimum, SOL or USDC quote
- standard SPL Token, fixed supply, revoked mint authority
- one designated position per market
- public settlement reports

**Exit gates**

- [ ] 50 consecutive settlement rehearsals without manual repair
- [ ] Reconciliation finds zero unresolved mismatch
- [ ] Expiry executes within the published SLA under injected RPC failures
- [ ] No secret in logs or repository
- [ ] Accessibility and design-system review passed
- [ ] Incident tabletop completed

## Phase 3 — V0 mainnet

**Goal:** demand and retention evidence with a hard cap on risk.

- cap total value at risk per market and in aggregate
- publish `SERVER_MANAGED` on every surface
- daily reconciliation and weekly settlement audit
- creator allowlist or application review to control spam and content risk
- no 365-day markets, no randomized expiry, no last-holder bonus

**Exit gates**

- [ ] 100 markets and 1,000 unique traders
- [ ] ≥ 99.5% settlement success without manual intervention
- [ ] Retention and wash-trading metrics measured against control
- [ ] Legal review accepts the operated model in target jurisdictions
- [ ] Unit economics cover operations, audits and moderation
- [ ] Decision to proceed to V1 is written and justified

## Phase 4 — V1 lifecycle controller

**Goal:** move expiry, LP custody and claims onchain.

- Anchor program, audited
- PDA-owned position, permissionless expiry, fixed destinations
- rewards via a committed Merkle root with a challenge window
- onchain claim receipts
- upgrade authority under multisig + timelock

**Exit gates**

- [ ] External audit closed with no critical/high findings
- [ ] Integration tests cover every DAMM CPI and failure path
- [ ] Reward root challenge process exercised
- [ ] Migration from V0 markets is defined, or V0 markets are allowed to settle independently
- [ ] Incident response updated for onchain halt and upgrade

## Phase 5 — V2 protocol settlement

**Goal:** make the lifecycle and accounting independently verifiable.

Candidates, not commitments:

- onchain or streaming reward accounting (program-owned routing or a safe hook)
- verifiable randomized expiry with onchain proof
- permissionless settlement with bonds
- multiple markets and cross-market reputation
- decentralised attestation or governance
- external API for third-party market creation

V2 is a direction. It is not promised, and it should not be used to market V0.

## Explicitly not on the roadmap

- a custom AMM or bonding curve
- a speculative protocol token
- a 1-minute market in the first release
- a 365-day guaranteed market in V0
- token destruction claims
- guaranteed exit liquidity
- a general-purpose fundraising product
- a custodial trading balance

## Decision points

| Decision | Phase | Owner |
| --- | --- | --- |
| Reward observation strategy | 0 → 1 | protocol |
| LP principal ownership | 0 | product + legal |
| Fee source and split | 1 | economics |
| Next.js Workers adapter | 2 | engineering |
| Control-plane hosting | 2 | engineering |
| Randomness provider | 4 | protocol |
| Upgrade authority model | 4 | governance |
