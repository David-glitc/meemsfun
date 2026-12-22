"use client";

import { useSyncExternalStore } from "react";

/**
 * Single module-level one-second clock (rules/frontend.md section 2). The server snapshot is null,
 * so static pages render absolute times first and become live after hydration.
 */
const listeners = new Set<() => void>();
let intervalId: ReturnType<typeof setInterval> | null = null;
let currentSecond = Math.floor(Date.now() / 1_000);

function emit(): void {
  currentSecond = Math.floor(Date.now() / 1_000);
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  if (intervalId === null) {
    currentSecond = Math.floor(Date.now() / 1_000);
    intervalId = setInterval(emit, 1_000);
  }
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0 && intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
    }
  };
}

/** Current Unix time in seconds, or null while the page is still static. */
export function useNowSeconds(): number | null {
  return useSyncExternalStore(
    subscribe,
    () => currentSecond,
    () => null,
  );
}

export type Life = {
  /** 0 at the start of the run, 1 at zero. */
  readonly elapsed: number;
  readonly remaining: number | null;
  readonly phase: "running" | "ending" | "ended";
};

/** Where a run is right now. The final tenth is "ending", the only time ember is used. */
export function lifeAt(startsAt: number, endsAt: number, alive: boolean, now: number | null): Life {
  if (!alive || (now !== null && now >= endsAt)) {
    return { elapsed: 1, remaining: 0, phase: "ended" };
  }
  if (now === null) {
    return { elapsed: 0, remaining: null, phase: "running" };
  }
  const elapsed = Math.min(1, Math.max(0, (now - startsAt) / Math.max(1, endsAt - startsAt)));
  return { elapsed, remaining: endsAt - now, phase: elapsed >= 0.9 ? "ending" : "running" };
}
