import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { FullGraveyard } from "@/components/graveyard";

export const metadata: Metadata = {
  title: "The Graveyard",
  description:
    "Meemcoins whose clock hit zero. Trading closes at zero on MEEMS, and the holders who stayed share the pot.",
};

export default function GraveyardPage(): ReactNode {
  return (
    <div className="page graveyard">
      <header className="lead">
        <h1>The Graveyard</h1>
        <p>
          When a meemcoin&apos;s clock hits zero, trading closes on MEEMS and it moves here for
          good.
        </p>
      </header>
      <FullGraveyard />
      <section
        className="wheel"
        aria-labelledby="wheel-title"
      >
        <h2 id="wheel-title">One ends. The next one starts.</h2>
        <ol>
          <li>
            <strong>Zero</strong>
            <span>Trading closes on MEEMS.</span>
          </li>
          <li>
            <strong>Split</strong>
            <span>Whoever stayed shares the pot.</span>
          </li>
          <li>
            <strong>Crown</strong>
            <span>The longest holder keeps it on their page.</span>
          </li>
          <li>
            <strong>Again</strong>
            <span>New meem. New clock.</span>
          </li>
        </ol>
        <div className="row">
          <Link
            href="/launch"
            className="btn btn-primary btn-big"
          >
            Start the next one
          </Link>
          <Link
            href="/markets"
            className="btn btn-big"
          >
            Find one ticking
          </Link>
        </div>
        <p className="quiet">
          At zero, trading here closes. The token still exists on Solana.{" "}
          <Link
            href="/trust"
            className="inline-link"
          >
            What you are trusting
          </Link>
        </p>
      </section>
    </div>
  );
}
