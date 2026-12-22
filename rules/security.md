# Security rules

Normative. Security work is not a phase; it is a condition of every change.

## 1. Threat model is part of the change

Any change that touches custody, signing, expiry, settlement, rewards, pricing or content ingestion updates `docs/05-security.md`. A change that adds a new trust boundary or external dependency adds a threat-model entry.

## 2. Key custody

- Never commit a private key, seed phrase, API token or credential. Never put one in a document, fixture, screenshot or log.
- Use separate authorities: launch, LP custody, fee collection, distribution and treasury. Do not reuse one key for all.
- Production signing uses KMS, HSM or MPC. A raw hot wallet is not acceptable for production funds.
- The signer interface is abstracted so a development keypair can be replaced without changing callers.
- Payout authority is capped and destination-allowlisted. LP authority cannot be used to pay arbitrary recipients.
- Key rotation and revocation are documented and tested.

## 3. Transaction pipeline

Every outbound transaction passes, in order:

1. **Construction** from a typed intent, not arbitrary caller input.
2. **Simulation** against current chain state.
3. **Policy check**: allowed programs, instruction shapes, mints, destinations, maximum SOL and token amounts, market state, expiry conditions.
4. **Signing** through the isolated authority.
5. **Broadcast** with a durable operation key.
6. **Confirmation** by signature.
7. **Reconciliation** before any retry.

Never sign an opaque transaction supplied by a client. Never retry solely because an RPC call timed out.

## 4. Idempotency and replay

- Every financial operation has a unique idempotency key stored before broadcast.
- Claims use cumulative accounting or a claimed flag; a repeated claim must be a no-op.
- Settlement and expiry execution are safe to call repeatedly.
- Randomness commitments cannot be reused across markets.
- API endpoints that trigger value movement require authentication, authorisation and replay protection.

## 5. Economic safety

- Fees are distributed only after collection. Never pay from an anticipated balance.
- Reward liabilities never exceed the survival reserve plus collected fees.
- Creator and protocol-owned balances are excluded from survival rewards.
- The system detects and flags self-trading, circular funding and wash volume. Detection is not a guarantee; disclose the limitation.
- Minimum liquidity and duration tiers are enforced at launch, not in the UI only.
- A market cannot be activated before its LP custody and expiry commitment are confirmed.

## 6. Data and content

- Validate content type by magic bytes, not file extension.
- Cap upload size, dimensions and decompression ratio. Reject animated formats that exceed frame or byte limits.
- Store originals immutably; compute SHA-256 and a perceptual hash.
- Do not claim provenance from a screenshot. A hash proves integrity, not authorship or ownership.
- Provide reporting, takedown and appeal procedures for impersonation, stolen art and illegal content.
- Never execute or inline untrusted SVG or HTML.

## 7. Infrastructure

- Least-privilege tokens and scoped API keys.
- Secrets in a managed secret store, injected at runtime.
- Separate development, staging and production credentials and databases.
- Rate-limit public endpoints. Bound request bodies and query complexity.
- Dependency and container scanning in CI.
- Backups are encrypted and restore-tested.

## 8. Incident response

Before mainnet, define and rehearse:

- Who can halt a market, and under which enumerated conditions.
- How users are notified.
- How settlement resumes after a failed expiry or a compromised key.
- How funds are recovered or redistributed, with legal review.
- Post-incident disclosure and follow-up actions.

A halt must never become a mechanism for the creator or operator to withdraw liquidity early.

## 9. Disclosure

- Publish a security contact and a disclosure policy.
- Do not publicly describe an unpatched exploit in detail.
- Do not overstate audit coverage. An audit is a point-in-time review, not a guarantee.
