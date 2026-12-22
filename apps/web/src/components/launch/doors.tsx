"use client";

import type { ReactNode } from "react";
import { Toy } from "@/components/landing/toy";
import type { Mode } from "@/components/launch/types";

/** The only question on the first screen. A file dropped anywhere skips straight past it. */
export function Doors({ onPick }: { readonly onPick: (mode: Mode) => void }): ReactNode {
  return (
    <div className="step">
      <h1 className="step-title">Pick your launch.</h1>
      <div className="doors">
        <button
          type="button"
          className="door"
          data-mode="MEEM"
          onClick={() => onPick("MEEM")}
        >
          <span className="door-words">
            <strong>A meem</strong>
            <span>A post, a picture, a joke. Live in a minute.</span>
          </span>
          <Toy
            name="cat"
            eager
          />
        </button>
        <button
          type="button"
          className="door"
          data-mode="STARTUP"
          onClick={() => onPick("STARTUP")}
        >
          <span className="door-words">
            <strong>A startup</strong>
            <span>Your product, your fees, your deadline.</span>
          </span>
          <Toy
            name="gem"
            eager
          />
        </button>
      </div>
    </div>
  );
}
