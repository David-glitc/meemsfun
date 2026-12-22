/**
 * Shared contract between the Worker API, the Solana module and the UI.
 * JSON-safe: lamports and token base units travel as decimal strings.
 */
import type { CurveTier } from "@meems/protocol/launchpad";

export type Cluster = "devnet" | "mainnet-beta";
export type Venue = "MEEMS" | "PUMP" | "LAUNCHLAB" | "METEORA";
export type MeemKind = "POST" | "RATIO" | "GIF" | "IMAGE";

export type Meem = {
  readonly kind: MeemKind;
  /** Uploaded media served by the Worker, or null for a text-only post. */
  readonly mediaUrl: string | null;
  readonly sourceUrl: string | null;
  readonly authorName: string | null;
  readonly authorHandle: string | null;
  readonly text: string | null;
};

export type Run = {
  readonly number: number;
  readonly startedAt: number;
  readonly endsAt: number;
  readonly potLamports: string;
};

export type Coin = {
  readonly mint: string;
  readonly cluster: Cluster;
  readonly venue: Venue;
  readonly name: string;
  readonly symbol: string;
  readonly meem: Meem;
  readonly creator: string;
  readonly createdAt: number;
  /** MEEMS coins only. */
  readonly run: Run | null;
  readonly alive: boolean;
  readonly king: King | null;
  readonly tier: CurveTier | null;
  /** The creator's share of the MEEMS fee on buys, 0 to 4,000. The survival pot gets the rest of 4,000. */
  readonly creatorShareBps: number;
  /** DBC pool, pump curve or LaunchLab pool. */
  readonly poolAddress: string;
  readonly graduated: boolean;
  /** 0 to 10,000; null when unknown. */
  readonly curveProgressBps: number | null;
  readonly priceUsd: string | null;
  readonly marketCapUsd: number | null;
  readonly volume24hUsd: number | null;
  readonly change24hPct: number | null;
  /** Market figures we read from elsewhere. Null for coins launched here. */
  readonly stats: CoinStats | null;
  /** The agent that prepared this launch over MCP. Null when a person filled it in. */
  readonly agent: string | null;
};

export type CoinStats = {
  readonly change1hPct: number | null;
  readonly volume1hUsd: number | null;
  readonly liquidityUsd: number | null;
  readonly holders: number | null;
  readonly buys24h: number | null;
  readonly sells24h: number | null;
  /** Trading fees the pool has taken since it opened, in US dollars, when the source says. */
  readonly feesUsd?: number | null;
};

/** Wallet with the most balance-time in the current run (docs/10-launchpad.md section 9). */
export type King = {
  readonly wallet: string;
  readonly handle: string | null;
  readonly heldSeconds: number;
  /** Share of all balance-time in this run, 0 to 10,000. */
  readonly shareBps: number;
};

export type Board = "SURVIVORS" | "HOLDERS" | "KINGS" | "TRADERS" | "CREATORS";

export type Standing = {
  readonly rank: number;
  readonly profile: Profile;
  readonly runsSurvived: number;
  readonly longestHoldSeconds: number;
  readonly crowns: number;
  readonly realisedLamports: string;
  readonly runsCompleted: number;
};

export type CoinFeed = "NEW" | "HOT" | "ENDING" | "GRADUATED" | "DEAD";

export type Profile = {
  readonly wallet: string;
  readonly name: string | null;
  readonly handle: string | null;
  readonly bio: string | null;
  readonly avatarUrl: string | null;
  /** Only ever an X account they proved by signing in with it. Null otherwise. */
  readonly xHandle: string | null;
  readonly joinedAt: number | null;
  readonly followers: number;
  readonly following: number;
  readonly coinsCreated: number;
  readonly runsSurvived: number;
  readonly longestHoldSeconds: number;
  readonly crowns: number;
  /** One per coin they burned, best first. D23: badges only, no prizes. */
  readonly badges: readonly BurnBadge[];
};

export type BurnTier = "ASH" | "SPARK" | "FLAME" | "BLAZE";

export type BurnBadge = {
  readonly mint: string;
  readonly symbol: string;
  readonly mediaUrl?: string | null;
  /** Integer base units burned in total. */
  readonly tokens: string;
  /** Share of the coin's supply burned, in basis points (1 = 0.01%). */
  readonly shareBps: number;
  readonly tier: BurnTier;
  readonly at: number;
};

export type Trade = {
  readonly signature: string;
  readonly mint: string;
  readonly symbol: string;
  readonly wallet: string;
  readonly handle: string | null;
  readonly side: "BUY" | "SELL" | "BURN";
  readonly tokens: string;
  readonly lamports: string;
  readonly at: number;
  /** Signature of the trade this one copied. */
  readonly copiedFrom: string | null;
  /** MEEMS ledger trade, or a pool swap indexed from Solana for display only. */
  readonly source?: "MEEMS" | "POOL";
};

export type Holding = {
  readonly mint: string;
  readonly symbol: string;
  readonly mediaUrl: string | null;
  readonly tokens: string;
  readonly costLamports: string;
  readonly realisedLamports: string;
  /** Current value from the last known price, or null when there is none. */
  readonly valueLamports: string | null;
};

export type Comment = {
  readonly id: number;
  readonly mint: string;
  readonly wallet: string;
  readonly handle: string | null;
  readonly name: string | null;
  readonly avatarUrl: string | null;
  /** Proven by signing in with X, never typed. Earns the gold check. */
  readonly xHandle: string | null;
  /** Holds this coin right now, from verified trades. */
  readonly holds: boolean;
  readonly reaction: string | null;
  readonly text: string;
  readonly at: number;
};

/**
 * Writes are authorised by a wallet signature over `authMessage`. The server checks the ed25519
 * signature, that `issuedAt` is within five minutes, and that `nonce` is unused.
 */
export type SignedRequest<T> = {
  readonly wallet: string;
  readonly issuedAt: number;
  readonly nonce: string;
  /** base58 */
  readonly signature: string;
  readonly payload: T;
};

/** An ambassador application, as the wallet that signed it sent it. */
export type AmbassadorApplication = {
  readonly x: string;
  readonly telegram: string | null;
  readonly region: string;
  readonly audience: string;
  readonly plan: string;
};

export type AuthAction =
  | "profile"
  | "whitelist"
  | "ambassador"
  | "follow"
  | "unfollow"
  | "comment"
  | "upload"
  | "report"
  | "drafts"
  | "agent-key";

/** An agent key as its owner sees it. The key itself is shown once, when it is made. */
export type AgentKey = {
  readonly id: string;
  readonly label: string;
  readonly createdAt: number;
  readonly expiresAt: number;
  readonly lastUsed: number | null;
};

/** `payloadJson` is JSON.stringify(payload); the server re-serialises what it received. */
export function authMessage(
  action: AuthAction,
  wallet: string,
  issuedAt: number,
  nonce: string,
  payloadJson: string,
): string {
  return [
    "MEEMS",
    `Action: ${action}`,
    `Wallet: ${wallet}`,
    `Time: ${issuedAt}`,
    `Nonce: ${nonce}`,
    `Data: ${payloadJson}`,
    "This does not move any money.",
  ].join("\n");
}

/** GET /api/config: what is switched on for this deployment. */
export type PublicConfig = {
  readonly cluster: Cluster;
  readonly treasuryVault: string | null;
  readonly dbcConfigs: Readonly<Record<CurveTier, string | null>>;
  readonly launchesOpen: boolean;
  readonly externalTradingOpen: boolean;
  readonly meemMint: string | null;
  /**
   * The expiry hook (D21): its program and the curve config whose coins run it. Null until both
   * are deployed and set. While set, every launch uses this config and stops trading at zero.
   */
  readonly hook: { readonly program: string; readonly config: string } | null;
};

export type ApiError = { readonly error: string };

export type RegisterLaunch = {
  readonly signature: string;
  readonly mint: string;
  readonly venue: Venue;
  readonly name: string;
  readonly symbol: string;
  readonly meem: Meem;
  readonly tier: CurveTier | null;
};

/** GET /api/profiles/:wallet/earnings. All of it is already public on Solana. */
export type Earnings = {
  /** Coins this wallet launched, and what buys in MEEMS paid it. */
  readonly coins: readonly {
    readonly mint: string;
    readonly symbol: string;
    readonly mediaUrl: string | null;
    readonly lamports: string;
    readonly buys: number;
  }[];
  /** Pots this wallet stayed for. No signature means MEEMS still has to send it. */
  readonly pots: readonly {
    readonly mint: string;
    readonly run: number;
    readonly symbol: string;
    readonly mediaUrl: string | null;
    readonly king: boolean;
    readonly lamports: string;
    readonly paidSignature: string | null;
  }[];
};
