import { expect, test } from "bun:test";
import { amountFor, formatUsd, moneyText, parseTokens, scaleDecimal, usdOf } from "./money.ts";

const SOL = { price: scaleDecimal("58.3290686055", 12), decimals: 9 };

test("dollars and SOL convert without floating point", () => {
  expect(SOL.price).toBe(58_329_068_605_500n);
  expect(usdOf(1_000_000_000n, SOL)).toBe(58_329_068n);
  const spend = amountFor(25_000_000n, SOL) ?? 0n;
  expect(spend).toBe(428_602_763n);
  const back = usdOf(spend, SOL) ?? 0n;
  expect(back <= 25_000_000n && back > 24_999_000n).toBe(true);
  expect(usdOf(5n, { price: null, decimals: 9 })).toBeNull();
});

test("a cheap token keeps its price", () => {
  const bonk = { price: scaleDecimal("0.0000123", 12), decimals: 5 };
  expect(usdOf(100_000_00000n, bonk)).toBe(1_230_000n);
  expect(amountFor(1_230_000n, bonk)).toBe(100_000_00000n);
});

test("money reads as dollars first and falls back to SOL", () => {
  expect(formatUsd(0n)).toBe("$0");
  expect(formatUsd(5_000n)).toBe("<$0.01");
  expect(formatUsd(12_400_000n)).toBe("$12.40");
  expect(formatUsd(-12_000_000n)).toBe("-$12");
  expect(formatUsd(1_240_990_000n)).toBe("$1,240");
  expect(formatUsd(3_200_000_000_000n)).toBe("$3.2M");
  expect(moneyText(1_000_000_000n, SOL.price, true)).toBe("+$58.32");
  expect(moneyText(1_500_000_000n, null)).toBe("1.5 SOL");
});

test("the token feed is read carefully", () => {
  const row = (attributes: unknown) => ({ attributes });
  expect(
    parseTokens({
      data: [
        row({ address: "A", symbol: "USDC", name: "USD Coin", decimals: 6, price_usd: "1.00" }),
        row({ address: "B", symbol: "X", decimals: 6, price_usd: null, image_url: "javascript:1" }),
        row({ symbol: "no address" }),
      ],
    }),
  ).toEqual([
    { mint: "A", symbol: "USDC", name: "USD Coin", decimals: 6, icon: null, price: 10n ** 12n },
    { mint: "B", symbol: "X", name: "X", decimals: 6, icon: null, price: null },
  ]);
  expect(parseTokens(null)).toEqual([]);
});
