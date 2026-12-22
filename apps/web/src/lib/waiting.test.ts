import { expect, test } from "bun:test";
import { currentWait, say, waitFor } from "./waiting.ts";

test("the waiting notice follows the task and clears when it ends", async () => {
  say("ignored");
  expect(currentWait()).toBeNull();
  const result = await waitFor("Approve", async () => {
    expect(currentWait()).toBe("Approve");
    say("Saving");
    await waitFor("inner", async () => expect(currentWait()).toBe("Saving"));
    expect(currentWait()).toBe("Saving");
    return 7;
  });
  expect(result).toBe(7);
  expect(currentWait()).toBeNull();
});

test("a declined approval clears the waiting notice, so the sheet comes back", async () => {
  await expect(
    waitFor("Approve", async () => {
      throw new Error("declined");
    }),
  ).rejects.toThrow("declined");
  expect(currentWait()).toBeNull();
});
