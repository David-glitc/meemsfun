"use client";

import {
  CREATOR_AND_POT_BPS,
  CREATOR_SHARE_STEP_BPS,
  creatorPercent,
} from "@meems/protocol/launchpad";
import { type CSSProperties, type ReactNode, useId } from "react";
import { FeeFlow } from "@/components/fee-flow";

const PRESETS = [
  { label: "All to survivors", share: 0 },
  { label: "Split it even", share: 2_000 },
  { label: "Mostly me", share: 3_200 },
] as const;

/** The creator shares their fees with the people who hold to zero. */
export function FeeSplitter({
  value,
  onChange,
  disabled = false,
}: {
  readonly value: number;
  readonly onChange: (creatorShareBps: number) => void;
  readonly disabled?: boolean;
}): ReactNode {
  const id = useId();
  const percent = creatorPercent(value);
  return (
    <fieldset
      className="fee-split"
      disabled={disabled}
    >
      <legend>Who gets your fees?</legend>
      <div className="fee-presets">
        {PRESETS.map(({ label, share }) => (
          <button
            key={label}
            type="button"
            aria-pressed={value === share}
            onClick={() => onChange(share)}
          >
            {label}
          </button>
        ))}
      </div>
      <FeeFlow
        creatorShareBps={value}
        creator="You"
      />
      <label
        htmlFor={id}
        className="sr-only"
      >
        How much you keep
      </label>
      <input
        id={id}
        type="range"
        className="fee-slider"
        min={0}
        max={CREATOR_AND_POT_BPS}
        step={CREATOR_SHARE_STEP_BPS}
        value={value}
        aria-valuetext={`You ${percent}%, survivors ${100 - percent}%`}
        style={{ "--fill": `${percent}%` } as CSSProperties}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
      <p className="quiet">For every $100 bought here. We charge nothing on sells.</p>
    </fieldset>
  );
}
