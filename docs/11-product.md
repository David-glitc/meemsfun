# 11 — Product: what users see, and what comes later

**Status:** Adopted 2026-12-16 · Companion to [`10-launchpad.md`](10-launchpad.md) · User-facing design leads; the platform underneath stays robust.

## 1. The idea in one line

Turn a post into a coin that lives for a set time. Trade it while it is alive. At zero, trading closes. Somebody can pay to bring it back.

## 2. What the product is

| Loop | User sees | Rule |
| --- | --- | --- |
| Make | Paste a social post or upload an image, GIF or video (10 MB max each). Pick a run: 15m, 4h, 24h, 7d. | The source is a post from any platform, not only X. |
| Trade | Buy and sell while alive. Share a PnL card. Copy another wallet's trade. | Closed at zero ([D17](08-open-decisions.md)). |
| Hold | Kings and Survivors, with leaderboards. | Status only ([`10-launchpad.md`](10-launchpad.md) section 9). |
| Die | The coin moves to the graveyard. | The run ends; the survival pot is shared. |
| Return | Restream: 0.25 SOL, doubling to 8. | 50% pot, 25% creator, 25% treasury. |

## 3. The story we tell

Average Solana memecoin hold time was 58 seconds in 2026, down from 100 in 2025 (Dune data via Cointelegraph). Four problems follow from that, and each has one answer:

| Problem | Answer |
| --- | --- |
| Nobody holds | The pot goes only to the wallets that hold to the end (bought by halfway, still holding at zero). Kings and Survivors are named. |
| Rugs and blind rugs | Fixed supply, no mint authority, identical published terms, the creator excluded from their own titles. |
| Thin liquidity | Every coin is funded by real buyers and graduates automatically. |
| Dead coins recycled with no edge | A clock, a graveyard and a paid restream that shares the money. |

Every figure on the site is real, defined by our own rules, or absent. No invented traders, volumes or counts.

## 4. Copy rules

1. The word is **meemcoin**.
2. No architecture words in product copy: pool, liquidity, curve, bonding, DAMM, DLMM. They live on `/trust`.
3. "Powered by" names the venues in the footer only: Solana, Meteora, Jupiter, pump.fun, Privy, Squads.
4. Never promise a price or a return. $MEEMS is a utility token.
5. "Trading closes at zero" is MEEMS policy and `/trust` says so.

## 5. Origins and badges

A coin records where its post came from: X, TikTok, Instagram, Reddit, YouTube, Facebook, Threads, Bluesky, Farcaster, Telegram, other, or an upload. Badges we track and show: origin, media type, post age, creator wallet, run tier, restream count, King, Survivor count.

## 6. Venues

| Venue | State |
| --- | --- |
| MEEMS | Default and hidden. Every launch goes here unless the creator opens Advanced. |
| pump.fun | Listed and tradable; launching from Advanced. MEEMS earns nothing from it and says so. |
| Raydium LaunchLab | Listed and tradable. |
| Perps and options | **Coming soon**, no venue named. It stays off until a position or options product is ready. |

## 7. After launch

- Perps and options on live runs.
- Copy-trading with published performance.
- Automated survival payouts (today the multisig proposes each one).
- An on-chain kill through an EVM hook ([`09-evm-v4-hook.md`](09-evm-v4-hook.md)), paused until after the $MEEMS launch.
- Permanent media storage (D8).
