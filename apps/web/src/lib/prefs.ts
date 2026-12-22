"use client";

import { deviceStore } from "@/lib/device-store";

export const SLIPPAGES = [50, 100, 300] as const;
export const SPEEDS = ["NORMAL", "FAST"] as const;

export type TradePrefs = {
  readonly slippageBps: (typeof SLIPPAGES)[number];
  readonly speed: (typeof SPEEDS)[number];
};

const BLANK: TradePrefs = { slippageBps: 100, speed: "NORMAL" };

const store = deviceStore("meems:trade:v1", BLANK, (stored) => {
  const saved = typeof stored === "object" && stored !== null ? stored : {};
  return {
    slippageBps:
      SLIPPAGES.find((bps) => "slippageBps" in saved && saved.slippageBps === bps) ??
      BLANK.slippageBps,
    speed: SPEEDS.find((speed) => "speed" in saved && saved.speed === speed) ?? BLANK.speed,
  };
});

export const useTradePrefs = store.use;
export const setTradePrefs = (change: Partial<TradePrefs>): void =>
  store.set({ ...store.get(), ...change });
