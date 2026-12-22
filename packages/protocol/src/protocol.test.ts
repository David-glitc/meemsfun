import { describe, expect, it } from "bun:test";
import { checkMarketInvariants } from "./invariants.ts";
import {
  activateMarket,
  advanceTime,
  allocateSurvivalRewards,
  beginFunding,
  beginSettlement,
  buyTokens,
  claimSurvival,
  collectFees,
  createMarket,
  finalizeMarket,
  fundMarket,
  haltMarket,
  type MarketLedger,
  observeFee,
  reachExpiry,
  sellTokens,
  type TransitionResult,
  withdrawControlledLiquidity,
} from "./market-lifecycle.ts";
import {
  allocateSurvivalReserve,
  type FeeSplitBps,
  formatBaseUnits,
  splitCollectedFee,
} from "./reward-math.ts";
import { runEconomicSimulation } from "./simulator.ts";

const DEFAULT_SPLIT: FeeSplitBps = {
  creatorBps: 5_000n,
  survivalBps: 2_500n,
  treasuryBps: 1_500n,
  communityBps: 1_000n,
};

function unwrap(res: TransitionResult): MarketLedger {
  if (!res.ok) {
    throw new Error(`Unexpected transition failure: ${res.reason}`);
  }
  const violations = checkMarketInvariants(res.ledger);
  expect(violations).toEqual([]);
  return res.ledger;
}

describe("reward-math", () => {
  it("conserves fees exactly across zero, odd, and large amounts", () => {
    const cases = [0n, 1n, 3n, 9_999n, 10_000n, 1_234_567_891_234_567n];
    for (const amount of cases) {
      const alloc = splitCollectedFee(amount, DEFAULT_SPLIT);
      const sum = alloc.creatorPart + alloc.survivalPart + alloc.treasuryPart + alloc.communityPart;
      expect(sum).toBe(amount);
      expect(alloc.dust).toBeGreaterThanOrEqual(0n);
    }
  });

  it("matches docs/02-reward-mechanism.md §9 worked example", () => {
    const exposure = new Map<string, bigint>([
      ["alice", 1_000n],
      ["bob", 1_500n],
      ["creator", 9_999n],
    ]);
    const dist = allocateSurvivalReserve(1_000n, exposure, "creator");
    expect(dist.owedByWallet.get("alice")).toBe(400n);
    expect(dist.owedByWallet.get("bob")).toBe(600n);
    expect(dist.owedByWallet.get("creator")).toBe(0n);
    expect(dist.dustToTreasury).toBe(0n);
  });

  it("sends reserve to treasury when eligible exposure is zero", () => {
    const exposure = new Map<string, bigint>([["creator", 5_000n]]);
    const dist = allocateSurvivalReserve(777n, exposure, "creator");
    expect(dist.distributed).toBe(0n);
    expect(dist.dustToTreasury).toBe(777n);
  });

  it("formats integer base units without floating point", () => {
    expect(formatBaseUnits(12_345_670_000n, 6, 2)).toBe("12,345.67");
    expect(formatBaseUnits(500_000n, 6, 2)).toBe("0.50");
  });
});

describe("market-lifecycle state machine (MEEMS.tla correspondence)", () => {
  it("preserves all 14 invariants through full lifecycle to EXPIRED", () => {
    let m = unwrap(
      createMarket({
        id: "mkt-1",
        creator: "creator",
        trustLevel: "SERVER_MANAGED",
        expiryMode: "FIXED",
        durationTier: "FLASH",
        feeSplit: DEFAULT_SPLIT,
        initialTime: 1_700_000_000n,
        chosenDuration: 3_600n,
        initialInventory: 1_000_000n,
      }),
    );

    m = unwrap(beginFunding(m));
    m = unwrap(fundMarket(m));
    m = unwrap(activateMarket(m));

    // Alice buys 100, Bob buys 300, Creator buys 500 (excluded from rewards)
    m = unwrap(buyTokens(m, "alice", 100n));
    m = unwrap(buyTokens(m, "bob", 300n));
    m = unwrap(buyTokens(m, "creator", 500n));
    m = unwrap(observeFee(m, 4_001n)); // Odd number to exercise dust

    // Halfway through: Bob exits, Alice holds to expiry
    m = unwrap(advanceTime(m, 1_800n));
    m = unwrap(sellTokens(m, "bob", 300n));
    m = unwrap(collectFees(m));

    // Reach expiry atomically
    m = unwrap(reachExpiry(m));
    expect(m.state).toBe("EXPIRY_PENDING");
    expect(buyTokens(m, "alice", 10n).ok).toBe(false);

    // Settlement sequence
    m = unwrap(beginSettlement(m));
    m = unwrap(withdrawControlledLiquidity(m));
    m = unwrap(allocateSurvivalRewards(m));

    // Creator cannot claim; Alice and Bob can claim once only
    expect(claimSurvival(m, "creator").ok).toBe(false);
    m = unwrap(claimSurvival(m, "alice"));
    expect(claimSurvival(m, "alice").ok).toBe(false);
    m = unwrap(claimSurvival(m, "bob"));

    m = unwrap(finalizeMarket(m));
    expect(m.state).toBe("EXPIRED");
    expect(m.settlementComplete).toBe(true);
    expect(m.survivalPaid.get("alice")).toBe(400n);
    expect(m.survivalPaid.get("bob")).toBe(600n);
  });

  it("supports emergency HALTED fail-stop from LIVE", () => {
    let m = unwrap(
      createMarket({
        id: "mkt-halt",
        creator: "creator",
        trustLevel: "SERVER_MANAGED",
        expiryMode: "FIXED",
        durationTier: "SPRINT",
        feeSplit: DEFAULT_SPLIT,
        initialTime: 1_700_000_000n,
        chosenDuration: 7_200n,
        initialInventory: 500_000n,
      }),
    );
    m = unwrap(beginFunding(m));
    m = unwrap(fundMarket(m));
    m = unwrap(activateMarket(m));
    m = unwrap(haltMarket(m, "SECURITY"));
    expect(m.state).toBe("HALTED");
    expect(m.marketEnabled).toBe(false);
    expect(buyTokens(m, "alice", 10n).ok).toBe(false);
  });
});

describe("Phase 1 economic simulator", () => {
  it("runs deterministically over 1,200 markets and passes baseline 50/25/15/10 gate", () => {
    const run1 = runEconomicSimulation(20261215, 300);
    const run2 = runEconomicSimulation(20261215, 300);
    expect(run1).toEqual(run2);
    expect(run1.totalMarkets).toBe(1_200);

    const baseline = run1.scenarios.find((s) => s.id === "B_BALANCE_TIME_25");
    expect(baseline).toBeDefined();
    expect(baseline?.gatePassed).toBe(true);
    expect(baseline?.retentionLiftPct).toBeGreaterThanOrEqual(15);
  });
});
