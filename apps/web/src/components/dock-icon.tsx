import type { ReactNode } from "react";

const PATHS = {
  wall: "M3.5 4h7.5v9H3.5zM13.5 4h7v6h-7zM13.5 12.5h7V20h-7zM3.5 15.5h7.5V20H3.5z",
  board: "M4 18.5 3.5 8.5l4.7 3.7L12 5.5l3.8 6.7 4.7-3.7-.5 10z",
  launch: "M12 4.5v15M4.5 12h15",
  graveyard: "M6 20v-8.5a6 6 0 0 1 12 0V20M3.5 20h17M9.5 11.5h5M12 9v5.5",
  earn: "M4.5 10h15l-1.2 8.2a2 2 0 0 1-2 1.8H7.7a2 2 0 0 1-2-1.8zM3.5 10h17M12 7.2a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8z",
  you: "M12 11a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5zM5 20c.7-3.4 3.4-5.25 7-5.25s6.3 1.85 7 5.25",
} as const;

export type DockIconName = keyof typeof PATHS;

export function DockIcon({
  name,
  size = 20,
}: {
  readonly name: DockIconName;
  readonly size?: number;
}): ReactNode {
  return (
    <svg
      className="dock-icon"
      data-icon={name}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
