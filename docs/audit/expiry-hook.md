# Audit pack: MEEMS expiry hook

For an outside security firm. Everything they need to scope and run the review, plus what our own review already found. Status: **not audited. Deployed 2026-12-29** as `CSC2daNvYHbLNRw1oH3HuRyWq8rZU7MzKHiNPXSBRb41`; upgrade key open until 2027-01-28. Decision record: [D21](../08-open-decisions.md).

## 1. What it is

A Token-2022 transfer hook. A coin launched on Meteora's Dynamic Bonding Curve (DBC) with a config that names this program runs it on every transfer. Each coin has a stop time, written once, in its launch transaction. From that time on, every transfer is refused, so the coin cannot be bought, sold or sent on any venue. Balances stay readable. Burns still work, because a burn is not a transfer.

When the coin graduates (its curve fills), DBC removes the hook in the swap that completes the curve, and the coin trades freely in DAMM v2 from then on. That is Meteora's behaviour, and our product accepts it.

## 2. Scope

| In scope | Path | Size |
| --- | --- | --- |
| The hook program (Rust, Pinocchio 0.8, `no_std`, no allocator) | `programs/expiry-hook/src/lib.rs` | about 300 lines, 13,280-byte `.so` |
| The instructions our app builds for it | `apps/web/src/lib/solana/launch.ts` (`hookAccounts`, `setExpiryInstruction`, `hookTransferAccounts`, `hookedLaunch`, `launchMeemsCoin`) | about 150 lines |
| The server's check before it lists a hooked coin | `apps/web/server/chain.ts` (`readLaunch`, `readExpiry`), `apps/web/server/api.ts` (`registerCoin`, `recordRestream`) | about 80 lines |
| Our curve config check | `apps/web/src/lib/solana/curve.ts` (`checkCurveConfig`, `verifyCurveConfig`) | about 40 lines changed |

Out of scope: Meteora's DBC and DAMM v2 programs, Token-2022, the rest of the app. We rely on them as deployed on mainnet.

Commit to review: the head of `design/ui-overhaul` when the engagement starts. Build: `cargo-build-sbf` in `programs/expiry-hook` (Solana CLI's bundled toolchain). End-to-end test: `bun apps/web/demo/hook-proof.ts <hook.so> <any program id>` runs Meteora's mainnet programs in a local LiteSVM chain; it sends nothing to any network.

## 3. Instructions

| Instruction | Data | Accounts | Effect |
| --- | --- | --- | --- |
| `Execute` (SPL transfer-hook interface) | 8-byte interface discriminator, then amount | source, mint, destination, owner, extra-account list, expiry record | Refuses with `0x4D450001` if `now >= stop time`. Refuses if the record is not this program's PDA for the mint. |
| `SetExpiry` (ours) | `0xEE`, then stop time as little-endian `i64` | payer (signer, writable), mint (signer), extra-account list PDA, expiry record PDA, system program | Creates both PDAs once. Writes the 51-byte extra-account list (one entry: the expiry record, seeds `"expiry"` and the mint) and the 9-byte record (stop time, bump). |

Only whoever holds the mint's key may call `SetExpiry`, once. The mint key is made in the browser for one launch and dropped. There is no MEEMS signing key.

## 4. Properties we claim, for the auditor to break

1. After a coin's stop time, no transfer of it succeeds while it still has the hook.
2. Before it, the hook never refuses a transfer that carries the right accounts.
3. A coin's stop time can be written exactly once, and nobody can change it afterwards: not MEEMS, not the creator.
4. Nobody can stop a launch that includes `SetExpiry` in the same transaction as the pool's creation.
5. The extra-account list resolves, in Token-2022 and in Meteora's swap, to exactly the expiry record.
6. The server lists a hooked coin only if it runs our hook, and only if its stop time is within 5 minutes of launch time plus its run length. The run then ends exactly at that stop time.

## 5. Trust and design facts the auditor should know

- **The SOL in the curve stays there after zero.** Before graduation, selling is the only way to take SOL out of a DBC curve. After zero nobody can sell, so that SOL stays in the curve for good. Meteora has no refund path. The survival pot is paid separately, in SOL, from fees already collected. This is a deliberate product choice (D21, option C), and the launch screen says so. It is the largest consequence of this program, and the reason [doc 12 §4](../12-onchain-expiry-kill.md) once advised against it.
- **Graduation removes the hook** (shown in the proof, section 2). Launches use a 200 SOL graduation bar so that most runs end on the curve.
- **Upgrade authority (decided 2026-12-22).** The treasury key deploys the program and holds its upgrade key until the audit's fixes are deployed, at most 30 days. Then it is made final with `solana program set-upgrade-authority --final`. During the window, whoever holds that key could change the program to release frozen coins or freeze live ones; `/trust` says so, with the lock date.
- **Coins made on our config without `SetExpiry`** cannot move at all (every transfer fails: no record). That only hurts whoever made the coin, and our server never lists it. Someone could also launch on our public config and set a stop time years away. Our server refuses to list that coin, but it would still trade on Meteora under our config, and its fees would go to our treasury.
- **Spec gap:** AGENTS.md rule 5 asks for a `MEEMS.tla` transition for every financial operation. The on-chain stop (LIVE to EXPIRED, enforced by the token) has no TLA+ counterpart yet.

## 6. Our own review (2026-12-22)

| # | Severity | Finding | Status |
| --- | --- | --- | --- |
| 1 | Medium | **Launch griefing by pre-funding.** `SetExpiry` treated any lamports at the PDA addresses as "already set", and `CreateAccount` fails on a funded address. Anyone who learned a mint address before its launch landed could send 0.0009 SOL to either PDA and make the launch fail. Proof section 4 reproduces it on the old build. | Fixed: "already set" now means the PDA is owned by this program. A pre-funded address is topped up, allocated and assigned instead. Proof section 4 passes on the new build. |
| 2 | Medium | **Device clock skew orphans coins.** The launch used the browser's clock for the stop time. A clock more than 5 minutes off would launch a hooked coin that our server then refuses to list. | Fixed: the stop time follows Solana's clock (`getBlockTime` of the latest confirmed slot). |
| 3 | Low | `create_pda` did not check that the system program account passed in is the system program. The CPI would fail anyway, with a less clear error. | Fixed: checked explicitly. |
| 4 | Info | The panic handler loops until the compute budget runs out. No code path can panic (every index is bounds-checked first). Pinocchio's own handler macro does not build with this setup. | Noted. |
| 5 | Info | `Execute` reads the record at account index 5 and the mint at index 1, as Token-2022 passes them. It does not check accounts 0, 2 and 3; it has no need to, because it only refuses. | By design. |
| 6 | Info | The 51-byte extra-account list is a hand-written constant, not built by `spl-tlv-account-resolution`. Proof sections 1 to 4 show Token-2022 and Meteora resolve it correctly. An independent byte-level check is still wanted. | For the auditor. |
| 9 | Medium | **Front-running the stop time (2026-12-29).** `SetExpiry` needed only a payer's signature, so anyone who saw a launch in flight could set the coin's stop time first and make the launch fail. | Fixed: the mint must sign. Proof section 5. |
| 7 | Design | The SOL in the curve stays there after zero (section 5). | Disclosed on the launch screen. |
| 8 | Design | Upgrade key held by the treasury during a window of at most 30 days (section 5). | Decided; `go-live.ts hook` enforces it and prints the lock command. |

## 7. Evidence

`bun apps/web/demo/hook-proof.ts`, run 2026-12-29 against the 13,280-byte build (sha256 `cc62cf888984f1ce…`), every line `ok`:

1. On the curve: buy, wallet send and sell before zero go through. Sell, buy and wallet send after zero are refused with `0x4D450001`.
2. Graduation: the hook goes in the completing swap, and the coin moves after zero.
3. Our own launch code: the hooked 200 SOL config passes our settings check. Launch, stop time and a 1 SOL first buy go through in one transaction. Trading after zero is refused.
4. Pre-funding: a stranger funds both PDAs, the launch still goes through, a second `SetExpiry` is refused with `0x4D450004`, and the coin still stops at zero.
5. Front-running: `SetExpiry` without the mint's signature is refused with `0x4D450002`.

App tests: 125 pass, including hooked launch registration (right stop time accepted; missing, foreign-hook and off-by-an-hour stop times refused).

## 8. What we ask the auditor

- Break properties 1 to 6.
- Check the extra-account list bytes, the PDA checks and the system program CPIs (create, transfer, allocate, assign).
- Look for any path through Meteora's DBC (swap, swap2, fee claims, migration, surplus or leftover withdrawal) that moves the coin without running the hook, or that the hook breaks unexpectedly.
- Review compute use on the `Execute` path.
- Review the upgrade-key window and the lock step.
