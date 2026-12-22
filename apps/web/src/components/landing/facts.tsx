import { CURVE_FEE_BPS } from "@meems/protocol/launchpad";
import Link from "next/link";
import type { ReactNode } from "react";
import { Toy, type ToyName } from "@/components/landing/toy";

const FACTS: readonly {
  readonly toy: ToyName;
  readonly title: string;
  readonly text: string;
  readonly href: string;
  readonly cta: string;
}[] = [
  {
    toy: "dog",
    title: "We don't charge you to sell.",
    text: `The exchange keeps its ${Number(CURVE_FEE_BPS) / 100}%.`,
    href: "/trust",
    cta: "See every fee",
  },
  {
    toy: "clock",
    title: "The end is on the label.",
    text: "The creator sets it once, at launch, and can't move it.",
    href: "/launch",
    cta: "Pick a clock",
  },
  {
    toy: "skull",
    title: "No presale. No team bag.",
    text: "Creators can't print more or pull the money behind the coin.",
    href: "/trust",
    cta: "What we can't promise",
  },
  {
    toy: "crown",
    title: "Last one standing is King.",
    text: "One crown a coin. It stays on your profile.",
    href: "/board",
    cta: "See the board",
  },
];

export function Facts(): ReactNode {
  return (
    <section
      className="facts-wall"
      aria-label="Why MEEMS"
    >
      {FACTS.map(({ toy, title, text, href, cta }) => (
        <Link
          key={toy}
          href={href}
          className="fact"
          data-toy={toy}
          data-scene="pass"
        >
          <h2>{title}</h2>
          <p>{text}</p>
          <span className="fact-go">{cta}</span>
          <Toy name={toy} />
        </Link>
      ))}
    </section>
  );
}
