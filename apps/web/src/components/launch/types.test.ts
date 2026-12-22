import { describe, expect, test } from "bun:test";
import { guessSymbol } from "./types.ts";

describe("ticker guesses", () => {
  test("short names run together", () => {
    expect(guessSymbol("pepe moon")).toBe("PEPEMOON");
  });
  test("long names give their longest strong word", () => {
    expect(guessSymbol("My validator has better")).toBe("VALIDATOR");
    expect(guessSymbol("One green candle")).toBe("CANDLE");
  });
  test("filler is dropped, but a name of only filler still gives something", () => {
    expect(guessSymbol("the cat")).toBe("CAT");
    expect(guessSymbol("it is what it is")).toBe("WHAT");
  });
});
