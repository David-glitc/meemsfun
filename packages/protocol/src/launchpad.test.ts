import { describe, expect, test } from "bun:test";
import {
  applyFill,
  buyFeeOnTop,
  buyFeeSplit,
  EMPTY_POSITION,
  grossFromSellProceeds,
  LAMPORTS_PER_SOL,
  parseRestreamMemo,
  restreamMemo,
  restreamPrice,
  splitBuyFee,
  splitCurveTrade,
  splitRestream,
  splitTrade,
  survivalFromBuyFee,
  survivedRun,
} from "./launchpad.ts";

const MINT = "So11111111111111111111111111111111111111112";

describe("curve fees", () => {
  test("matches the worked example in docs/10-launchpad.md", () => {
    const buy = splitTrade("BUY", LAMPORTS_PER_SOL);
    expect([buy.fee, buy.protocolPart, buy.creatorPart, buy.survivalPart]).toEqual([
      29_931_250n,
      486_250n,
      5_889_000n,
      5_889_000n,
    ]);
    expect([buy.treasuryPart, buy.communityPart]).toEqual([17_667_000n, 0n]);
    const sell = splitTrade("SELL", LAMPORTS_PER_SOL);
    expect([sell.fee, sell.protocolPart, sell.treasuryPart]).toEqual([
      2_500_000n,
      500_000n,
      1_200_000n,
    ]);
  });

  test("what MEEMS earns on five million dollars of volume", () => {
    const half = 2_500_000n * 1_000_000n;
    const [buy, sell] = [splitTrade("BUY", half), splitTrade("SELL", half)];
    expect((buy.treasuryPart + sell.treasuryPart) / 1_000_000n).toBe(47_167n);
    expect((buy.survivalPart + sell.survivalPart) / 1_000_000n).toBe(15_722n);
    expect((buy.creatorPart + sell.creatorPart) / 1_000_000n).toBe(15_722n);
  });

  test("a buy never costs more than 3%, and the fee on a partial fill matches", () => {
    for (const gross of [1n, 999n, 12_345_677n, 7_000_000_001n]) {
      expect(splitTrade("BUY", gross).fee * 10_000n <= gross * 300n).toBe(true);
      const { fee } = splitBuyFee(gross);
      const again = buyFeeOnTop(gross - fee);
      expect(fee - again >= 0n && fee - again <= 1n).toBe(true);
    }
  });

  test("whatever split a creator picks, MEEMS' share does not move and the pot is right", () => {
    const standard = splitBuyFee(LAMPORTS_PER_SOL);
    for (let share = 0; share <= 4_000; share += 200) {
      const s = splitBuyFee(LAMPORTS_PER_SOL, share);
      expect(s.treasuryPart).toBe(standard.treasuryPart);
      expect(s.creatorPart + s.survivalPart + s.treasuryPart).toBe(s.fee);
      expect(survivalFromBuyFee(s.creatorPart, s.fee - s.creatorPart)).toBe(s.survivalPart);
    }
    for (const bad of [-200, 4_200, 1_234, 0.5]) {
      expect(() => buyFeeSplit(bad)).toThrow();
    }
  });

  test("the pot is worked out from what was paid, and cannot be invented", () => {
    const { fee, creatorPart, survivalPart } = splitBuyFee(LAMPORTS_PER_SOL);
    expect(survivalFromBuyFee(creatorPart, fee - creatorPart)).toBe(survivalPart);
    expect(survivalFromBuyFee(0n, fee)).toBe(survivalPart + creatorPart);
    expect(survivalFromBuyFee(LAMPORTS_PER_SOL, 0n)).toBe(0n);
    expect(survivalFromBuyFee(0n, 0n)).toBe(0n);
  });

  test("a sale's gross is recovered from what the seller received", () => {
    for (const gross of [1_000n, 999_999n, 2_345_678_901n]) {
      const found = grossFromSellProceeds(gross - splitCurveTrade(gross).fee);
      expect(found - gross >= -1n && found - gross <= 1n).toBe(true);
    }
  });

  test("conserves the fee for awkward amounts", () => {
    for (const amount of [0n, 1n, 99n, 101n, 12_345_677n, 999_999_999_999n]) {
      const s = splitCurveTrade(amount);
      const total =
        s.protocolPart + s.creatorPart + s.survivalPart + s.treasuryPart + s.communityPart;
      expect(total).toBe(s.fee);
    }
  });
});

describe("restream", () => {
  test("doubles from 0.25 SOL and stops at 8 SOL", () => {
    expect([2, 3, 4, 7, 8, 500].map(restreamPrice)).toEqual(
      [250n, 500n, 1_000n, 8_000n, 8_000n, 8_000n].map((m) => m * 1_000_000n),
    );
    expect(() => restreamPrice(1)).toThrow();
  });

  test("conserves the price", () => {
    for (const price of [1n, 3n, 250_000_001n]) {
      const s = splitRestream(price);
      expect(s.creatorPart + s.vaultTransfer).toBe(price);
    }
  });

  test("memo round-trips and rejects junk", () => {
    expect(parseRestreamMemo(restreamMemo(MINT, 2, 900))).toEqual({
      mint: MINT,
      run: 2,
      seconds: 900,
    });
    expect(parseRestreamMemo(restreamMemo(MINT, 1, 900))).toBeNull();
    expect(parseRestreamMemo(restreamMemo(MINT, 2, 901))).toBeNull();
    expect(parseRestreamMemo(`x${restreamMemo(MINT, 2, 900)}`)).toBeNull();
  });
});

describe("profit and loss", () => {
  test("uses average cost", () => {
    let p = applyFill(EMPTY_POSITION, { side: "BUY", tokens: 100n, lamports: 100n });
    p = applyFill(p, { side: "BUY", tokens: 100n, lamports: 300n });
    p = applyFill(p, { side: "SELL", tokens: 50n, lamports: 200n });
    expect(p).toEqual({ tokens: 150n, costLamports: 300n, realisedLamports: 100n });
  });

  test("never goes below zero tokens", () => {
    const p = applyFill(EMPTY_POSITION, { side: "SELL", tokens: 5n, lamports: 10n });
    expect(p).toEqual({ tokens: 0n, costLamports: 0n, realisedLamports: 10n });
  });
});

describe("survivors", () => {
  test("must hold from the halfway point to zero", () => {
    expect(survivedRun({ from: 1_500, to: null }, 1_000, 2_000)).toBe(true);
    expect(survivedRun({ from: 0, to: 2_000 }, 1_000, 2_000)).toBe(true);
    expect(survivedRun({ from: 1_501, to: null }, 1_000, 2_000)).toBe(false);
    expect(survivedRun({ from: 1_000, to: 1_999 }, 1_000, 2_000)).toBe(false);
  });
});
