import type { CurveTier } from "@meems/protocol/launchpad";
import { type CurveConfigReport, verifyCurveConfig as verifyOn } from "./curve.ts";
import { getConnection } from "./rpc.ts";

/** Reads a config through our RPC and compares it with the published terms. */
export async function verifyCurveConfig(input: {
  readonly config: string;
  readonly tier: CurveTier;
  readonly treasuryVault: string;
}): Promise<CurveConfigReport> {
  const { ok, checks } = await verifyOn(getConnection(), input);
  return { ok, checks };
}
