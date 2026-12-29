import Link from "next/link";
import type { ReactNode } from "react";

const MENU = [
  { href: "/earn", label: "Earn" },
  { href: "/board", label: "Board" },
  { href: "/earn#stake", label: "Stake $MEEMS" },
  { href: "/ambassadors", label: "Ambassadors" },
  { href: "/deck", label: "Pitch deck" },
  { href: "/litepaper.pdf", label: "Litepaper" },
  { href: "/trust", label: "Trust" },
  { href: "/settings", label: "Preferences" },
] as const;

/** A native popover: it closes on Escape and on an outside tap without any script of ours. */
export function MoreMenu(): ReactNode {
  return (
    <>
      <button
        type="button"
        className="more-button"
        popoverTarget="more-menu"
        aria-label="More pages"
      >
        <span aria-hidden="true">⋯</span>
      </button>
      <nav
        id="more-menu"
        popover="auto"
        className="more-menu"
        aria-label="More pages"
      >
        {MENU.map(({ href, label }) =>
          href.endsWith(".pdf") ? (
            <a
              key={href}
              href={href}
            >
              {label}
            </a>
          ) : (
            <Link
              key={href}
              href={href}
            >
              {label}
            </Link>
          ),
        )}
      </nav>
    </>
  );
}
