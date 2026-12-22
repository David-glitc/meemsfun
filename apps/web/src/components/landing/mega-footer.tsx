import Link from "next/link";
import type { ReactNode } from "react";
import { InstallButton } from "@/components/install";
import { Toy, type ToyName } from "@/components/landing/toy";
import { type Partner, POWERED_BY, WORKS_WITH } from "@/components/logos";
import { liveSocials, RESOURCE_LINKS } from "@/components/more-links";
import { runPit } from "@/lib/pit";

const PIT: readonly { readonly name: ToyName; readonly size: "big" | "mid" | "small" }[] = [
  { name: "cat", size: "big" },
  { name: "dog", size: "big" },
  { name: "coin", size: "mid" },
  { name: "frog", size: "big" },
  { name: "clock", size: "mid" },
  { name: "crown", size: "small" },
];

const COLUMNS = [
  {
    title: "Do",
    links: [
      { href: "/launch", label: "Launch" },
      { href: "/markets", label: "The wall" },
      { href: "/board", label: "The board" },
      { href: "/earn", label: "Earn" },
      { href: "/graveyard", label: "The graveyard" },
    ],
  },
  {
    title: "Read",
    links: [
      { href: "/trust", label: "What you are trusting" },
      { href: "/narratives", label: "Stories" },
      { href: "/meem", label: "$MEEMS" },
      { href: "/brand", label: "Brand and logos" },
      { href: "/agents", label: "Agents and MCP" },
    ],
  },
  { title: "More", links: RESOURCE_LINKS },
] as const;

function LogoWall({
  title,
  partners,
}: {
  readonly title: string;
  readonly partners: readonly Partner[];
}): ReactNode {
  return (
    <section className="logo-wall">
      <h3>{title}</h3>
      <ul>
        {partners.map(({ name, icon: Icon }) => (
          <li key={name}>
            <span className="logo-mark">
              <Icon size={64} />
            </span>
            <span>{name}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The end of the landing page: one last ask, the logo wall, and a pit of toys to throw about. */
export function MegaFooter(): ReactNode {
  return (
    <footer className="mega">
      <div className="mega-ask">
        <h2>You already have the meem.</h2>
        <div className="hero-do">
          <Link
            href="/launch"
            className="btn btn-primary btn-big"
          >
            Launch it
          </Link>
          <InstallButton className="btn btn-big" />
        </div>
      </div>

      <div className="mega-logos">
        <LogoWall
          title="Powered by"
          partners={POWERED_BY}
        />
        <LogoWall
          title="Works with"
          partners={WORKS_WITH}
        />
      </div>

      <div className="mega-links">
        {[
          ...COLUMNS,
          ...(liveSocials().length > 0 ? [{ title: "Follow", links: liveSocials() }] : []),
        ].map(({ title, links }) => (
          <nav
            key={title}
            aria-label={title}
          >
            <h3>{title}</h3>
            {links.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
              >
                {label}
              </Link>
            ))}
          </nav>
        ))}
        <p className="mega-fine">
          MEEMS runs the clock, closes trading here at zero and signs the payouts. Solana does not
          enforce those. Meemcoins can go to nothing, and you may not find a buyer when you want
          one.
        </p>
      </div>

      <div
        className="pit"
        ref={runPit}
        aria-hidden="true"
      >
        {/* biome-ignore lint/performance/noImgElement: a vector, already as small as it gets */}
        <img
          src="/assets/art/logo.svg"
          alt=""
          className="pit-word"
          width={544}
          height={80}
          loading="lazy"
          draggable={false}
        />
        {PIT.map(({ name, size }) => (
          <div
            key={name}
            className="pit-toy"
            data-toy
            data-size={size}
          >
            <Toy
              name={name}
              sizes="(min-width: 900px) 20vw, 36vw"
            />
          </div>
        ))}
      </div>
    </footer>
  );
}
