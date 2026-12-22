"use client";

import type { ReactNode } from "react";
import { playScenes } from "@/lib/scenes";

/** Hands the page to lib/scenes.ts once it is on screen. */
export function Scenes({ children }: { readonly children: ReactNode }): ReactNode {
  return (
    <div
      className="landing"
      ref={playScenes}
    >
      {children}
    </div>
  );
}
