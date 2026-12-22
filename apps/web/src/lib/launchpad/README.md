# Launchpad contract

Product rules: `docs/10-launchpad.md`. Types: `types.ts`. Maths: `@meems/protocol/launchpad`.
Change this file first if the interface has to change, and tell the main session.

## Worker API (`apps/web/worker.ts` routes into `apps/web/server/`)

State lives in one SQLite-backed Durable Object. Errors are `{ error }` with a real status code.

| Route | Returns |
| --- | --- |
| `GET /api/config` | `PublicConfig` |
| `GET /api/coins?feed=HOT&venue=MEEMS&q=&cursor=` | `{ coins: Coin[], nextCursor: string \| null }` |
| `GET /api/coins/:mint` | `{ coin: Coin }` |
| `GET /api/coins/:mint/trades` | `{ trades: Trade[] }` |
| `GET /api/coins/:mint/comments` | `{ comments: Comment[] }` |
| `POST /api/coins/:mint/comments` | signed `{ mint, text }` → `{ comment }` |
| `POST /api/coins` | `RegisterLaunch` → `{ coin }`. Verified against the confirmed transaction |
| `POST /api/trades` | `{ signature, copiedFrom? }` → `{ trade }`. Everything else is read from the chain |
| `POST /api/restreams` | `{ signature }` → `{ coin }`. Verified memo, payer, transfers, amount and run |
| `GET /api/profiles/:walletOrHandle` | `{ profile: Profile }` |
| `POST /api/profiles` | signed `{ handle, bio, xHandle, avatarUrl }` → `{ profile }` |
| `POST /api/follows` | signed `{ target }` → `{ following: boolean }` (action `follow` or `unfollow` in `?action=`) |
| `GET /api/profiles/:wallet/holdings` | `{ holdings: Holding[] }` |
| `GET /api/profiles/:wallet/trades` | `{ trades: Trade[] }` |
| `GET /api/profiles/:wallet/coins` | `{ coins: Coin[] }` |
| `GET /api/activity` | `{ trades: Trade[] }` newest first |
| `GET /api/leaderboard?board=SURVIVORS` | `{ board: Board, standings: Standing[] }` |
| `GET /api/coins/:mint/holders` | `{ king: King \| null, holders: King[] }` by balance-time this run |
| `POST /api/meem/resolve` | `{ url }` → `{ meem: Meem }`. X posts through the public oEmbed endpoint |
| `POST /api/media` | raw image body, signed headers → `{ url }` |
| `GET /api/media/:hash` | the image |
| `POST /api/metadata` | `{ name, symbol, meem, website? }` → `{ uri }` |
| `GET /api/metadata/:hash` | Metaplex-style JSON |
| `POST /api/rpc` | allow-listed Solana JSON-RPC proxy, so the RPC key stays a Worker secret |
| `POST /api/swap/quote`, `POST /api/swap/build` | Jupiter proxy for coins from other launchpads |

## Solana module (`apps/web/src/lib/solana/index.ts`, loaded with dynamic import)

```ts
quoteCurveTrade(i: { coin: Coin; side: "BUY" | "SELL"; amountIn: bigint; slippageBps: number }): Promise<TradeQuote>;
trade(i: { coin: Coin; quote: TradeQuote; copiedFrom?: string }, wallet: WalletSession): Promise<SentTx>;
launchMeemsCoin(i: LaunchInput, wallet: WalletSession, onStep: (s: LaunchStep) => void): Promise<{ mint: string } & SentTx>;
launchPumpCoin(i: LaunchInput, wallet: WalletSession, onStep: (s: LaunchStep) => void): Promise<{ mint: string } & SentTx>;
restream(i: { coin: Coin; runTier: RunTier }, wallet: WalletSession): Promise<SentTx>;
claimCreatorFees(i: { coin: Coin }, wallet: WalletSession): Promise<SentTx>;
createCurveConfig(i: { tier: CurveTier; treasuryVault: string }, wallet: WalletSession): Promise<{ config: string } & SentTx>;
signRequest<T>(action: AuthAction, payload: T, wallet: WalletSession): Promise<SignedRequest<T>>;

type TradeQuote = { side: "BUY" | "SELL"; amountIn: bigint; amountOut: bigint; minimumOut: bigint; feeLamports: bigint; priceImpactBps: number | null; route: "CURVE" | "POOL" | "JUPITER"; raw: unknown };
type SentTx = { signature: string };
type LaunchInput = { name: string; symbol: string; metadataUri: string; tier: CurveTier; firstBuyLamports: bigint };
type LaunchStep = "BUILD" | "SIGN" | "SEND" | "CONFIRM";
```

Wallet state is separate and light: `apps/web/src/lib/wallet.ts` exports `useWallet(): { session: WalletSession | null; available: readonly { name: string; icon: string }[]; connect(name: string): Promise<void>; disconnect(): Promise<void> }`, built on Wallet Standard and `useSyncExternalStore`.

A failed or declined action throws an `Error` whose message can be shown to a person as it is.
