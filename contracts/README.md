# MEEMS EVM contracts

**Unaudited. Not deployed to any live network. No real funds.**

## Launcher (current)

`src/launch/MeemsLauncher.sol` and `src/launch/ExpiringToken.sol`. No hook.

- One call makes a fixed-supply token and a plain Uniswap v4 pool holding the whole supply one-sided. Buyers bring WETH or USDC.
- The pool position belongs to the launcher, which has no function to remove it.
- At zero the token refuses every transfer except into the launcher, so it stops trading on every venue. Balances stay readable.
- `collect()` (anyone, any time) splits quote fees: creator share (up to 60%), 20% treasury, the rest to the survival pot. `withdraw()` pays out.
- Identity: `feesCollected = creator + treasury + survival`.

```bash
forge test --root contracts --match-path "test/launch/*"
```

Base Sepolia deploy, run by whoever holds the deployer key:

```bash
MEEMS_TREASURY=0x... MEEMS_SURVIVAL=0x... forge script contracts/script/DeployLauncherBaseSepolia.s.sol --root contracts --rpc-url https://sepolia.base.org --account <keystore> --broadcast
```

See D21 and D22 in `docs/08-open-decisions.md`.

## Earlier: v4 expiry hook prototype


**Unaudited. Not deployed anywhere. No real funds.** This is the prototype described in [`docs/09-evm-v4-hook.md`](../docs/09-evm-v4-hook.md).

A MEEMS market here is one Uniswap v4 pool that stops trading at a time fixed at launch. The pool itself enforces that time and the liquidity lock, so no MEEMS key is involved.

## Run it

Needs [Foundry](https://getfoundry.sh); built with v1.10.1.

```bash
bash contracts/script/install-deps.sh
```

```bash
forge test --root contracts
```

Dependencies are pinned by commit hash in `install-deps.sh` and are not checked in: v4-core v4.0.0, OpenZeppelin v5.6.1, forge-std v1.9.7, and the solmate commit v4-core uses. Compiler: solc 0.8.26, EVM target `cancun`.

## Contracts

| Contract | Job |
| --- | --- |
| `MeemsFactory` | Creates the hook once, then launches each market in one transaction. No owner. Quote assets, roles and protocol destinations are fixed at deployment |
| `MeemsHook` | Rejects swaps from `expiresAt` onward, rejects withdrawal before it, charges the fee in the quote asset. Address flags `0x2ACC` |
| `MeemsVault` | One per market. Owns the liquidity, settles once, pays the fee routes and survival claims |
| `MeemsToken` | Plain ERC-20, fixed supply |

- **Launch.** The whole token supply goes to the vault, which adds a full-range position with the funder's quote. Supply that does not fit stays locked in the vault until settlement, so nobody receives an allocation.
- **Fee.** The rate applies to the gross quote amount, the same for exact-in and exact-out. An optional opening fee of up to 20% decays linearly to the normal fee within 5 minutes.
- **Settlement.** Anyone calls `settle()` after expiry. If a destination rejects its payment, the amount stays owed and anyone can retry with `release()`. The other payments go through.
- **Survival claims.** After settlement the attestor publishes a Merkle root, the guardian has 24 hours to veto it, then claims open.

## Accounting identity

For every quote unit collected as a fee:

```text
feesCollected = creator (owed + paid)
              + treasury (owed + paid)
              + community (owed + paid)
              + survivalReserve + survivalPaid
```

The split is 50/25/15/10 (creator / survival / treasury / community) in integer units. Rounding dust goes to the treasury, so the two sides are equal, not approximately equal.

LP principal is counted separately and returned to the funder. It never pays a fee route or a reward. The pool keeps up to 2 base units per operation from v4 rounding.

## What is and is not trust-minimised

- **Enforced by the contracts:** expiry, the liquidity lock, the fee rate and split, where money goes at settlement, and the cap on total claims.
- **Trusted:** who earned which survival reward. The attestor computes it off-chain. The contract cannot tell a wrong root from a right one, and the guardian's veto is a human check, not a proof. A bad root can misdirect the survival reserve, but cannot reach principal or the other routes.
- **Not promised:** the token survives expiry, anyone can open another pool for it, and holders may be unable to sell.

## Tests

70 tests: 34 unit and fuzz tests plus one stateful invariant campaign, each run with the quote asset as currency0 and as currency1. They use the real v4 `PoolManager`. Each campaign makes 19,200 calls and checks nine invariants.

MUTATION_RESULTS

The matching state machine is in [`docs/formal/`](../docs/formal/README.md) (`Enforcement = "HOOK"`).

## Known gaps

1. **Routing is untested.** No aggregator, Uniswap interface or Universal Router quote has been tried against this hook.
2. **Residual tokens go to the funder,** who can sell them elsewhere. `docs/01-market-lifecycle.md` §5 says burn by default. This needs a decision.
3. **No pause (D11).** A bug cannot be stopped or patched in a live market.
4. **A missing root locks the survival reserve.** There is no fallback and no expiry on unclaimed rewards.
5. **Uncalibrated limits.** Maximum fee (10%), maximum opening fee (20%), decay window, 45-day maximum and 24-hour challenge window are placeholders. Liquidity minimums do not vary by duration.
6. **Quote assets must be plain ERC-20s.** No native currency, fee-on-transfer or rebasing tokens. The factory trusts its deployer to list only suitable ones.
7. **Tokens sent straight to the vault by mistake** can be stuck.
8. **Only the creator is excluded on-chain** from survival claims. Related wallets depend on the attestor.
9. **No fork test** against a live chain's PoolManager.

`script/DeployBaseSepolia.s.sol` refuses every chain except Base Sepolia. It has been run only as a local simulation.

## Where an auditor should start

1. `MeemsHook.beforeSwap` and `afterSwap`: the sign and side handling across all four swap types, and the two functions agreeing on the fee.
2. `MeemsVault.settle` and `unlockCallback`: separating principal, donations and fee claims.
3. `MeemsVault._pay`: the failed-transfer path.
4. `MeemsFactory.launch`: the order of token, vault, registration, pool and deposit.
5. `MeemsVault.claim`: leaf encoding and the reserve cap.
