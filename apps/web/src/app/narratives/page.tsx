import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Sticker } from "@/components/sticker";
import { NARRATIVES } from "@/lib/narratives";

export const metadata: Metadata = {
  title: "Stories",
  description: "Six worlds a meemcoin can come from, and what tends to kill it.",
};

export default function NarrativesPage(): ReactNode {
  return (
    <div className="page">
      <header className="lead">
        <h1>Pick a story</h1>
        <p>
          A coin is a joke with a clock on it. These are places the jokes come from, how the plot
          usually goes, and what tends to kill it.
        </p>
      </header>
      <ul className="tales">
        {NARRATIVES.map((n) => (
          <li key={n.slug}>
            <Link href={`/narratives/${n.slug}`}>
              <Sticker
                name={n.art}
                size={160}
              />
              <span className="tales-words">
                <strong>{n.title}</strong>
                <span>{n.hook}</span>
                <span className="quiet">Lives {n.lifespan}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
