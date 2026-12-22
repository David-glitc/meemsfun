import { expect, test } from "bun:test";
import type { Trade } from "@/lib/launchpad/types";
import { walletLines } from "./tape";

const trade = (
  wallet: string,
  side: "BUY" | "SELL",
  lamports: number,
  tokens: number,
  at: number,
): Trade => ({
  signature: `${wallet}-${at}`,
  mint: "M",
  symbol: "M",
  wallet,
  handle: null,
  side,
  tokens: String(tokens),
  lamports: String(lamports),
  at,
  copiedFrom: null,
});

test("one line per wallet, with a net at the latest price", () => {
  const lines = walletLines([
    trade("a", "BUY", 100, 1_000, 1),
    trade("b", "BUY", 200, 1_000, 2),
    trade("a", "SELL", 120, 500, 3),
    // Latest price: 300 lamports for 1,000 tokens.
    trade("c", "BUY", 300, 1_000, 4),
  ]);
  expect(lines.map(({ wallet }) => wallet)).toEqual(["c", "a", "b"]);
  const a = lines.find(({ wallet }) => wallet === "a");
  // Sold 120, still holds 500 tokens worth 150, paid 100.
  expect(a).toMatchObject({ buys: 1, sells: 1, net: 170n, tokens: 500n });
  expect(lines.find(({ wallet }) => wallet === "b")?.net).toBe(100n);
  expect(lines.find(({ wallet }) => wallet === "c")?.net).toBe(0n);
});

test("selling tokens bought before the list counts nothing as still held", () => {
  const [only] = walletLines([trade("a", "SELL", 50, 100, 1)]);
  expect(only).toMatchObject({ net: 50n, tokens: -100n });
});
