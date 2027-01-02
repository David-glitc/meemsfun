import type { ReactNode } from "react";
import { Money } from "@/components/money";
import type { TradeQuote } from "@/lib/execute";
import { formatTokenAmount } from "@/lib/format";

type TradeDoneProps = {
  readonly quote: TradeQuote;
  readonly symbol: string;
  readonly decimals: number;
  /** Base units this wallet holds now, once Solana has answered. */
  readonly held: bigint | undefined;
  readonly solHeld: bigint | null;
  /** True while the balances are being read again after the trade. */
  readonly updating: boolean;
  readonly href: string;
  readonly onAgain: () => void;
  readonly children?: ReactNode;
};

/** What a confirmed trade did, where the order form was. */
export function TradeDone({
  quote,
  symbol,
  decimals,
  held,
  solHeld,
  updating,
  href,
  onAgain,
  children,
}: TradeDoneProps): ReactNode {
  const sold = quote.side === "SELL";
  const coins = `${formatTokenAmount(sold ? quote.amountIn : quote.amountOut, decimals)} $${symbol}`;
  return (
    <section
      className="trade-done"
      aria-label={sold ? "Sold" : "Bought"}
      role="status"
    >
      <svg
        className="trade-done-mark"
        viewBox="0 0 48 48"
        aria-hidden="true"
      >
        <circle
          cx="24"
          cy="24"
          r="22"
        />
        <path d="M14 25l7 7 14-15" />
      </svg>
      <p className="trade-done-title">{sold ? "Sold" : "Bought"}</p>
      <p className="trade-done-amount num">{sold ? coins : `About ${coins}`}</p>
      {sold && (
        <p className="quiet num">
          For about <Money lamports={quote.amountOut} />
        </p>
      )}
      <dl
        className="facts num"
        data-updating={updating}
      >
        <div>
          <dt>You hold now</dt>
          <dd>{held === undefined ? "…" : `${formatTokenAmount(held, decimals)} $${symbol}`}</dd>
        </div>
        <div>
          <dt>Wallet</dt>
          <dd>{solHeld === null ? "…" : `${formatTokenAmount(solHeld, 9)} SOL`}</dd>
        </div>
      </dl>
      {children}
      <button
        type="button"
        className="btn btn-primary btn-full trade-submit"
        onClick={onAgain}
      >
        Trade again
      </button>
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className="inline-link"
      >
        See the transaction
      </a>
    </section>
  );
}
