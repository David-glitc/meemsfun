# 05 — Security and failure modes

**Status:** Draft for review · **Applies to:** V0, V1, V2

## 1. Security posture

MEEMS is a financial state machine operated by a small team, on top of an external AMM, with user-generated content. The realistic threats are operational and economic before they are cryptographic.

The protocol must be designed so that:

- a single compromised key cannot drain all markets
- a failed transaction cannot permanently block settlement
- a creator cannot rewrite a committed expiry
- a reward claim cannot be paid twice
- a bad reward root is challengeable before claims open
- a halted market cannot become an early-exit path for the creator

## 2. Trust boundaries

| Boundary | Trusted party | What they can do | Mitigation |
| --- | --- | --- | --- |
| V0 custody | MEEMS LP authority | Withdraw the controlled position early | Segregated HSM/MPC key, policy, public disclosure, monitoring |
| V0 payouts | Distribution signer | Pay the wrong destination or amount | Caps, allowlists, idempotency, reconciliation |
| V1 program | Upgrade authority | Deploy new code | Multisig + timelock, published policy, audit |
| V1 rewards | Attestor | Commit a wrong root | Multisig/bond, challenge window, public methodology |
| AMM | Meteora program | Change fee/position behaviour | Pinned version, integration tests, emergency halt |
| Randomness | Provider/verifier | Bias the expiry | Commit before activation, proof verification, abort on failure |
| Indexer | Provider | Miss or reorder events | Finality handling, backfill, reconciliation, multiple sources |
| Content storage | Arweave/IPFS | Unavailable content | Pinning, integrity hash, multiple gateways |

## 3. Threat model

| Threat | Consequence | Required control | Residual risk |
| --- | --- | --- | --- |
| Creator withdraws liquidity early | Market collapses before expiry | Program/PDA custody in V1; HSM and policy in V0; no creator withdrawal path | V0 operator can still misbehave |
| Creator dumps allocation | Price collapses | Disclosed allocation, vesting if any, concentration limits | Always possible; disclose |
| Reward farming | Artificial holding | Balance-time accounting, creator exclusion, net-contribution checks | Sybil clusters remain |
| Wash trading | Inflated volume and fee recycling | Fee cost, monitoring, caps, no volume-based rewards | Detection is not proof |
| Expiry never executes | Pool remains open | Permissionless crank, public trigger, retries, alerts | Chain/provider outage |
| Fee distribution replay | Double claim | Cumulative ledger, claim receipts, idempotency keys | Key compromise |
| Randomness manipulation | Favourable duration | Commit before activation, verified proof, abort on failure | Provider collusion |
| Duplicate memes | Spam and identity confusion | SHA-256 + perceptual hash, registry, review | Near-duplicates and remixes |
| AMM upgrade | Unexpected integration behaviour | Pinned version, interface tests, emergency halt | Upstream change |
| LP NFT compromise | Premature withdrawal | PDA custody, audited authority, no human signer | Program bug |
| Compromised launch key | Malicious mints/pools | Scoped policy, allowlists, rotation, alerting | Attacker within policy |
| Compromised payout key | Fund drain | Caps, destination allowlist, separate key, daily limit | Loss up to cap |
| RPC timeout misinterpreted | Double spend/duplicate operation | Signature lookup before retry, idempotency keys | Provider inconsistency |
| Indexer fork/reorg | Wrong balances | Finality threshold, checkpointing, backfill | Short reorgs |
| Reward root error | Wrong payouts | Challenge window, independent recomputation, audit | Attestor collusion |
| Insolvent rewards | Unpaid claims | Reserve ≤ collected fees, real-time liability check | Accounting bug |
| Halt abuse | Early exit or frozen funds | Enumerated reasons, multisig, no creator withdrawal, public incident log | Governance capture |
| Frontend phishing | Wallet drain | Domain security, CSP, no arbitrary signing, clear transaction display | User error |
| Malicious upload | XSS, illegal content | Type sniffing, sanitisation, rehosting, reporting/takedown | Moderation lag |
| Stolen artwork | Legal exposure | Report process, provenance honesty, takedown | Cannot verify ownership |
| Secondary pool | "Expiry" misread as token death | Explicit pool-expiry language, archive disclosure | Third-party behaviour |
| Regulatory reclassification | Enforcement | Legal review, no return promises, no securities marketing | Jurisdiction-dependent |

## 4. Economic invariants to monitor

- `collected_fees = creator + survival + treasury + community + outstanding`
- `survival_paid + survival_owed + survival_reserve <= collected_fees`
- `sum(wallet_balances) + pool_inventory = fixed_supply`
- `claimed <= accrued` per wallet
- one claim receipt per `(market, wallet)`
- no market `EXPIRED` with `lp_controlled = true`
- no trade accepted after `expires_at`
- reward root committed once and challenge window elapsed
- creator and treasury addresses absent from reward leaves

Alerts fire on any mismatch, not only on a threshold breach.

## 5. Key management

- Production keys in KMS/HSM or MPC. No raw key in an environment variable.
- One authority per function. The LP authority never pays users; the payout authority never moves the LP.
- Policy engine checks program IDs, instruction layouts, mints, destinations and amount caps.
- Daily and per-transaction limits. Large payouts require a second approver.
- Key access logged and reviewed. Rotation rehearsed quarterly.
- Break-glass procedure requires two operators and a public incident note.

## 6. Content and legal safety

- Hash integrity is not provenance. Never label a screenshot as verified authorship.
- Provide reporting for impersonation, stolen art and illegal content.
- Maintain a takedown log and an appeal path.
- Do not hotlink arbitrary media. Rehost with size and type limits.
- Do not render untrusted SVG or HTML.
- Keep a jurisdiction list and geofencing policy if advised by counsel.

## 7. Audit and assurance

Before V1 mainnet:

- external audit of the Anchor program and its DAMM CPI
- separate review of the reward accounting and Merkle claim path
- economic review of fee splits, liquidity tiers and reward concentration
- operational tabletop: key compromise, failed expiry, AMM upgrade, bad root
- public bug bounty with a defined scope
- incident response plan with named owners and contact paths

An audit is a review, not a guarantee. Publish the scope and the unresolved findings.

## 8. Incident response

1. **Detect.** Alert, user report or reconciliation mismatch.
2. **Contain.** Pause new launches or halt the affected market. Do not halt all claims unless the vulnerability requires it.
3. **Preserve evidence.** Signatures, logs, state snapshots. Never delete logs.
4. **Assess.** Determine whether funds, expiry or reward accounting are affected.
5. **Communicate.** Public status note within a defined SLA; no speculation.
6. **Recover.** Follow the enumerated recovery path; two-person approval for key actions.
7. **Review.** Publish a post-incident report and the resulting rule/spec change.

A halt must not allow the creator or operator to withdraw LP principal early. If the recovery plan requires moving funds, it moves them to a published settlement address under multisig, not to an individual.

## 9. Pre-launch checklist

- [ ] Threat model reviewed for the deployed trust level.
- [ ] Signer policies tested with rejection cases.
- [ ] Expiry and settlement rehearsed on a local validator and devnet.
- [ ] Reconciliation has run against a full market lifecycle.
- [ ] No secret in git history, logs or fixtures.
- [ ] Content reporting and takedown live.
- [ ] Public disclosures match the actual guarantees.
- [ ] Incident contacts and escalation tested.
- [ ] Legal review completed for the target jurisdictions.
