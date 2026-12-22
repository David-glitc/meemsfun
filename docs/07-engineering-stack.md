# 07 — Engineering stack and deployment

**Status:** Draft for review · **Applies to:** V0 implementation

This document fixes the runtime boundaries and the boring choices. It is intentionally narrow: every additional tool must earn its place.

## 1. Topology

```
Browser
  │ HTTPS
  ▼
Cloudflare edge
  ├── WAF, rate limits, cache, Turnstile
  ├── Next.js on Workers        ← UI, RSC, BFF routes
  └── ElysiaJS on Bun           ← control plane (container)
        ├── PostgreSQL          ← markets, ledger, jobs
        ├── Solana RPC/WS       ← chain observer, signing
        ├── Meteora SDK         ← pool/position operations
        └── object storage      ← meme media
```

Two runtimes, one contract:

- **`workerd`** serves the product. It is request-scoped and must not hold long-lived state.
- **Bun** runs the control plane: indexer, scheduler, settlement, reconciliation, signing orchestration.

Shared packages contain only pure TypeScript and schemas. They must compile for both runtimes.

## 2. Next.js on Workers

**Decision:** Next.js App Router, deployed to Cloudflare Workers. Use a Workers-native build adapter; do not run a Node server.

| Option | Status | Notes |
| --- | --- | --- |
| vinext (Vite-based) | Primary, pending Phase 2 spike | Native Workers output, fast builds; verify App Router coverage for the routes we need |
| OpenNext Cloudflare | Fallback | Mature adapter; more build machinery; verify streaming and caching behaviour |

The spike must prove, on a throwaway branch:

- App Router layouts, server components, route handlers and streaming
- `next/font` self-hosting Onest
- image optimisation or an explicit alternative
- TanStack Query hydration through a client boundary
- environment and secret binding through Wrangler
- build size and cold-start behaviour within budget

Do not mix adapters. Pick one and record the result in `docs/08-open-decisions.md`.

### Rules

- No `node:*` imports in Workers code.
- No filesystem, no long-lived timers, no in-memory caches that assume a single isolate.
- Bindings (KV, R2, Queues, Hyperdrive) are injected, not imported as globals.
- `export const runtime = "edge"` is implicit; do not add Node runtime exports.
- Route handlers stay thin: validate, authorise, call a service, return.

## 3. ElysiaJS on Bun

Elysia is the control-plane HTTP and job framework. It is not a Worker framework.

**Why not put the control plane on Workers?**

- the indexer and scheduler are long-running and stateful
- settlement orchestration needs retries, backoff and a durable job loop
- KMS/HSM clients and database pools fit a container better
- Workers request limits make multi-step signing awkward

**Deployment:** a Cloudflare Container (configured through Wrangler) or an equivalent container host. If the team insists on Workers-only, Elysia can serve stateless routes through its WinterCG adapter, but the workers stay on Queues/Cron and the signing pipeline must be redesigned. That is a separate decision.

### Rules

- Routers are composed from feature modules: `launch`, `markets`, `fees`, `rewards`, `settlement`, `admin`.
- Every route has a schema for params, query and body. Validate at the boundary.
- Authorisation is explicit. A wallet signature authenticates; a role check authorises.
- Long operations return a job id, not an open request.
- Jobs are durable and idempotent. A process restart must not lose a settlement.
- No business logic in route handlers; call a service.

## 4. TanStack Query

TanStack Query owns server state in client components. It does not own form state, UI state or the clock.

### Query keys

```ts
["markets", { state, cursor }]
["market", mint]
["market", mint, "activity", { cursor }]
["market", mint, "rewards", wallet]
["wallet", address, "positions"]
```

- Prefix keys so invalidation is narrow.
- Query functions are named async functions, not inline closures.
- `staleTime` is explicit per resource.
- Mutations invalidate the smallest affected prefix.
- Do not poll faster than the data changes.
- Do not copy query data into `useState`.

### Server rendering

- Prefetch on the server when it removes a waterfall.
- Hydrate with `HydrationBoundary`.
- Render the absolute expiry and state on the server; enhance to a live clock after hydration.
- Never render a countdown as the only representation of expiry; screen readers and no-JS users need the timestamp.

### Clock

Use one shared `useSyncExternalStore` clock. Do not create an interval per component. Do not store remaining seconds in state.

## 5. Data

- PostgreSQL is the application source of truth; Solana is the source of truth for executed transactions.
- Integer base units. `NUMERIC(40,0)` for amounts, `NUMERIC(60,0)` for exposure.
- Migrations are SQL files, reviewed and forward-only. Every migration has a rollback note.
- Use a thin typed query layer. Raw SQL is allowed and preferred for accounting queries. Do not let an ORM hide a financial join.
- Transactions for multi-row financial writes. Serializable isolation where contention is real.
- No Redis until a measured need. Add it for rate limiting or hot reads only with a removal path.

### Suggested access

- `postgres` driver + explicit SQL for the ledger and reconciliation.
- A typed query builder may be used for CRUD if it stays thin.
- Generate types from the schema in CI; no hand-written drift.

## 6. Configuration and secrets

- Parse environment variables once at startup into a typed config object. Fail closed on missing values.
- Never read `process.env` in domain code.
- Workers secrets via `wrangler secret put`. Container secrets via the platform secret store.
- Separate development, staging and production values. Never reuse a production key locally.
- No `.env` file in git. Commit `.env.example` with names only.

## 7. Deployments

Wrangler is the deployment tool for Workers and Workers-adjacent resources.

```bash
# web
bunx wrangler deploy --env staging
bunx wrangler deploy --env production

# local
bunx wrangler dev
```

Requirements:

- One Wrangler config per app, with explicit `name`, `main`, `compatibility_date` and bindings.
- Pin the compatibility date. Upgrade deliberately, with a test run.
- Preview deployments for every pull request.
- Production deploys are manual and require a green `bun run ci`.
- Database migrations run as a separate, observable step; never on worker boot.
- Rollback is a deploy of the previous artefact plus a documented data plan.

## 8. Observability

- Structured JSON logs with `request_id`, `market_id`, `operation_key` and `state`.
- Never log secrets, signed transactions or full wallet signatures.
- Workers Logs and a Tail Worker sink for the edge; OpenTelemetry for Bun.
- Error tracking is optional and must be sampled; do not send PII or keys.
- Metrics that matter:
  - expiry lag (`now - expires_at` for live markets)
  - settlement duration and failure count
  - reconciliation mismatches
  - signer policy rejections
  - indexer lag and reorg count
  - claim failures and reward solvency
- Dashboards are built from these metrics, not from vanity volume charts.

## 9. Testing and CI

| Layer | Tool |
| --- | --- |
| Unit and property | Vitest + fast-check |
| Component | Testing Library |
| End-to-end | Playwright |
| Onchain | LiteSVM or Mollusk + local validator |
| Formal | TLA+ / TLC |
| Lint and format | Biome |
| Types | `tsc --noEmit` |

There is no hosted CI. `bun run ci` (`scripts/ci.sh`) is the gate, run locally
before every push:

1. `bun install --frozen-lockfile`
2. `bun run check` (Biome + TypeScript)
3. unit and property tests
4. build the web app for Workers
5. TLA+ safety and liveness (skipped with a warning when no JDK is present)
6. integration tests on a local validator for protocol changes

Later steps are added to `scripts/ci.sh` as the code they gate appears. A pipeline
that silently cannot start is worse than no pipeline; the script either runs or
says what is missing.

## 10. Dependency budget

| Need | Choice | Why not the alternative |
| --- | --- | --- |
| UI | React via Next.js | No second framework |
| Server state | TanStack Query | No global store |
| Validation | One schema library at boundaries | Do not hand-roll parsers |
| Database | `postgres` + SQL; thin typed layer | No heavy ORM hiding accounting |
| Lint/format | Biome | One binary, no ESLint/Prettier stack |
| Tests | Vitest + Playwright | Standard, fast |
| Dates | `Intl` and integer seconds | No moment/dayjs |
| Utilities | Standard library | No lodash |
| HTTP client | `fetch` | No axios |
| Styling | CSS variables + the design tokens | No CSS-in-JS runtime |

A new dependency needs a reason, a cost estimate and a removal path. "It is convenient" is not a reason.

## 11. Repository shape

```
apps/web
apps/api
apps/worker
packages/protocol
packages/db
packages/config
packages/testing
docs
rules
design
```

No app imports another app. No package imports an app. `packages/protocol` has no I/O.

## 12. Open decisions

- vinext vs OpenNext, after the Phase 2 spike.
- Cloudflare Containers vs another container host for Elysia.
- Postgres provider and Hyperdrive configuration.
- Whether the edge BFF calls the control plane or reads Postgres through Hyperdrive directly. Default: call the control plane; the edge does not own financial reads.

## Deploying the web app

`apps/web` is a static export served by the Worker in `apps/web/worker.ts`, at `meems.fun`. The deploy token is kept outside the repository.

```bash
env NEXT_PUBLIC_API_URL= bun run build
cd apps/web && bunx wrangler deploy
```

- `NEXT_PUBLIC_API_URL` must be blank until a public control plane exists, or the local address ships to visitors.
- Static files are capped at 25 MiB each. The launch film on the site is a lighter encode of the master.
- Pool data comes from DexScreener in the visitor's browser (`src/lib/meteora-feed.ts`). `/api/pools` is a fallback and often answers 502, because DexScreener rate-limits the addresses Workers share.
- Pools and prices are real. Expiry clocks and survival shares on them are a labelled demo. `/launch` checks a plan and creates nothing on-chain.
