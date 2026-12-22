"use client";

/**
 * What the person is waiting for right now, if anything.
 * An open sheet sits above everything else on the page, including the approval window that Privy
 * draws. So while this holds a label, sheets step aside; the small wait notice never blocks.
 */
import { useSyncExternalStore } from "react";

let label: string | null = null;
const listeners = new Set<() => void>();

export function currentWait(): string | null {
  return label;
}

function set(next: string | null): void {
  label = next;
  for (const listener of listeners) {
    listener();
  }
}

/** Changes the words on a waiting screen that is already up. Does nothing without one. */
export function say(next: string): void {
  if (label !== null) {
    set(next);
  }
}

/** Shows the non-blocking notice until the task ends. Inside another wait, the outer one keeps its words. */
export async function waitFor<T>(words: string, task: () => Promise<T>): Promise<T> {
  if (label !== null) {
    return task();
  }
  set(words);
  try {
    return await task();
  } finally {
    set(null);
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useWait(): string | null {
  return useSyncExternalStore(subscribe, currentWait, () => null);
}
