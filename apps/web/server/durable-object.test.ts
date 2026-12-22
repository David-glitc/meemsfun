import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { LaunchpadObject } from "./durable-object.ts";

test("the one alarm keeps running, checks health every five minutes and survives an outage", async () => {
  const sqlite = new Database(":memory:");
  const alarms: number[] = [];
  const storage = {
    sql: {
      exec: (query: string, ...params: unknown[]) => ({
        toArray: () => sqlite.query(query).all(...(params as never[])) as never[],
      }),
    },
    transactionSync: <T>(work: () => T): T => work(),
    setAlarm: async (time: number) => void alarms.push(time),
  };
  const realFetch = globalThis.fetch;
  const realNow = Date.now;
  let now = 1_800_000_000_000;
  let calls = 0;
  Date.now = () => now;
  globalThis.fetch = Object.assign(
    async () => {
      calls += 1;
      throw new Error("offline");
    },
    { preconnect: () => undefined },
  );
  try {
    const object = new LaunchpadObject({ storage }, {} as never);
    expect(alarms.at(-1)).toBe(now + 1_000);
    now += 1_000;
    await object.alarm();
    expect(calls).toBe(2);
    expect(alarms.at(-1)).toBe(now + 300_000);
    now += 10_000;
    await object.alarm();
    expect(calls).toBe(2);
    const health = await object.fetch(new Request("https://x/internal/health"));
    expect(await health.json()).toMatchObject([{ ok: false }, { ok: false }]);
  } finally {
    globalThis.fetch = realFetch;
    Date.now = realNow;
  }
});
