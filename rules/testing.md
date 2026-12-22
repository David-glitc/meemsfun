# Testing and verification rules

Normative.

## 1. Three levels, three jobs

| Level | Question | Tooling |
| --- | --- | --- |
| Formal | Can the lifecycle reach an illegal state? | TLA+ / TLC |
| Property and unit | Does the implementation preserve the invariants for arbitrary inputs? | Vitest + fast-check |
| Integration | Does the real AMM, token and signer path behave as assumed? | Local validator, LiteSVM/Mollusk, devnet |

Passing one level does not substitute for another.

## 2. Formal model

- Every lifecycle transition in code has a counterpart in `MEEMS.tla`, or an explicit open decision explaining why not.
- Every financial aggregate has an invariant in the model and a runtime assertion or reconciliation check.
- TLC runs in CI for both safety and liveness configurations.
- A new transition requires a new action and at least one invariant that constrains it.
- A model change that weakens an invariant needs a written rationale and review.

TLA+ does not prove implementation correspondence. Correspondence is tested at the integration level.

## 3. Property tests

Generate sequences of operations against the domain model and assert:

- token supply is conserved
- fee allocation sums to collected fees
- survival paid plus outstanding never exceeds the reserve
- a claim cannot be paid twice
- exposure never decreases
- no trade is accepted at or after expiry
- settlement is idempotent
- rounding dust has exactly one destination

Use integer arithmetic in the model. Do not reimplement the production formula differently in the test; test the production function.

## 4. Integration tests

- Run against a local validator or LiteSVM, not only mocks.
- Pin the Meteora SDK and program versions.
- Cover: pool creation, deposit, swap, fee claim, position custody, withdrawal, failed withdrawal, retry, expiry boundary, concurrent settlement attempts.
- Test the exact CPI account list. A wrong account order is a production failure that unit tests will not catch.
- Test signer policy rejection, duplicate operation keys and RPC timeout reconciliation.

## 5. Test quality

- A test name states the behaviour and the condition.
- One behaviour per test. Table-driven tests for numeric boundaries.
- No sleeps for synchronisation. Use deterministic clocks and explicit confirmation.
- No network access in unit tests.
- No order dependence.
- Flaky tests are fixed or removed; they are not retried into green.
- A bug fix includes a regression test that fails before the fix.

## 6. Coverage

Coverage is a signal, not a target. The required coverage is of **decisions and invariants**, not lines. Financial branches, error paths and settlement retries must be exercised.
