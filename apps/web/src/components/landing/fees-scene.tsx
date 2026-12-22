import Link from "next/link";
import type { ReactNode } from "react";

const PLACES = [
  {
    who: "Survivors",
    line: "Everyone still holding at zero splits it.",
    tone: "acid",
    soon: false,
  },
  { who: "The creator", line: "Paid the second somebody buys.", tone: "paper", soon: false },
  { who: "Live holders", line: "Paid while the clock is still running.", tone: "dark", soon: true },
  {
    who: "A leveraged position",
    line: "Fees open a long or a short behind the coin.",
    tone: "dark",
    soon: true,
  },
] as const;

/** Where a creator can send their fees. What is not built yet says so. */
export function FeesScene(): ReactNode {
  return (
    <section
      className="fees-scene"
      aria-labelledby="fees-title"
    >
      <div className="fees-head">
        <h2 id="fees-title">You launch it. You decide who gets paid.</h2>
        <p>
          Pick where your fees go before you launch. It&apos;s on the coin for everyone to see, and
          it can&apos;t be changed after.
        </p>
      </div>
      <ul>
        {PLACES.map(({ who, line, tone, soon }) => (
          <li
            key={who}
            data-tone={tone}
          >
            <h3>{who}</h3>
            <p>{line}</p>
            {soon && <span className="soon">Soon</span>}
          </li>
        ))}
      </ul>
      <p className="fees-note">
        Buying costs up to 3%. We charge nothing to sell.{" "}
        <Link
          href="/trust"
          className="inline-link"
        >
          See every fee
        </Link>
      </p>
    </section>
  );
}
