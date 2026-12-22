import { describe, expect, test } from "bun:test";
import type { Trade } from "@/lib/launchpad/types";
import { standing } from "./position";

const trade = (
  wallet: string,
  side: "BUY" | "SELL",
  lamports: number,
  tokens: number,
  at: number,
): Trade => ({
  signature: `${wallet}${at}`,
  mint: "m",
  symbol: "M",
  wallet,
  handle: null,
  side,
  lamports: String(lamports),
  tokens: String(tokens),
  at,
  copiedFrom: null,
});

describe("a wallet's position", () => {
  test("worth and profit come from the latest price", () => {
    // Bought 100 tokens for 1,000; someone else then pays 30 for 1 token.
    const mine = standing(
      [trade("me", "BUY", 1_000, 100, 1), trade("you", "BUY", 30, 1, 2)],
      "me",
      null,
    );
    expect(mine?.held).toBe(100n);
    expect(mine?.worth).toBe(3_000n);
    expect(mine?.pnl).toBe(2_000n);
    expect(mine?.pnlBps).toBe(20_000n);
  });
  test("the chain's balance wins over the trade count", () => {
    const mine = standing([trade("me", "BUY", 1_000, 100, 1)], "me", 40n);
    expect(mine?.held).toBe(40n);
    expect(mine?.worth).toBe(400n);
    expect(mine?.pnl).toBe(-600n);
  });
  test("a wallet with no trades and nothing held has no position", () => {
    expect(standing([trade("you", "BUY", 1, 1, 1)], "me", 0n)).toBeNull();
  });
});
