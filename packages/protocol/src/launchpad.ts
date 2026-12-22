/**
 * Launchpad rules: curve tiers, run clock, restream price and fee split (docs/10-launchpad.md).
 * Pure integer maths. SOL amounts are lamports.
 */
import {
  BPS_DENOMINATOR,
  type FeeAllocation,
  type FeeSplitBps,
  splitCollectedFee,
} from "./reward-math.ts";

export const LAMPORTS_PER_SOL = 1_000_000_000n;

export type CurveTier = "QUICK" | "STANDARD" | "HIGH";

/** Every new launch graduates at the highest bar, so most runs end on the curve (D21). Not a choice. */
export const LAUNCH_TIER: CurveTier = "HIGH";

export const GRADUATION_LAMPORTS: Readonly<Record<CurveTier, bigint>> = {
  QUICK: 30n * LAMPORTS_PER_SOL,
  STANDARD: 85n * LAMPORTS_PER_SOL,
  /** The default: a bar most runs never reach, so they end on the curve where the clock can stop them. */
  HIGH: 200n * LAMPORTS_PER_SOL,
};

/**
 * The exchange fee, set in each coin's Meteora config and charged on every trade, before and after
 * graduation. 0.25% is the lowest the curve program accepts, so a sale cannot cost less.
 */
export const CURVE_FEE_BPS = 25n;
/**
 * The MEEMS fee, taken from the SOL a buyer spends and only on buys made in MEEMS. With the
 * exchange fee a buy costs just under 3%. Nothing on Solana forces it on buys made elsewhere.
 */
export const BUY_FEE_BPS = 275n;
/** Meteora's share of every DBC trading fee. */
export const CURVE_PROTOCOL_BPS = 2_000n;
export const EXTERNAL_SWAP_FEE_BPS = 100n;

/** Whole percentages: the curve program stores the creator's share as one. */
export const COLLECTED_SPLIT = {
  creatorBps: 2_000n,
  survivalBps: 2_000n,
  treasuryBps: 6_000n,
  communityBps: 0n,
} as const;

/**
 * What a creator may choose at launch. Of the MEEMS fee on buys, 60% is MEEMS' and 40% is shared by
 * the creator and the survival pot. Creators never see the 60%: they split their 40% as if it were
 * the whole (100%), in steps of 5% of it, and it never changes after launch.
 * The exchange fee always uses COLLECTED_SPLIT, because that one is set in the Meteora config.
 */
export const CREATOR_AND_POT_BPS = 4_000;
export const CREATOR_SHARE_STEP_BPS = 200;
export const DEFAULT_CREATOR_SHARE_BPS = 2_000;

export function isCreatorShare(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= CREATOR_AND_POT_BPS &&
    value % CREATOR_SHARE_STEP_BPS === 0
  );
}

/** The same choice as people make it: the creator's percentage of the part they control, 0 to 100. */
export const creatorPercent = (creatorShareBps: number): number =>
  (creatorShareBps * 100) / CREATOR_AND_POT_BPS;

/** The four-way split of the MEEMS fee for a coin whose creator takes `creatorShareBps`. */
export function buyFeeSplit(creatorShareBps: number): FeeSplitBps {
  if (!isCreatorShare(creatorShareBps)) {
    throw new RangeError("buyFeeSplit: the creator's share must be 0% to 40% in steps of 2%");
  }
  return {
    ...COLLECTED_SPLIT,
    creatorBps: BigInt(creatorShareBps),
    survivalBps: BigInt(CREATOR_AND_POT_BPS - creatorShareBps),
  };
}

export const RUN_SECONDS = {
  FLASH: 900,
  HOUR: 3_600,
  SPRINT: 14_400,
  HALFDAY: 43_200,
  DAILY: 86_400,
  THREEDAY: 259_200,
  WEEKLY: 604_800,
  MONTHLY: 2_592_000,
  SEASON: 7_776_000,
  ANNUAL: 31_536_000,
} as const;

export type RunTier = keyof typeof RUN_SECONDS;

export type CurveFee = FeeAllocation & { readonly fee: bigint; readonly protocolPart: bigint };

/** Splits the fee on one curve trade. protocol + the four buckets always equals the fee. */
export function splitCurveTrade(quoteLamports: bigint): CurveFee {
  if (quoteLamports < 0n) {
    throw new RangeError("splitCurveTrade: amount must be non-negative");
  }
  const fee = (quoteLamports * CURVE_FEE_BPS) / BPS_DENOMINATOR;
  const protocolPart = (fee * CURVE_PROTOCOL_BPS) / BPS_DENOMINATOR;
  return { fee, protocolPart, ...splitCollectedFee(fee - protocolPart, COLLECTED_SPLIT) };
}

/** The MEEMS fee inside `gross`, the whole amount a buyer spends. */
export function splitBuyFee(
  gross: bigint,
  creatorShareBps = DEFAULT_CREATOR_SHARE_BPS,
): FeeAllocation & { readonly fee: bigint } {
  if (gross < 0n) {
    throw new RangeError("splitBuyFee: amount must be non-negative");
  }
  const fee = (gross * BUY_FEE_BPS) / BPS_DENOMINATOR;
  return { fee, ...splitCollectedFee(fee, buyFeeSplit(creatorShareBps)) };
}

/** The MEEMS fee to add when exactly `spend` goes into the swap. */
export function buyFeeOnTop(spend: bigint): bigint {
  if (spend < 0n) {
    throw new RangeError("buyFeeOnTop: amount must be non-negative");
  }
  return (spend * BUY_FEE_BPS) / (BPS_DENOMINATOR - BUY_FEE_BPS);
}

/** Every coin: a billion, with six decimals. 21% of it waits for graduation. */
export const SUPPLY_BASE_UNITS = 1_000_000_000_000_000n;

/**
 * What the very first buy gets, in base units, rounded down. The launch price follows one
 * constant-product line from a 21% reserve, so with q paid after the exchange fee and T the
 * graduation target: supply * 0.79^2 * q / (0.21 * T + 0.58 * q).
 */
export function firstBuyTokens(lamports: bigint, tier: CurveTier): bigint {
  if (lamports < 0n) {
    throw new RangeError("firstBuyTokens: amount must be non-negative");
  }
  const target = GRADUATION_LAMPORTS[tier];
  const paid = lamports - (lamports * CURVE_FEE_BPS) / BPS_DENOMINATOR;
  const spent = paid > target ? target : paid;
  return (SUPPLY_BASE_UNITS * 6_241n * spent) / (2_100n * target + 5_800n * spent);
}

/** Every fee on one trade made in MEEMS: the MEEMS fee on a buy, then the exchange fee. */
export function splitTrade(
  side: "BUY" | "SELL",
  gross: bigint,
  creatorShareBps = DEFAULT_CREATOR_SHARE_BPS,
): CurveFee {
  const buy = splitBuyFee(side === "BUY" ? gross : 0n, creatorShareBps);
  const curve = splitCurveTrade(gross - buy.fee);
  return {
    fee: buy.fee + curve.fee,
    protocolPart: curve.protocolPart,
    creatorPart: buy.creatorPart + curve.creatorPart,
    survivalPart: buy.survivalPart + curve.survivalPart,
    treasuryPart: buy.treasuryPart + curve.treasuryPart,
    communityPart: buy.communityPart + curve.communityPart,
    dust: buy.dust + curve.dust,
  };
}

/**
 * The survival pot's part of a MEEMS fee, from what actually reached the creator and the vault.
 * MEEMS' 60% is the same for every coin, so this holds whatever split the creator chose. When the
 * creator could not be paid the vault got everything, and the pot keeps that share.
 */
export function survivalFromBuyFee(toCreator: bigint, toVault: bigint): bigint {
  const { treasuryPart } = splitCollectedFee(toCreator + toVault, COLLECTED_SPLIT);
  return toVault > treasuryPart ? toVault - treasuryPart : 0n;
}

/** The trade a seller's proceeds came from: what they received is the gross amount minus the fee. */
export function grossFromSellProceeds(received: bigint): bigint {
  return (received * BPS_DENOMINATOR) / (BPS_DENOMINATOR - CURVE_FEE_BPS);
}

const FIRST_RESTREAM = LAMPORTS_PER_SOL / 4n;
const MAX_RESTREAM = 8n * LAMPORTS_PER_SOL;

/** Price to start run `run`. Run 1 is the launch, so the first restream is run 2. */
export function restreamPrice(run: number): bigint {
  if (!Number.isSafeInteger(run) || run < 2) {
    throw new RangeError("restreamPrice: run must be 2 or more");
  }
  const doublings = BigInt(Math.min(run - 2, 5));
  const price = FIRST_RESTREAM << doublings;
  return price > MAX_RESTREAM ? MAX_RESTREAM : price;
}

export type RestreamSplit = {
  readonly survivalPart: bigint;
  readonly creatorPart: bigint;
  readonly treasuryPart: bigint;
  /** What the payer sends to the treasury vault: the survival pot plus the treasury share. */
  readonly vaultTransfer: bigint;
};

/** 50% survival pot, 25% creator, the rest to treasury. */
export function splitRestream(price: bigint): RestreamSplit {
  if (price <= 0n) {
    throw new RangeError("splitRestream: price must be positive");
  }
  const survivalPart = price / 2n;
  const creatorPart = price / 4n;
  const treasuryPart = price - survivalPart - creatorPart;
  return { survivalPart, creatorPart, treasuryPart, vaultTransfer: survivalPart + treasuryPart };
}

export function restreamMemo(mint: string, run: number, seconds: number): string {
  return `meems:restream:v1:${mint}:${run}:${seconds}`;
}

export type RestreamIntent = {
  readonly mint: string;
  readonly run: number;
  readonly seconds: number;
};

export function parseRestreamMemo(memo: string): RestreamIntent | null {
  const match = /^meems:restream:v1:([1-9A-HJ-NP-Za-km-z]{32,44}):(\d{1,6}):(\d{1,8})$/.exec(memo);
  const [, mint, run, seconds] = match ?? [];
  if (!mint || !run || !seconds) {
    return null;
  }
  const intent = { mint, run: Number(run), seconds: Number(seconds) };
  const validRun = Object.values<number>(RUN_SECONDS).includes(intent.seconds);
  return intent.run >= 2 && validRun ? intent : null;
}

export type Position = {
  readonly tokens: bigint;
  readonly costLamports: bigint;
  readonly realisedLamports: bigint;
};

export const EMPTY_POSITION: Position = { tokens: 0n, costLamports: 0n, realisedLamports: 0n };

export type Fill = {
  readonly side: "BUY" | "SELL";
  readonly tokens: bigint;
  readonly lamports: bigint;
};

/** Average-cost accounting. Tokens sold beyond the tracked balance count as zero cost. */
export function applyFill(position: Position, fill: Fill): Position {
  if (fill.tokens <= 0n || fill.lamports < 0n) {
    throw new RangeError("applyFill: tokens must be positive and lamports non-negative");
  }
  if (fill.side === "BUY") {
    return {
      ...position,
      tokens: position.tokens + fill.tokens,
      costLamports: position.costLamports + fill.lamports,
    };
  }
  const tracked = fill.tokens > position.tokens ? position.tokens : fill.tokens;
  const costOut = position.tokens === 0n ? 0n : (position.costLamports * tracked) / position.tokens;
  return {
    tokens: position.tokens - tracked,
    costLamports: position.costLamports - costOut,
    realisedLamports: position.realisedLamports + fill.lamports - costOut,
  };
}

/** Smallest cost basis that counts towards King and Survivor, so dust cannot farm titles. */
export const QUALIFYING_LAMPORTS = LAMPORTS_PER_SOL / 20n;

export type HoldSpan = {
  readonly from: number;
  /** null while still held. */
  readonly to: number | null;
};

/** True when one unbroken hold covers at least the last half of the run. */
export function survivedRun(span: HoldSpan, startedAt: number, endsAt: number): boolean {
  const heldToEnd = span.to === null || span.to >= endsAt;
  return heldToEnd && endsAt - Math.max(span.from, startedAt) >= (endsAt - startedAt) / 2;
}
