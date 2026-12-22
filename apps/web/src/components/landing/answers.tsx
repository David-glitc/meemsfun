import Link from "next/link";
import type { ReactNode } from "react";

const ANSWERS = [
  {
    ask: "What happens at zero?",
    say: "Trading stops here, the pot splits between everyone still holding, and the coin goes to the graveyard.",
  },
  {
    ask: "How do I get a share of the pot?",
    say: "Be in by halfway and don't sell. The more you hold and the longer you hold it, the bigger your cut.",
  },
  {
    ask: "Can the creator rug it?",
    say: "They can't print more or pull the money behind it. They can sell coins they bought, like anyone else, and the price can still fall.",
  },
  {
    ask: "What can I pay with?",
    say: "SOL, USDC, or nearly any token in your wallet. You type dollars and we do the swap.",
  },
  {
    ask: "What am I trusting?",
    say: "Us, for the clock and the payouts. We run both and Solana doesn't enforce them. Meemcoins can go to nothing.",
  },
] as const;

export function Answers(): ReactNode {
  return (
    <section
      className="answers"
      aria-labelledby="answers-title"
    >
      <h2 id="answers-title">Straight answers.</h2>
      <div>
        {ANSWERS.map(({ ask, say }) => (
          <details key={ask}>
            <summary>{ask}</summary>
            <p>{say}</p>
          </details>
        ))}
        <Link
          href="/trust"
          className="inline-link"
        >
          Everything you&apos;re trusting
        </Link>
      </div>
    </section>
  );
}
