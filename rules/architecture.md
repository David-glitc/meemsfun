# Architecture rules

Normative. A change that violates these rules is rejected even if it works.

## 1. Source of truth

The order of authority is:

1. `docs/formal/MEEMS.tla` for lifecycle and accounting transitions.
2. `docs/01-market-lifecycle.md`, `docs/02-reward-mechanism.md`, `docs/03-protocol-architecture.md` for protocol semantics.
3. `rules/` for engineering constraints.
4. `docs/08-open-decisions.md` and decision records for choices not yet closed.
5. Code.

If code and specification disagree, the code is wrong until the specification is deliberately changed and re-verified.

## 2. Trust boundaries are explicit

Every component declares which trust level it implements: `SERVER_MANAGED`, `ONCHAIN_ENFORCED` or `PROTOCOL_SETTLED`. A component may not claim a stronger guarantee than its enforcement mechanism provides.

- V0 custody is server-managed. Disclose it on every market.
- V1 may enforce expiry and LP custody onchain. It still cannot stop direct AMM trading while liquidity exists.
- No document may describe expiry as token destruction.
- No document may promise that holders can exit at expiry.

## 3. Runtime boundaries

| Runtime | Allowed | Forbidden |
| --- | --- | --- |
| `workerd` (Workers) | Web APIs, `fetch`, R2/KV/D1/Queues bindings, Hyperdrive | `node:*` APIs, Bun APIs, long-lived timers, filesystem |
| Bun (control plane) | Bun APIs, PostgreSQL, KMS/HSM clients, long-running workers | Request-scoped assumptions, unbounded memory queues |
| Shared packages | Pure TypeScript, validation schemas, types | Runtime-specific globals, secrets, I/O |

Shared code must compile for both runtimes. Runtime-specific code lives behind a narrow interface and is injected at the edge.

## 4. Target layout

No app is scaffolded yet. When implementation starts, use this shape:

```
apps/web/          Next.js App Router, UI and BFF routes
apps/api/          ElysiaJS control plane: launch, indexer, expiry, settlement
apps/worker/       Durable jobs, reconciliation, chain observer
packages/protocol/ Pure lifecycle types, states, invariants, fee math
packages/db/       Schema, migrations, repositories
packages/config/   Environment parsing and validated configuration
packages/testing/  Fixtures, local-validator harnesses, property generators
```

Rules:

- `apps/*` may depend on `packages/*`. Packages never depend on apps.
- `packages/protocol` has no I/O and no framework imports.
- No cross-app imports. Share through a package.
- One owner per table. A table is written by one app; others read through a repository or API.

## 5. No custom market infrastructure

- Do not implement an AMM or bonding curve.
- Use Meteora DAMM v2 for liquidity.
- Do not introduce Token-2022 transfer hooks in V1. Standard SPL Token first.
- Do not build a custom token program.
- Do not build a general-purpose chain indexer. Use an existing provider unless a measured gap requires otherwise.

The intellectual property is the lifecycle controller, reward accounting, settlement and market-discovery experience.

## 6. Dependency policy

A new dependency requires all of the following in the pull request:

1. The problem it solves that the standard library or an existing dependency cannot.
2. Bundle or runtime cost, measured or bounded.
3. Maintenance signal: release cadence, open security issues, licence.
4. A removal path if it is abandoned.

Banned by default: utility frameworks (`lodash`), date libraries (`moment`), HTTP clients (`axios`), global state containers (`redux`), CSS-in-JS runtimes, component libraries that override the design system, and ORMs that hide SQL accounting.

## 7. Money and state

- Token amounts are integer base units, represented as `bigint` at boundaries and `NUMERIC(40,0)` in PostgreSQL.
- Fees, rewards, exposure and liabilities use integer arithmetic with an explicit scale.
- Floating point is forbidden for any value that can become money.
- Rounding dust has a named destination. For rewards, it is the treasury.
- Every mutation of a financial aggregate is idempotent or carries a unique operation key.

## 8. Lifecycle authority

- A market has exactly one lifecycle state.
- State transitions are explicit and guarded, never inferred from a timestamp in the UI.
- Expiry is a committed timestamp. A scheduler may *attempt* execution; it does not define expiry.
- Settlement must be retryable and idempotent.
- `HALTED` requires a documented recovery path before it can be exposed to users. The current TLA+ model treats it as fail-stop.

## 9. Upgrade and emergency authority

- Program upgrade authority, if any, is held by a multisig with a timelock.
- Emergency powers are enumerated. They may pause new launches and halt a market; they may not seize user balances or rewrite a committed expiry.
- Every emergency action emits an event and a public incident note.

## 10. Observability

- Every financial operation has a stable operation key and an audit record.
- Logs are structured and never contain secrets, signed transactions or private keys.
- Reconciliation compares database state to chain state; it does not assume a timed-out RPC call failed.
- Alerts exist for: expiry not executed, settlement stuck, fee mismatch, reward insolvency, signer policy rejection and indexer lag.
