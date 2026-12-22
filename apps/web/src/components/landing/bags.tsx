import type { ReactNode } from "react";
import { TokenIcon } from "@/components/spend";
import { KNOWN_TOKENS } from "@/lib/known-tokens";

/** What you can pay with today, by logo. Pairing a new coin with these is not live, and says so. */
export function Bags(): ReactNode {
  return (
    <section
      className="bags"
      aria-labelledby="bags-title"
    >
      <div className="bags-words">
        <h2 id="bags-title">Bring any bag.</h2>
        <p>
          Pay in SOL, dollars, stock tokens or another meemcoin. You type an amount in dollars and
          we swap it for you.
        </p>
      </div>
      <ul>
        {KNOWN_TOKENS.map((token) => (
          <li key={token.mint}>
            <TokenIcon token={token} />
            {token.symbol}
          </li>
        ))}
      </ul>
      <p className="bags-note">
        Launching a coin paired with dollars or stocks is coming. Logos belong to their owners, who
        have nothing to do with MEEMS.
      </p>
    </section>
  );
}
