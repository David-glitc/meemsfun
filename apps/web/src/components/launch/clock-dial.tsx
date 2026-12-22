"use client";

import { RUN_SECONDS, type RunTier } from "@meems/protocol/launchpad";
import { type CSSProperties, type PointerEvent, type ReactNode, useId } from "react";
import { Toy } from "@/components/landing/toy";
import { RUN_TIER_OPTIONS } from "@/components/run-picker";
import { useNowSeconds } from "@/lib/clock";
import { formatUtc } from "@/lib/format";

const WORDS: Readonly<Record<RunTier, string>> = {
  FLASH: "15 minutes",
  HOUR: "1 hour",
  SPRINT: "4 hours",
  HALFDAY: "12 hours",
  DAILY: "1 day",
  THREEDAY: "3 days",
  WEEKLY: "1 week",
  MONTHLY: "30 days",
  SEASON: "90 days",
  ANNUAL: "1 year",
};
const COUNT = RUN_TIER_OPTIONS.length;

/** Turn the clock to choose how long the coin lives. The slider under it does the same job. */
export function ClockDial({
  value,
  onChange,
  disabled,
}: {
  readonly value: RunTier;
  readonly onChange: (tier: RunTier) => void;
  readonly disabled: boolean;
}): ReactNode {
  const id = useId();
  const now = useNowSeconds();
  const at = RUN_TIER_OPTIONS.findIndex(({ tier }) => tier === value);
  const pick = (index: number): void => {
    const option = RUN_TIER_OPTIONS[index];
    if (option && option.tier !== value) {
      onChange(option.tier);
    }
  };
  const turn = (event: PointerEvent<HTMLDivElement>): void => {
    if (disabled || event.buttons === 0) {
      return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left - box.width / 2;
    const y = event.clientY - box.top - box.height / 2;
    const turned = (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1;
    pick(Math.min(COUNT - 1, Math.round(turned * COUNT)));
  };
  return (
    <div
      className="dial"
      style={{ "--turn": at / COUNT } as CSSProperties}
    >
      <div
        className="dial-face"
        aria-hidden="true"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          turn(event);
        }}
        onPointerMove={turn}
      >
        <Toy
          name="dial"
          eager
          sizes="200px"
        />
        <span className="dial-hand" />
      </div>
      <div className="dial-words">
        <label htmlFor={id}>It lives for</label>
        <output
          htmlFor={id}
          className="num"
        >
          {WORDS[value]}
        </output>
        <span className="quiet num">
          {now === null ? "Then trading closes." : `Closes ${formatUtc(now + RUN_SECONDS[value])}`}
        </span>
        <input
          id={id}
          type="range"
          className="fee-slider"
          min={0}
          max={COUNT - 1}
          step={1}
          value={at}
          disabled={disabled}
          aria-valuetext={WORDS[value]}
          style={{ "--fill": `${(at / (COUNT - 1)) * 100}%` } as CSSProperties}
          onChange={(event) => pick(event.target.valueAsNumber)}
        />
      </div>
    </div>
  );
}
