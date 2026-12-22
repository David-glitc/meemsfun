"use client";

import { type ReactNode, useId } from "react";
import { formatBps } from "@/lib/format";
import { SLIPPAGES, SPEEDS, setTradePrefs, useTradePrefs } from "@/lib/prefs";

const SPEED_NAMES = { NORMAL: "Normal", FAST: "Fast" } as const;

function Segments<T extends string | number>({
  title,
  note,
  options,
  value,
  onChange,
}: {
  readonly title: string;
  readonly note: string;
  readonly options: readonly { readonly id: T; readonly label: string }[];
  readonly value: T;
  readonly onChange: (id: T) => void;
}): ReactNode {
  const name = useId();
  return (
    <fieldset className="segments">
      <legend>{title}</legend>
      <div className="segments-row num">
        {options.map(({ id, label }) => (
          <label key={id}>
            <input
              type="radio"
              className="sr-only"
              name={name}
              checked={value === id}
              onChange={() => onChange(id)}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
      <p className="quiet">{note}</p>
    </fieldset>
  );
}

/** How trades are sent. Remembered on this device, and used by every trade. */
export function TradeSettings(): ReactNode {
  const { slippageBps, speed } = useTradePrefs();
  return (
    <div className="trade-settings">
      <Segments
        title="Price wiggle room"
        note="If the price moves further than this, nothing happens."
        options={SLIPPAGES.map((bps) => ({ id: bps, label: formatBps(bps) }))}
        value={slippageBps}
        onChange={(next) => setTradePrefs({ slippageBps: next })}
      />
      <Segments
        title="Speed"
        note={
          speed === "FAST"
            ? "Bids up to 0.005 SOL to get in sooner when Solana is busy."
            : "Bids up to 0.001 SOL. Usually far less."
        }
        options={SPEEDS.map((id) => ({ id, label: SPEED_NAMES[id] }))}
        value={speed}
        onChange={(next) => setTradePrefs({ speed: next })}
      />
    </div>
  );
}

export function TradeSettingsSummary(): ReactNode {
  const { slippageBps, speed } = useTradePrefs();
  return (
    <>
      {formatBps(slippageBps)} wiggle room, {SPEED_NAMES[speed].toLowerCase()} speed
    </>
  );
}
