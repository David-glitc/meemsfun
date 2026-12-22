# 12 — On-Chain Expiry & Mint-Kill Options (Solana)

**Status:** Proposal (2026-12-17) · Companion to [`10-launchpad.md`](10-launchpad.md), [`11-product.md`](11-product.md), and [D17](08-open-decisions.md).

## 1. Context

In V0/V1 (`SERVER_MANAGED`, D17), `"Trading closes at zero"` is enforced as MEEMS application policy: at `00:00:00`, MEEMS stops building/listing trades for the coin and presents Restream as the only way back, while the SPL token still exists on Solana.

This document evaluates the four viable ways to enforce **true on-chain death / token burning** on Solana for MEEMS-native Meteora DBC launches and external `pump.fun` tokens.

---

## 2. Mechanism Comparison (Solana Token-2022 & Meteora DBC)

| # | Mechanism | How It Works On-Chain | Pros | Trade-offs / Risks |
| --- | --- | --- | --- | --- |
| **1** | **Burn-to-Claim Survival Pot** | At `00:00:00`, survivors call `claim_and_burn` on a MEEMS Anchor program. The instruction **burns the holder's meemcoin balance** and pays out their pro-rata SOL/USDC share of the survival pot in the same atomic transaction. | Zero scary wallet/scanner warnings; voluntary supply collapse toward zero; strong ritual UX (*"Burn your bag to collect the pot"*). | Does not stop non-claimers from transferring unburned tokens unless paired with Option 2. |
| **2** | **Token-2022 Transfer Hook Hard Freeze (`ConfigWithTransferHook`)** | Launch via Meteora DBC's native Transfer Hook pool (`ConfigWithTransferHook` / `TransferHookPool`). A ~150-line MEEMS Anchor Transfer Hook reads `Clock::get()?.unix_timestamp < run.expires_at`. At `00:00:00`, **every transfer and swap reverts on-chain** except `burn` (for Burn-to-Claim) and `restream` (which bumps `expires_at` on-chain). | **True on-chain kill on Solana**; prevents rogue Raydium/Orca side pools after expiry; works natively with Meteora DBC; Restream cleanly thaws the mint on-chain. | Meteora's DBC → DAMM v2 graduation automatically revokes the transfer hook upon migration. To preserve the kill switch for the entire `15m–365d` run, either set a high graduation threshold (stay on DBC for the full run) or graduate only after settlement. |
| **3** | **Token-2022 `PermanentDelegate` Mass Burn** | Mint uses Token-2022 `PermanentDelegate` assigned to a non-upgradeable MEEMS PDA that can ONLY execute `burn` when `Clock::get()?.unix_timestamp >= run.expires_at`, wiping supply from holder ATAs at expiry and settling the pot. | Literally zeroes total supply on-chain at `00:00:00` without requiring user action. | **Major UX/trust risk:** Phantom, Blowfish, RugCheck, and Birdeye flag `PermanentDelegate` with severe red rug warnings unless MEEMS's PDA is explicitly whitelisted across scanners. |
| **4** | **Soulbound Graveyard Tombstone (`NonTransferable`)** | Paired with #1 + #2: when a survivor burns their dead tokens in `claim_and_burn`, MEEMS mints a Token-2022 `NonTransferable` Tombstone receipt recording `mint`, `run`, `rank` (`King` / `Survivor`), `hold_seconds`, and `payout_lamports`. | Turns the Graveyard into a verifiable on-chain trophy & reputation graph; drives social sharing and repeat runs. | Small rent cost per claimed tombstone (~0.002 SOL, coverable from protocol/claim fee). |

---

## 3. External `pump.fun` & Existing Meteora Tokens

You cannot mutate the mint program or attach a Transfer Hook to an already-deployed `pump.fun` or standard SPL mint. Two options apply:

1. **V1 (Current — D17 Policy):** List and route external `pump.fun` / Meteora coins through Jupiter with honest copy noting they have no MEEMS on-chain expiry or survival pot.
2. **V2 (Wrapped Timed Vaults):** Users deposit an existing `pump.fun` or Meteora token into a MEEMS Anchor Vault → mint wrapped `$mTOKEN` (Token-2022 with the MEEMS Expiry Transfer Hook) → trade `$mTOKEN` until `00:00:00` → Transfer Hook freezes trading and holders burn `$mTOKEN` to unwrap + split accumulated survival fees.

---

## 4. Decision (2026-12-17): D17 policy now, no transfer-hook freeze

**Do not ship Option 2 on its own.** Before graduation, the SOL buyers paid sits in Meteora's curve, and selling the coin back is the only way to take it out. A hook that reverts every transfer at zero also reverts every sale, so that SOL would be stuck for good. Meteora has no refund path for it. "Nobody can sell" would become "nobody can ever be paid back".

What runs instead (D17, `SERVER_MANAGED`):

1. At zero the app and the Worker both refuse to quote or build a trade (`assertAlive`, `assertTradable`).
2. The run settles and the survival pot is owed to the wallets that held.
3. Two treasury keys approve the payout. A restream is the only way to open trading again on MEEMS.

Holders can still sell through other tools after zero. Page copy must keep saying this is MEEMS policy.

An on-chain death needs a program that returns the curve's SOL to holders in the same step that closes trading. That means our own audited program, a `LIVE -> EXPIRED -> RESTREAM` transition in `MEEMS.tla`, and legal review. Options 1 and 4 remain good ideas for that version.
