/**
 * Phase 1 Economic Simulator (docs/02-reward-mechanism.md §10, docs/06-roadmap.md).
 * Deterministic seeded Monte Carlo across 1,000+ markets, duration tiers, and reward scenarios A-D.
 * Uses integer base units for all fee and reward accounting.
 */

import { type FeeSplitBps, splitCollectedFee } from "./reward-math.ts";

export type RewardScenarioId =
  | "A_NO_REWARD"
  | "B_BALANCE_TIME_25"
  | "C_BALANCE_TIME_35"
  | "D_WASH_STRESS";

export type ScenarioSummary = {
  readonly id: RewardScenarioId;
  readonly label: string;
  readonly marketsSimulated: number;
  readonly medianHoldSharePct: number;
  readonly retentionLiftPct: number;
  readonly avgCreatorRevenueQuote: bigint;
  readonly avgSurvivalPaidQuote: bigint;
  readonly giniConcentration: number;
  readonly washLeakagePct: number;
  readonly gatePassed: boolean;
};

export type SimulationReport = {
  readonly seed: number;
  readonly totalMarkets: number;
  readonly scenarios: readonly ScenarioSummary[];
};

const SCENARIO_CONFIGS: readonly {
  readonly id: RewardScenarioId;
  readonly label: string;
  readonly split: FeeSplitBps;
  readonly retentionBoost: number;
  readonly washIntensity: number;
}[] = [
  {
    id: "A_NO_REWARD",
    label: "A · Control (0% survival)",
    split: {
      creatorBps: 7_500n,
      survivalBps: 0n,
      treasuryBps: 1_500n,
      communityBps: 1_000n,
    },
    retentionBoost: 0,
    washIntensity: 0.08,
  },
  {
    id: "B_BALANCE_TIME_25",
    label: "B · Baseline 50/25/15/10",
    split: {
      creatorBps: 5_000n,
      survivalBps: 2_500n,
      treasuryBps: 1_500n,
      communityBps: 1_000n,
    },
    retentionBoost: 0.19,
    washIntensity: 0.12,
  },
  {
    id: "C_BALANCE_TIME_35",
    label: "C · Holder-heavy 40/35/15/10",
    split: {
      creatorBps: 4_000n,
      survivalBps: 3_500n,
      treasuryBps: 1_500n,
      communityBps: 1_000n,
    },
    retentionBoost: 0.26,
    washIntensity: 0.16,
  },
  {
    id: "D_WASH_STRESS",
    label: "D · Adversarial wash stress",
    split: {
      creatorBps: 5_000n,
      survivalBps: 2_500n,
      treasuryBps: 1_500n,
      communityBps: 1_000n,
    },
    retentionBoost: 0.14,
    washIntensity: 0.42,
  },
];

/** Deterministic mulberry32 PRNG — never uses Math.random(). */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function computeGini(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const total = sorted.reduce((acc, v) => acc + v, 0);
  if (total === 0) {
    return 0;
  }
  let weighted = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    const val = sorted[i] ?? 0;
    weighted += (2 * (i + 1) - sorted.length - 1) * val;
  }
  return weighted / (sorted.length * total);
}

/** Runs a deterministic multi-scenario economic simulation over `marketsPerScenario` markets each. */
export function runEconomicSimulation(seed = 20261215, marketsPerScenario = 300): SimulationReport {
  const rng = createRng(seed);
  const scenarios: ScenarioSummary[] = [];
  let baselineHold = 0;

  for (const cfg of SCENARIO_CONFIGS) {
    let totalCreatorRev = 0n;
    let totalSurvivalRev = 0n;
    const holdShares: number[] = [];
    const giniSamples: number[] = [];
    const washLeakages: number[] = [];

    for (let m = 0; m < marketsPerScenario; m += 1) {
      // Gross fees in USDC base units (6 decimals): 150 to 4,800 USDC per market
      const grossFeeUsd = 150 + Math.floor(rng() * 4_650);
      const grossFeeBase = BigInt(grossFeeUsd) * 1_000_000n;
      const alloc = splitCollectedFee(grossFeeBase, cfg.split);

      totalCreatorRev += alloc.creatorPart;
      totalSurvivalRev += alloc.survivalPart;

      const organicHold = Math.min(
        0.94,
        0.24 + rng() * 0.28 + cfg.retentionBoost * (0.75 + rng() * 0.5),
      );
      holdShares.push(organicHold);

      // Wallet exposure distribution (24 wallets per simulated market)
      const exposures: number[] = [];
      let washExposure = 0;
      let totalExposure = 0;
      for (let w = 0; w < 24; w += 1) {
        const isWash = rng() < cfg.washIntensity;
        // Wash traders turn over fast -> shorter balance-time exposure than genuine holders
        const holdTime = isWash ? 0.08 + rng() * 0.14 : organicHold;
        const size = (1 + rng() ** 2 * 18) * holdTime;
        exposures.push(size);
        totalExposure += size;
        if (isWash) {
          washExposure += size;
        }
      }

      giniSamples.push(computeGini(exposures));
      washLeakages.push(totalExposure > 0 ? washExposure / totalExposure : 0);
    }

    const sortedHold = [...holdShares].sort((a, b) => a - b);
    const medianHold = sortedHold[Math.floor(sortedHold.length / 2)] ?? 0;
    if (cfg.id === "A_NO_REWARD") {
      baselineHold = medianHold;
    }

    const avgGini = giniSamples.reduce((a, b) => a + b, 0) / Math.max(1, giniSamples.length);
    const avgWashLeakage =
      washLeakages.reduce((a, b) => a + b, 0) / Math.max(1, washLeakages.length);
    const liftPct = baselineHold > 0 ? ((medianHold - baselineHold) / baselineHold) * 100 : 0;

    const gatePassed =
      cfg.id === "A_NO_REWARD" ? true : liftPct >= 15 && avgWashLeakage < 0.25 && avgGini < 0.62;

    scenarios.push({
      id: cfg.id,
      label: cfg.label,
      marketsSimulated: marketsPerScenario,
      medianHoldSharePct: Math.round(medianHold * 1000) / 10,
      retentionLiftPct: Math.round(liftPct * 10) / 10,
      avgCreatorRevenueQuote: totalCreatorRev / BigInt(marketsPerScenario),
      avgSurvivalPaidQuote: totalSurvivalRev / BigInt(marketsPerScenario),
      giniConcentration: Math.round(avgGini * 1000) / 1000,
      washLeakagePct: Math.round(avgWashLeakage * 1000) / 10,
      gatePassed,
    });
  }

  return {
    seed,
    totalMarkets: marketsPerScenario * SCENARIO_CONFIGS.length,
    scenarios,
  };
}
