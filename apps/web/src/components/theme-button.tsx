"use client";

import type { ReactNode } from "react";
import { setTheme, useTheme } from "@/lib/theme";

const SUN =
  "M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4";
const MOON = "M20 14.2A8.3 8.3 0 0 1 9.800 4a8.300 8.300 0 1 0 10.200 10.200z";

/** Light or dark, one tap, signed in or not. It shows what you would switch to. */
export function ThemeButton(): ReactNode {
  const light = useTheme() === "light";
  return (
    <button
      type="button"
      className="top-icon"
      aria-label={light ? "Switch to dark mode" : "Switch to light mode"}
      onClick={() => setTheme(light ? "dark" : "light")}
    >
      <svg
        viewBox="0 0 24 24"
        width={20}
        height={20}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={light ? MOON : SUN} />
      </svg>
    </button>
  );
}
