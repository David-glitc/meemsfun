"use client";

import { RUN_SECONDS, type RunTier } from "@meems/protocol/launchpad";
import { type ReactNode, useId } from "react";
import { useNowSeconds } from "@/lib/clock";
import { formatUtc } from "@/lib/format";

export type RunTierOption = {
  readonly tier: RunTier;
  readonly name: string;
  readonly duration: string;
  readonly note: string;
};

export const RUN_TIER_OPTIONS: readonly RunTierOption[] = [
  {
    tier: "FLASH",
    name: "Flash",
    duration: "15m",
    note: "Gone before the kettle boils twice.",
  },
  {
    tier: "HOUR",
    name: "Hour",
    duration: "1h",
    note: "A lunch break with a deadline.",
  },
  {
    tier: "SPRINT",
    name: "Sprint",
    duration: "4h",
    note: "One evening. Fast hands only.",
  },
  {
    tier: "HALFDAY",
    name: "Half day",
    duration: "12h",
    note: "Morning to night.",
  },
  {
    tier: "DAILY",
    name: "Daily",
    duration: "24h",
    note: "Every time zone gets a turn.",
  },
  {
    tier: "THREEDAY",
    name: "Weekend",
    duration: "3d",
    note: "Friday to Monday.",
  },
  {
    tier: "WEEKLY",
    name: "Weekly",
    duration: "7d",
    note: "A long time for a joke.",
  },
  {
    tier: "MONTHLY",
    name: "Monthly",
    duration: "30d",
    note: "Long enough to become a lifestyle.",
  },
  {
    tier: "SEASON",
    name: "Season",
    duration: "90d",
    note: "A full cultural quarter on the clock.",
  },
  {
    tier: "ANNUAL",
    name: "Annual",
    duration: "365d",
    note: "One full orbit around the sun.",
  },
];

export function formatRunTierPill(tier: RunTier): string {
  const option = RUN_TIER_OPTIONS.find((item) => item.tier === tier);
  return option ? `${option.name.toUpperCase()} · ${option.duration.toUpperCase()}` : tier;
}

type RunPickerProps = {
  readonly value: RunTier;
  readonly onChange: (tier: RunTier) => void;
  readonly disabled?: boolean;
};

/** How long a meemcoin lives, chosen as named duration pills with accessible radios underneath. */
export function RunPicker({ value, onChange, disabled = false }: RunPickerProps): ReactNode {
  const name = useId();
  const now = useNowSeconds();
  const selected = RUN_TIER_OPTIONS.find((item) => item.tier === value) ?? RUN_TIER_OPTIONS[1];

  return (
    <fieldset
      className="run"
      disabled={disabled}
    >
      <legend>How long does it live?</legend>
      <div className="run-pills">
        {RUN_TIER_OPTIONS.map((option) => {
          const active = option.tier === value;
          return (
            <label
              key={option.tier}
              className="run-pill"
              data-on={active}
            >
              <input
                type="radio"
                name={name}
                className="sr-only"
                checked={active}
                onChange={() => onChange(option.tier)}
              />
              <span className="run-pill-name">{option.name}</span>
              <span
                className="run-pill-dot"
                aria-hidden="true"
              >
                ·
              </span>
              <span className="run-pill-dur num">{option.duration}</span>
            </label>
          );
        })}
      </div>
      <p className="run-note">
        <span>{selected?.note}</span>{" "}
        {now !== null && (
          <span className="quiet num">
            Ends {formatUtc(now + RUN_SECONDS[value])} if launched now.
          </span>
        )}
      </p>
    </fieldset>
  );
}
