/**
 * Pure integer financial math for MEEMS fee splitting and balance-time survival rewards.
 * Spec reference: docs/02-reward-mechanism.md §3, §4, §6 and docs/formal/MEEMS.tla.
 *
 * All monetary amounts are integer base units (bigint). Floating point is forbidden.
 */

export const BPS_DENOMINATOR = 10_000n;

export type FeeSplitBps = {
  readonly creatorBps: bigint;
  readonly survivalBps: bigint;
  readonly treasuryBps: bigint;
  readonly communityBps: bigint;
};

export type FeeAllocation = {
  readonly creatorPart: bigint;
  readonly survivalPart: bigint;
  readonly treasuryPart: bigint;
  readonly communityPart: bigint;
  readonly dust: bigint;
};

export type SurvivalDistribution = {
  readonly owedByWallet: ReadonlyMap<string, bigint>;
  readonly distributed: bigint;
  readonly dustToTreasury: bigint;
};

/** Validates that fee basis points are non-negative and sum to exactly 10,000. */
export function isValidFeeSplit(split: FeeSplitBps): boolean {
  if (
    split.creatorBps < 0n ||
    split.survivalBps < 0n ||
    split.treasuryBps < 0n ||
    split.communityBps < 0n
  ) {
    return false;
  }
  const total = split.creatorBps + split.survivalBps + split.treasuryBps + split.communityBps;
  return total === BPS_DENOMINATOR;
}

/**
 * Splits a collected fee amount into four buckets per MEEMS.tla CollectFees.
 * Rounding dust is assigned to treasury so FeeConservation holds identically.
 */
export function splitCollectedFee(amount: bigint, split: FeeSplitBps): FeeAllocation {
  if (amount < 0n) {
    throw new RangeError("splitCollectedFee: amount must be non-negative");
  }
  if (!isValidFeeSplit(split)) {
    throw new RangeError("splitCollectedFee: basis points must sum to 10,000");
  }

  const creatorPart = (amount * split.creatorBps) / BPS_DENOMINATOR;
  const survivalPart = (amount * split.survivalBps) / BPS_DENOMINATOR;
  const treasuryBase = (amount * split.treasuryBps) / BPS_DENOMINATOR;
  const communityPart = (amount * split.communityBps) / BPS_DENOMINATOR;
  const dust = amount - creatorPart - survivalPart - treasuryBase - communityPart;

  return {
    creatorPart,
    survivalPart,
    treasuryPart: treasuryBase + dust,
    communityPart,
    dust,
  };
}

/**
 * Computes incremental balance-time exposure: B_i * dt (docs/02-reward-mechanism.md §4).
 * Excluded wallets (creator, protocol accounts) accrue zero exposure.
 */
export function computeExposureDelta(
  balance: bigint,
  elapsedSeconds: bigint,
  isExcluded: boolean,
): bigint {
  if (balance < 0n || elapsedSeconds < 0n) {
    throw new RangeError("computeExposureDelta: balance and elapsedSeconds must be non-negative");
  }
  if (isExcluded || balance === 0n || elapsedSeconds === 0n) {
    return 0n;
  }
  return balance * elapsedSeconds;
}

/**
 * Allocates the survival reserve proportionally to balance-time exposure.
 * Spec: R_i = floor(F_s * E_i / E_total), dust -> treasury (docs/02-reward-mechanism.md §3).
 */
export function allocateSurvivalReserve(
  survivalReserve: bigint,
  exposureByWallet: ReadonlyMap<string, bigint>,
  creatorWallet: string,
): SurvivalDistribution {
  if (survivalReserve < 0n) {
    throw new RangeError("allocateSurvivalReserve: survivalReserve must be non-negative");
  }

  let totalExposure = 0n;
  for (const [wallet, exp] of exposureByWallet) {
    if (wallet === creatorWallet) {
      continue;
    }
    if (exp < 0n) {
      throw new RangeError(`allocateSurvivalReserve: negative exposure for ${wallet}`);
    }
    totalExposure += exp;
  }

  const owedByWallet = new Map<string, bigint>();
  let distributed = 0n;

  for (const [wallet, exp] of exposureByWallet) {
    if (wallet === creatorWallet || totalExposure === 0n || exp === 0n) {
      owedByWallet.set(wallet, 0n);
      continue;
    }
    const reward = (survivalReserve * exp) / totalExposure;
    owedByWallet.set(wallet, reward);
    distributed += reward;
  }

  return {
    owedByWallet,
    distributed,
    dustToTreasury: survivalReserve - distributed,
  };
}

/** Formats integer base units into a human-readable decimal string without floats. */
export function formatBaseUnits(amount: bigint, decimals: number, displayDecimals = 2): string {
  const isNegative = amount < 0n;
  const abs = isNegative ? -amount : amount;
  const divisor = 10n ** BigInt(decimals);
  const whole = abs / divisor;
  const fraction = abs % divisor;
  const wholeFormatted = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");

  if (displayDecimals <= 0) {
    return isNegative ? `-${wholeFormatted}` : wholeFormatted;
  }

  const padded = fraction.toString().padStart(decimals, "0");
  const sliced = padded.slice(0, displayDecimals).padEnd(displayDecimals, "0");
  return isNegative ? `-${wholeFormatted}.${sliced}` : `${wholeFormatted}.${sliced}`;
}
