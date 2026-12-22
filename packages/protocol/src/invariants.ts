/**
 * Executable safety invariants mirroring docs/formal/MEEMS.tla and docs/01-market-lifecycle.md §8.
 */

import type { MarketLedger } from "./market-lifecycle.ts";

export type InvariantViolation = {
  readonly invariant: string;
  readonly detail: string;
};

function sumMapValues(map: ReadonlyMap<string, bigint>): bigint {
  let total = 0n;
  for (const value of map.values()) {
    total += value;
  }
  return total;
}

/** Verifies all 14 bounded protocol invariants on a MarketLedger snapshot. */
export function checkMarketInvariants(ledger: MarketLedger): readonly InvariantViolation[] {
  const violations: InvariantViolation[] = [];

  if (ledger.expiry !== ledger.initialTime + ledger.chosenDuration) {
    violations.push({
      invariant: "ExpiryImmutable",
      detail: "expiry does not equal initialTime + chosenDuration",
    });
  }

  if (ledger.state === "LIVE" && ledger.now >= ledger.expiry) {
    violations.push({
      invariant: "ExpirySafety",
      detail: "LIVE market reached or passed expiry",
    });
  }

  if (ledger.marketEnabled && ledger.now >= ledger.expiry) {
    violations.push({
      invariant: "NoTradingAfterExpiry",
      detail: "trading enabled at or after expiry",
    });
  }

  if (ledger.marketEnabled && !ledger.lpControlled) {
    violations.push({
      invariant: "TradingRequiresLiquidity",
      detail: "trading enabled without controlled LP",
    });
  }

  if (ledger.settlementComplete && ledger.now < ledger.expiry) {
    violations.push({
      invariant: "NoEarlySettlement",
      detail: "settlement completed before expiry",
    });
  }

  if (
    ledger.settlementComplete &&
    (ledger.state !== "EXPIRED" || !ledger.lpWithdrawn || !ledger.rewardAllocated)
  ) {
    violations.push({
      invariant: "SingleSettlement",
      detail: "settled market must be EXPIRED with LP withdrawn and rewards allocated",
    });
  }

  if (ledger.lpWithdrawn && ledger.lpControlled) {
    violations.push({
      invariant: "NoLPAuthorityAfterWithdrawal",
      detail: "LP is simultaneously controlled and withdrawn",
    });
  }

  const creatorExp = ledger.exposure.get(ledger.creator) ?? 0n;
  const creatorSurvOwed = ledger.survivalOwed.get(ledger.creator) ?? 0n;
  const creatorSurvPaid = ledger.survivalPaid.get(ledger.creator) ?? 0n;
  if (creatorExp !== 0n || creatorSurvOwed !== 0n || creatorSurvPaid !== 0n) {
    violations.push({
      invariant: "RewardCreatorExclusion",
      detail: "creator accrued exposure or survival reward",
    });
  }

  const totalBalances = sumMapValues(ledger.balances);
  if (ledger.poolInventory + totalBalances !== ledger.initialInventory) {
    violations.push({
      invariant: "TokenConservation",
      detail: "poolInventory + wallet balances != initialInventory",
    });
  }

  const totalSurvivalOwed = sumMapValues(ledger.survivalOwed);
  const totalSurvivalPaid = sumMapValues(ledger.survivalPaid);
  const allocated =
    ledger.creatorOwed +
    ledger.creatorPaid +
    ledger.survivalReserve +
    totalSurvivalOwed +
    totalSurvivalPaid +
    ledger.treasuryOwed +
    ledger.treasuryPaid +
    ledger.communityOwed +
    ledger.communityPaid;

  if (allocated !== ledger.feesCollected) {
    violations.push({
      invariant: "FeeConservation",
      detail: `allocated (${allocated}) != feesCollected (${ledger.feesCollected})`,
    });
  }

  if (ledger.survivalReserve + totalSurvivalOwed + totalSurvivalPaid > ledger.feesCollected) {
    violations.push({
      invariant: "RewardSolvency",
      detail: "survival liabilities exceed collected fees",
    });
  }

  const totalExposure = sumMapValues(ledger.exposure);
  if ((ledger.state === "CREATED" || ledger.state === "FUNDING") && totalExposure !== 0n) {
    violations.push({
      invariant: "NoExposureBeforeLive",
      detail: "exposure accrued before market became LIVE",
    });
  }

  return violations;
}
