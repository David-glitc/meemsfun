import { expect, test } from "bun:test";
import {
  CURVE_FEE_BPS,
  type CurveTier,
  firstBuyTokens,
  GRADUATION_LAMPORTS,
  SUPPLY_BASE_UNITS,
} from "@meems/protocol/launchpad";
import { curveParameters } from "./curve.ts";

/** Walks the launch settings we would put on chain: one segment, prices as Q64 square roots. */
function fromSettings(lamports: bigint, tier: CurveTier): bigint {
  const { sqrtStartPrice, curve } = curveParameters(tier);
  const start = BigInt(sqrtStartPrice.toString());
  const liquidity = BigInt(curve[0]?.liquidity.toString() ?? "0");
  const paid = lamports - (lamports * CURVE_FEE_BPS) / 10_000n;
  const end = start + (paid << 128n) / liquidity;
  return (liquidity * (end - start)) / (start * end);
}

test("the first buy shown at launch matches the launch settings", () => {
  for (const tier of ["QUICK", "STANDARD"] as const) {
    for (const lamports of [10_000_000n, 125_000_000n, 1_000_000_000n, 10_000_000_000n]) {
      const shown = firstBuyTokens(lamports, tier);
      const real = fromSettings(lamports, tier);
      const gap = shown > real ? shown - real : real - shown;
      expect(gap * 10_000n < real).toBe(true);
    }
  }
});

test("filling the launch sells 79% of the supply and no more", () => {
  const most = (SUPPLY_BASE_UNITS * 79n) / 100n;
  expect(firstBuyTokens(GRADUATION_LAMPORTS.QUICK * 3n, "QUICK")).toBe(most);
  expect(firstBuyTokens(0n, "QUICK")).toBe(0n);
});
