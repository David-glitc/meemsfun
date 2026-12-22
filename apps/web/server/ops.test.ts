import { expect, test } from "bun:test";
import { assertAlive } from "../src/lib/solana/swap.ts";
import { checkServices, Ops } from "./ops.ts";
import { memoryDb } from "./testing.ts";

test("health remembers when a state began and reports only changes", () => {
  const ops = new Ops(memoryDb());
  const up = { service: "solana", ok: true, detail: "200" };
  const down = { service: "solana", ok: false, detail: "429" };
  expect(ops.saveHealth([up], 100)).toEqual([]);
  expect(ops.saveHealth([down], 400)).toEqual([down]);
  expect(ops.saveHealth([down], 700)).toEqual([]);
  expect(ops.health()).toMatchObject([{ ok: false, since: 400, at: 700 }]);
  expect(ops.saveHealth([up], 1_000)).toEqual([up]);
});

test("a service that never answers is down, not an exception", async () => {
  const checks = await checkServices(
    () => Promise.reject(new Error("x")),
    "https://rpc",
    undefined,
  );
  expect(checks.map((c) => c.ok)).toEqual([false, false]);
});

test("events are counted per day", () => {
  const ops = new Ops(memoryDb());
  ops.count("trade", 1_800_000_000);
  ops.count("trade", 1_800_000_001);
  expect(ops.report(1_800_000_002).events).toMatchObject([{ name: "trade", count: 2 }]);
});

test("the app builds no trade once the clock is at zero", () => {
  const run = { number: 1, startedAt: 0, endsAt: 900 };
  const coin = { venue: "MEEMS", alive: true, run } as const;
  const at = (seconds: number) => () =>
    assertAlive(coin as unknown as Parameters<typeof assertAlive>[0], seconds * 1_000);
  expect(at(899)).not.toThrow();
  expect(at(900)).toThrow("closed at zero");
  expect(() => assertAlive({ venue: "PUMP", alive: true, run: null })).not.toThrow();
});
