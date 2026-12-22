"use client";

import type { ReactNode } from "react";
import type { Extras } from "@/components/launch/types";

const LINKS = [
  { key: "website", label: "Website", placeholder: "acme.com" },
  { key: "twitter", label: "X", placeholder: "@handle" },
  { key: "telegram", label: "Telegram", placeholder: "t.me/group" },
] as const;

/** Everything most launches never need, opened in place under its row. */
export function ExtrasPanel({
  extras,
  onExtras,
}: {
  readonly extras: Extras;
  readonly onExtras: (extras: Extras) => void;
}): ReactNode {
  return (
    <div className="extras extras-inline">
      {LINKS.map(({ key, label, placeholder }) => (
        <label key={key}>
          <span>{label}</span>
          <input
            autoComplete="off"
            autoCapitalize="none"
            maxLength={100}
            placeholder={placeholder}
            value={extras[key]}
            onChange={(event) => onExtras({ ...extras, [key]: event.target.value })}
          />
        </label>
      ))}
    </div>
  );
}
