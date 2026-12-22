"use client";

import { useSyncExternalStore } from "react";

const QUERY = "(min-width: 860px)";

/** True when the coin page has room for its trade column. Matches the breakpoint in coin.css. */
export const useWide = (): boolean =>
  useSyncExternalStore(
    (listener) => {
      const media = window.matchMedia(QUERY);
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    },
    () => window.matchMedia(QUERY).matches,
    () => true,
  );
