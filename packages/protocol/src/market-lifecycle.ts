/**
 * Executable TypeScript state machine mirroring docs/formal/MEEMS.tla.
 * Pure functions only: no I/O, no Date.now(), no framework imports.
 */

import {
  allocateSurvivalReserve,
  computeExposureDelta,
  type FeeSplitBps,
  isValidFeeSplit,
  splitCollectedFee,
} from "./reward-math.ts";

export type MarketState =
  | "CREATED"
  | "FUNDING"
  | "LIVE"
  | "EXPIRY_PENDING"
  | "SETTLING"
  | "EXPIRED"
  | "HALTED";

export type TrustLevel = "SERVER_MANAGED" | "ONCHAIN_ENFORCED" | "PROTOCOL_SETTLED";

export type ExpiryMode = "FIXED" | "RANDOM" | "EPOCH";

export type HaltReason = "NONE" | "SECURITY" | "INTEGRATION" | "EMERGENCY";

export type DurationTier = "FLASH" | "SPRINT" | "DAILY" | "WEEKLY" | "SEASONAL";

export type MarketLedger = {
  readonly id: string;
  readonly creator: string;
  readonly trustLevel: TrustLevel;
  readonly expiryMode: ExpiryMode;
  readonly durationTier: DurationTier;
  readonly feeSplit: FeeSplitBps;
  readonly state: MarketState;
  readonly initialTime: bigint;
  readonly chosenDuration: bigint;
  readonly now: bigint;
  readonly expiry: bigint;
  readonly funded: boolean;
  readonly marketEnabled: boolean;
  readonly lpControlled: boolean;
  readonly lpWithdrawn: boolean;
  readonly settlementComplete: boolean;
  readonly initialInventory: bigint;
  readonly poolInventory: bigint;
  readonly balances: ReadonlyMap<string, bigint>;
  readonly grossFeesObserved: bigint;
  readonly feePending: bigint;
  readonly feesCollected: bigint;
  readonly creatorOwed: bigint;
  readonly creatorPaid: bigint;
  readonly survivalReserve: bigint;
  readonly survivalOwed: ReadonlyMap<string, bigint>;
  readonly survivalPaid: ReadonlyMap<string, bigint>;
  readonly treasuryOwed: bigint;
  readonly treasuryPaid: bigint;
  readonly communityOwed: bigint;
  readonly communityPaid: bigint;
  readonly exposure: ReadonlyMap<string, bigint>;
  readonly rewardAllocated: boolean;
  readonly claimReceipts: ReadonlySet<string>;
  readonly settlementAttempts: number;
  readonly randomnessCommitted: boolean;
  readonly haltedReason: HaltReason;
};

export type TransitionResult =
  | { readonly ok: true; readonly ledger: MarketLedger }
  | { readonly ok: false; readonly reason: string };

export type CreateMarketInput = {
  readonly id: string;
  readonly creator: string;
  readonly trustLevel: TrustLevel;
  readonly expiryMode: ExpiryMode;
  readonly durationTier: DurationTier;
  readonly feeSplit: FeeSplitBps;
  readonly initialTime: bigint;
  readonly chosenDuration: bigint;
  readonly initialInventory: bigint;
  readonly randomnessVerified?: boolean;
};

const MIN_DURATION_SECONDS = 600n;

function ok(ledger: MarketLedger): TransitionResult {
  return { ok: true, ledger };
}

function err(reason: string): TransitionResult {
  return { ok: false, reason };
}

function accrueAllExposure(
  ledger: MarketLedger,
  elapsedSeconds: bigint,
): ReadonlyMap<string, bigint> {
  const next = new Map(ledger.exposure);
  for (const [wallet, balance] of ledger.balances) {
    const delta = computeExposureDelta(balance, elapsedSeconds, wallet === ledger.creator);
    const prev = next.get(wallet) ?? 0n;
    next.set(wallet, prev + delta);
  }
  return next;
}

/** Creates a market in CREATED state (MEEMS.tla Init). */
export function createMarket(input: CreateMarketInput): TransitionResult {
  if (input.chosenDuration < MIN_DURATION_SECONDS) {
    return err("createMarket: duration must be at least 600 seconds (10m)");
  }
  if (input.initialInventory <= 0n) {
    return err("createMarket: initialInventory must be positive");
  }
  if (!isValidFeeSplit(input.feeSplit)) {
    return err("createMarket: feeSplit basis points must sum to 10,000");
  }
  const randomnessCommitted =
    input.expiryMode === "RANDOM" ? Boolean(input.randomnessVerified) : true;

  return ok({
    id: input.id,
    creator: input.creator,
    trustLevel: input.trustLevel,
    expiryMode: input.expiryMode,
    durationTier: input.durationTier,
    feeSplit: input.feeSplit,
    state: "CREATED",
    initialTime: input.initialTime,
    chosenDuration: input.chosenDuration,
    now: input.initialTime,
    expiry: input.initialTime + input.chosenDuration,
    funded: false,
    marketEnabled: false,
    lpControlled: false,
    lpWithdrawn: false,
    settlementComplete: false,
    initialInventory: input.initialInventory,
    poolInventory: input.initialInventory,
    balances: new Map(),
    grossFeesObserved: 0n,
    feePending: 0n,
    feesCollected: 0n,
    creatorOwed: 0n,
    creatorPaid: 0n,
    survivalReserve: 0n,
    survivalOwed: new Map(),
    survivalPaid: new Map(),
    treasuryOwed: 0n,
    treasuryPaid: 0n,
    communityOwed: 0n,
    communityPaid: 0n,
    exposure: new Map(),
    rewardAllocated: false,
    claimReceipts: new Set(),
    settlementAttempts: 0,
    randomnessCommitted,
    haltedReason: "NONE",
  });
}

/** Transitions CREATED -> FUNDING (MEEMS.tla BeginFunding). */
export function beginFunding(ledger: MarketLedger): TransitionResult {
  if (ledger.state !== "CREATED") {
    return err("beginFunding: market must be in CREATED state");
  }
  return ok({ ...ledger, state: "FUNDING" });
}

/** Marks initial LP funded and under MEEMS custody (MEEMS.tla FundMarket). */
export function fundMarket(ledger: MarketLedger): TransitionResult {
  if (ledger.state !== "FUNDING" || ledger.funded || ledger.now >= ledger.expiry) {
    return err("fundMarket: invalid state or already funded");
  }
  return ok({ ...ledger, funded: true, lpControlled: true });
}

/** Transitions FUNDING -> LIVE and enables trading (MEEMS.tla ActivateMarket). */
export function activateMarket(ledger: MarketLedger): TransitionResult {
  if (
    ledger.state !== "FUNDING" ||
    !ledger.funded ||
    !ledger.lpControlled ||
    ledger.now >= ledger.expiry ||
    !ledger.randomnessCommitted
  ) {
    return err("activateMarket: preconditions not met");
  }
  return ok({ ...ledger, state: "LIVE", marketEnabled: true });
}

/** Advances logical clock strictly before expiry and accrues exposure (MEEMS.tla AdvanceTime). */
export function advanceTime(ledger: MarketLedger, deltaSeconds: bigint): TransitionResult {
  if (ledger.state !== "LIVE" || deltaSeconds <= 0n) {
    return err("advanceTime: market must be LIVE with positive delta");
  }
  if (ledger.now + deltaSeconds >= ledger.expiry) {
    return err("advanceTime: target time reaches or exceeds expiry; use reachExpiry");
  }
  return ok({
    ...ledger,
    now: ledger.now + deltaSeconds,
    exposure: accrueAllExposure(ledger, deltaSeconds),
  });
}

/** Atomically reaches expiry and disables trading (MEEMS.tla ReachExpiry). */
export function reachExpiry(ledger: MarketLedger): TransitionResult {
  if (ledger.state !== "LIVE" || ledger.now >= ledger.expiry) {
    return err("reachExpiry: market must be LIVE before expiry");
  }
  const remaining = ledger.expiry - ledger.now;
  return ok({
    ...ledger,
    now: ledger.expiry,
    state: "EXPIRY_PENDING",
    marketEnabled: false,
    exposure: accrueAllExposure(ledger, remaining),
  });
}

/** Buys tokens from pool inventory during LIVE state (MEEMS.tla Buy). */
export function buyTokens(ledger: MarketLedger, wallet: string, amount: bigint): TransitionResult {
  if (ledger.state !== "LIVE" || !ledger.marketEnabled || ledger.now >= ledger.expiry) {
    return err("buyTokens: trading is not enabled");
  }
  if (amount <= 0n || amount > ledger.poolInventory) {
    return err("buyTokens: invalid amount or insufficient pool inventory");
  }
  const balances = new Map(ledger.balances);
  balances.set(wallet, (balances.get(wallet) ?? 0n) + amount);
  return ok({
    ...ledger,
    balances,
    poolInventory: ledger.poolInventory - amount,
  });
}

/** Sells tokens back to pool inventory during LIVE state (MEEMS.tla Sell). */
export function sellTokens(ledger: MarketLedger, wallet: string, amount: bigint): TransitionResult {
  if (ledger.state !== "LIVE" || !ledger.marketEnabled || ledger.now >= ledger.expiry) {
    return err("sellTokens: trading is not enabled");
  }
  const current = ledger.balances.get(wallet) ?? 0n;
  if (amount <= 0n || amount > current) {
    return err("sellTokens: invalid amount or insufficient wallet balance");
  }
  const balances = new Map(ledger.balances);
  balances.set(wallet, current - amount);
  return ok({
    ...ledger,
    balances,
    poolInventory: ledger.poolInventory + amount,
  });
}

/** Records swap fees observed on the controlled LP position (MEEMS.tla ObserveFee). */
export function observeFee(ledger: MarketLedger, amount: bigint): TransitionResult {
  if (
    ledger.state !== "LIVE" ||
    !ledger.marketEnabled ||
    ledger.now >= ledger.expiry ||
    amount <= 0n
  ) {
    return err("observeFee: market must be LIVE with positive fee amount");
  }
  return ok({
    ...ledger,
    grossFeesObserved: ledger.grossFeesObserved + amount,
    feePending: ledger.feePending + amount,
  });
}

/** Collects pending fees and allocates to the four buckets (MEEMS.tla CollectFees). */
export function collectFees(ledger: MarketLedger): TransitionResult {
  if (
    ledger.feePending <= 0n ||
    (ledger.state !== "LIVE" && ledger.state !== "EXPIRY_PENDING" && ledger.state !== "SETTLING")
  ) {
    return err("collectFees: no pending fees or invalid state");
  }
  const split = splitCollectedFee(ledger.feePending, ledger.feeSplit);
  return ok({
    ...ledger,
    creatorOwed: ledger.creatorOwed + split.creatorPart,
    survivalReserve: ledger.survivalReserve + split.survivalPart,
    treasuryOwed: ledger.treasuryOwed + split.treasuryPart,
    communityOwed: ledger.communityOwed + split.communityPart,
    feesCollected: ledger.feesCollected + ledger.feePending,
    feePending: 0n,
  });
}

/** Transitions EXPIRY_PENDING -> SETTLING (MEEMS.tla BeginSettlement). */
export function beginSettlement(ledger: MarketLedger): TransitionResult {
  if (ledger.state !== "EXPIRY_PENDING" || ledger.now < ledger.expiry || ledger.marketEnabled) {
    return err("beginSettlement: market must be EXPIRY_PENDING at or after expiry");
  }
  return ok({ ...ledger, state: "SETTLING" });
}

/** Withdraws controlled LP position once after expiry (MEEMS.tla WithdrawControlledLiquidity). */
export function withdrawControlledLiquidity(ledger: MarketLedger): TransitionResult {
  if (ledger.state !== "SETTLING" || !ledger.lpControlled || ledger.now < ledger.expiry) {
    return err("withdrawControlledLiquidity: LP cannot be withdrawn in this state");
  }
  return ok({
    ...ledger,
    lpControlled: false,
    lpWithdrawn: true,
    settlementAttempts: ledger.settlementAttempts + 1,
  });
}

/** Allocates survival reserve by exposure (MEEMS.tla AllocateSurvivalRewards). */
export function allocateSurvivalRewards(ledger: MarketLedger): TransitionResult {
  if (ledger.state !== "SETTLING" || !ledger.lpWithdrawn || ledger.rewardAllocated) {
    return err("allocateSurvivalRewards: preconditions not met");
  }
  const dist = allocateSurvivalReserve(ledger.survivalReserve, ledger.exposure, ledger.creator);
  const nextOwed = new Map(ledger.survivalOwed);
  for (const [wallet, reward] of dist.owedByWallet) {
    nextOwed.set(wallet, (nextOwed.get(wallet) ?? 0n) + reward);
  }
  return ok({
    ...ledger,
    survivalOwed: nextOwed,
    treasuryOwed: ledger.treasuryOwed + dist.dustToTreasury,
    survivalReserve: 0n,
    rewardAllocated: true,
  });
}

/** Claims survival reward once per eligible wallet (MEEMS.tla ClaimSurvival). */
export function claimSurvival(ledger: MarketLedger, wallet: string): TransitionResult {
  if (
    wallet === ledger.creator ||
    (ledger.state !== "SETTLING" && ledger.state !== "EXPIRED") ||
    !ledger.rewardAllocated ||
    ledger.claimReceipts.has(wallet)
  ) {
    return err("claimSurvival: ineligible or already claimed");
  }
  const owed = ledger.survivalOwed.get(wallet) ?? 0n;
  if (owed <= 0n) {
    return err("claimSurvival: zero reward owed");
  }
  const survivalOwed = new Map(ledger.survivalOwed);
  const survivalPaid = new Map(ledger.survivalPaid);
  const claimReceipts = new Set(ledger.claimReceipts);
  survivalPaid.set(wallet, (survivalPaid.get(wallet) ?? 0n) + owed);
  survivalOwed.set(wallet, 0n);
  claimReceipts.add(wallet);
  return ok({ ...ledger, survivalOwed, survivalPaid, claimReceipts });
}

/** Finalizes settlement into EXPIRED state (MEEMS.tla FinalizeMarket). */
export function finalizeMarket(ledger: MarketLedger): TransitionResult {
  if (
    ledger.state !== "SETTLING" ||
    ledger.now < ledger.expiry ||
    !ledger.lpWithdrawn ||
    !ledger.rewardAllocated ||
    ledger.feePending !== 0n ||
    ledger.settlementComplete
  ) {
    return err("finalizeMarket: settlement incomplete or pending fees remain");
  }
  return ok({ ...ledger, state: "EXPIRED", settlementComplete: true });
}

/** Emergency fail-stop from LIVE state (MEEMS.tla HaltMarket). */
export function haltMarket(
  ledger: MarketLedger,
  reason: Exclude<HaltReason, "NONE">,
): TransitionResult {
  if (ledger.state !== "LIVE") {
    return err("haltMarket: only LIVE markets can be halted");
  }
  return ok({
    ...ledger,
    state: "HALTED",
    marketEnabled: false,
    haltedReason: reason,
  });
}
