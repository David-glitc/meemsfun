# Code quality rules

Normative. "Clean" here means small, explicit, typed and boring — not clever.

## 1. TypeScript

- `strict: true`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `verbatimModuleSyntax`.
- `any` is an error. Use `unknown` at boundaries and narrow with a schema.
- Non-null assertions (`!`) are errors. Prove the value exists or return early.
- `as` is allowed only for genuine representation changes with a comment; never to silence a type error.
- Exported functions have explicit return types.
- Discriminated unions for state. No string enums, no magic lifecycle strings scattered through code.
- `readonly` for data that crosses a boundary.
- Prefer `type` for data, `interface` for extensible contracts. Be consistent within a package.

## 2. Modules and naming

- One concept per file. A file name states the concept: `market-lifecycle.ts`, not `helpers.ts` or `utils.ts`.
- No barrel files (`index.ts` re-export walls). Import from the owning module.
- Named exports only. Default exports are allowed only where Next.js requires them (`page.tsx`, `layout.tsx`, `error.tsx`, route handlers).
- No circular imports.
- Files over 250 lines need a reason. Over 400 lines is a review failure unless generated.
- Functions over 40 lines need a reason. Prefer guard clauses and early returns.
- Booleans read as predicates: `isExpired`, `hasLiquidity`, `canClaim`.
- No abbreviations except domain terms (`lp`, `amm`, `pda`, `tvl`).

## 3. Control flow

- No nested ternaries. Use a named function, a lookup table or an `if`.
- No `else` after a `return`.
- No `switch` fallthrough. Exhaustive checks with `never` for unions.
- No mutation of function parameters.
- No floating promises. Every promise is awaited, returned or explicitly voided with a reason.
- Errors are values at boundaries and exceptions only for programmer error. Do not swallow an error to keep a process alive.

## 4. State and side effects

- Pure functions in `packages/protocol`.
- I/O at the edges: route handlers, workers, repositories.
- Time is injected. Never call `Date.now()` inside domain logic; pass a clock.
- Randomness is injected and recorded. A retry must not silently draw a new expiry.
- No module-level mutable state in request paths.
- No hidden singletons for database, signer or configuration.

## 5. Comments and documentation

- Comments explain **why**, constraints and invariants. They do not narrate the code.
- Every financial formula cites its specification section.
- No commented-out code. Delete it; git remembers.
- `TODO` must include an owner and an issue or decision reference.
- Public package exports have a one-line purpose.

## 6. Errors and observability

- Error messages name the operation and the violated condition.
- Do not log secrets, full signed transactions, private keys or session tokens.
- Include an operation key in logs for anything that can be retried.
- User-facing errors are actionable and do not leak internals.

## 7. Tests

- New behaviour needs a test at the lowest level that can fail meaningfully.
- Financial math needs table-driven tests including zero, one, maximum and rounding-dust cases.
- Bugs get a regression test before the fix.
- Tests do not depend on wall-clock time, network access or execution order.
- A skipped test needs a reason and an issue.

## 8. Enforcement

| Rule | Enforced by |
| --- | --- |
| Formatting, unused code, `any`, `console`, non-null assertions | Biome |
| Types, strictness, exhaustive unions | `tsc --noEmit` |
| File/function size, naming, architecture | Review |
| Financial invariants | Property tests + TLA+ |
| No `useEffect` in banned cases | Review + lint rule when the app exists |
| Dependency budget | Review |

`bun run check` must pass before review. Do not weaken the configuration to make a change pass.
