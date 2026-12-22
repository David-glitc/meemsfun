import Link from "next/link";
import type { ReactNode } from "react";
import { Toy, type ToyName } from "@/components/landing/toy";

/** Back to front. Where each one stands and how far it flies is in landing.css, by name. */
const CROWD: readonly ToyName[] = ["coin", "cat", "dog", "clock"];

export function Hero(): ReactNode {
  return (
    <section
      className="hero"
      data-scene="pin"
    >
      <div className="hero-stage">
        <h1 className="hero-title">
          <span>Hold to zero.</span> <span>Split the pot.</span>
        </h1>
        <div
          className="hero-crowd"
          aria-hidden="true"
        >
          {CROWD.map((name, i) => (
            <div
              key={name}
              className="hero-toy"
              data-name={name}
              style={{ animationDelay: `${120 + i * 70}ms` }}
            >
              <Toy
                name={name}
                eager
              />
            </div>
          ))}
        </div>
        <div className="hero-say">
          <p>
            Meemcoins with a deadline. Every buy feeds the pot, trading stops on time, and whoever
            is still holding splits it.
          </p>
          <div className="hero-do">
            <Link
              href="/launch"
              className="btn btn-primary btn-big"
            >
              Launch a meemcoin
            </Link>
            <Link
              href="/markets"
              className="btn btn-big"
            >
              See what&apos;s live
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
