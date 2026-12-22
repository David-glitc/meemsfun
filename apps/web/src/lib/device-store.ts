import { useSyncExternalStore } from "react";

/** One JSON value kept on this device. `parse` turns whatever was stored into something safe. */
export function deviceStore<T>(key: string, blank: T, parse: (stored: unknown) => T) {
  const listeners = new Set<() => void>();
  let value: T | null = null;

  const get = (): T => {
    if (value === null) {
      try {
        value = parse(JSON.parse(window.localStorage.getItem(key) ?? "null"));
      } catch {
        value = blank;
      }
    }
    return value;
  };
  const set = (next: T): void => {
    value = next;
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Storage can be blocked. The choice still holds until the tab closes.
    }
    for (const listener of listeners) {
      listener();
    }
  };
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return { get, set, use: (): T => useSyncExternalStore(subscribe, get, () => blank) };
}
