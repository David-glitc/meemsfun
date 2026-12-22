import Link from "next/link";
import type { ReactNode } from "react";
import { POWERED_BY } from "@/components/logos";

/** Public repository, litepaper and film. The film plays on the landing page. */
export const REPO_URL = "https://github.com/David-glitc/meemsfun";

/** MEEMS' own accounts. Each one shows in the footer only once it has a real address. */
export const SOCIALS: readonly { readonly label: string; readonly href: string | null }[] = [
  { label: "X", href: null },
  { label: "Telegram", href: null },
  { label: "Discord", href: null },
];

export const RESOURCE_LINKS = [
  { href: "/deck", label: "Pitch deck" },
  { href: "/#story-title", label: "Demo film" },
  { href: `${REPO_URL}/blob/main/docs/litepaper.md`, label: "Litepaper" },
  { href: REPO_URL, label: "GitHub" },
  { href: "/stake", label: "Stake $MEEMS" },
  { href: "/ambassadors", label: "Ambassadors" },
] as const;

export const FOOTER_LINKS = [
  { href: "/narratives", label: "Stories" },
  { href: "/graveyard", label: "Graveyard" },
  { href: "/meem", label: "$MEEMS" },
  { href: "/brand", label: "Brand and logos" },
  { href: "/agents", label: "Agents and MCP" },
  { href: "/trust", label: "What you are trusting" },
  { href: "/settings", label: "Preferences" },
] as const;

/** The socials that have a real address, as footer links. */
export function liveSocials(): readonly { readonly href: string; readonly label: string }[] {
  return SOCIALS.flatMap(({ label, href }) => (href ? [{ label, href }] : []));
}

/** What the footer holds on a big screen. Phones have no footer, so it lives in Preferences. */
export function MoreLinks(): ReactNode {
  return (
    <section
      className="more"
      aria-labelledby="more-title"
    >
      <h2 id="more-title">More</h2>
      <nav aria-label="More">
        {FOOTER_LINKS.filter(({ href }) => href !== "/settings").map(({ href, label }) => (
          <Link
            key={href}
            href={href}
          >
            {label}
          </Link>
        ))}
      </nav>
      <p className="quiet">Powered by {POWERED_BY.map(({ name }) => name).join(", ")}</p>
    </section>
  );
}
