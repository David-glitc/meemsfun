import { describe, expect, test } from "bun:test";
import { explainFailure } from "./errors.ts";

describe("explainFailure", () => {
  test("keeps the network's reason when it is not one we know", () => {
    const send =
      "Simulation failed. \nMessage: Transaction simulation failed: Transaction signature verification failure. \nLogs: \n[]. ";
    expect(explainFailure(send)).toBe(
      "Solana rejected this transaction: Transaction signature verification failure. Nothing was sent.",
    );
  });

  test("shows an instruction error as the network gave it", () => {
    expect(explainFailure({ InstructionError: [2, { Custom: 6004 }] })).toBe(
      'Solana rejected this transaction: {"InstructionError":[2,{"Custom":6004}]}. Nothing was sent.',
    );
  });

  test("still uses the plain sentence for causes we know", () => {
    expect(explainFailure("Transaction simulation failed: Blockhash not found")).toBe(
      "This took too long to sign. Try again.",
    );
  });
});
