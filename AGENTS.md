# AGENTS.md — MEEMS

This repository is MEEMS, a Solana launchpad for meemcoins: coins made from posts, each with a timed run, a survival pot and a paid restream. The web app and its Worker API are built and deployed; launches are off until the gates in `docs/10-launchpad.md` §10 are met.

## Read order

1. `README.md` — what the project is, what is live, what is not.
2. `docs/11-product.md` and `docs/10-launchpad.md` — the product as built.
3. `docs/08-open-decisions.md` — every decision, especially D16 onward.
4. `docs/13-thesis-test.md` — what the simulation does and does not support.
5. `docs/formal/README.md` and `MEEMS.tla` — the executable state machine.
6. `rules/` — normative engineering rules.
7. `docs/design-system.md` before touching any user-facing surface.

Docs `00`–`07` are the original specification. Where they conflict with `10`, `11` or decisions D16+, the later documents win.

## Non-negotiables

1. **Never describe V0 as trustless.** V0 is `SERVER_MANAGED`. The clock, graveyard, survival payouts and restreams are operated by MEEMS. On curve launches expiry ends the run and leaves the locked liquidity in place (`docs/10-launchpad.md`).
2. **Never claim token destruction or guaranteed exit liquidity.** The claim is that the run expires. Locked liquidity is not a promise about price.
3. **No custom AMM and no custom curve.** Launches use Meteora's Dynamic Bonding Curve and graduate into DAMM v2 with all liquidity permanently locked (`docs/10-launchpad.md`).
4. **Survival rewards are paid in the quote asset from fees actually collected,** never in $MEEMS. $MEEMS is a utility token (`docs/10-launchpad.md` section 8); never imply its price will rise.
5. **Specification before implementation.** Every financial operation maps to a transition and an invariant in `MEEMS.tla` or to a documented open decision.
6. **No `useEffect` for data, derived state or prop sync.** Use server components, TanStack Query, event handlers or `useSyncExternalStore`. Escapes require a comment, a wrapper and a test.
7. **No untyped boundaries.** `any`, `as` casts that silence errors, non-null assertions and unvalidated external data are review failures.
8. **No secrets in the repository, logs, docs or test fixtures.** Signing keys live in KMS/HSM/MPC-backed custody, except the treasury key, which by D22 is one file on the operator's machine outside the repository.
9. **No dependency without a reason and a removal path.** No lodash, moment, axios, Redux, CSS-in-JS runtime or utility framework by default.
10. **Integer money only.** Token amounts are integer base units. No floating point for balances, fees, rewards or prices.

## Stack

- Next.js static export served by a Cloudflare Worker (`apps/web/worker.ts`)
- One Durable Object with SQLite for application state (`apps/web/server/`)
- Meteora DBC and DAMM v2, Jupiter, Privy
- TanStack Query for server state
- TypeScript `strict`, Biome, Bun workspaces
- Wrangler deployments, TLA+/TLC for lifecycle verification

`apps/api` (Elysia) is an earlier prototype and is not deployed.

## Commands

```bash
bun install
bun run check
bun run check:fix
bun test
bun run build
bun run ci
```

Formal checks are documented in `docs/formal/README.md`.

## Specialist agents

Their definitions are kept privately.

| Agent | Use for |
| --- | --- |
| `protocol-architect` | Accounts, PDAs, instructions, DAMM v2 boundary, V0/V1 authority design |
| `formal-spec` | TLA+ transitions, invariants, TLC configs, implementation correspondence |
| `design-system` | Brand, tokens, typography, component and motion rules |
| `frontend-architect` | Next.js/Worker boundaries, TanStack Query, no-effect patterns |
| `spec-reviewer` | Adversarial review of claims, omissions and economic assumptions |
| `security-reviewer` | Threat model, key custody, settlement failure, incident response |

Agents do not silently expand scope. If a task requires an open decision, write the decision down and stop.

## Definition of done

- The change matches the normative documents, or updates them in the same change.
- `bun run ci` passes.
- New protocol transitions or invariants have a TLA+ counterpart and a TLC run.
- Financial changes state the accounting identity they preserve.
- User-facing changes use the design tokens and pass accessibility rules.
- No claim is stronger than the trust level supports.
- The shared-context project note is updated when the work lands.
