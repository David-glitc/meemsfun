"use client";

import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Loading, Trouble } from "@/components/states";
import { Pressure, TradeRows } from "@/components/tape";
import { marketHoldersQuery, marketTradesQuery } from "@/lib/api";
import { formatCompactUsd, shortAddress } from "@/lib/format";

const usd = (amount: number): string => {
  if (amount >= 1_000) {
    return formatCompactUsd(amount);
  }
  return amount < 0.01 ? "<$0.01" : `$${amount.toFixed(2)}`;
};

/** Every recent trade of a coin launched elsewhere, newest first. */
export function MarketTape({ pool }: { readonly pool: string | null }): ReactNode {
  const trades = useQuery({ ...marketTradesQuery(pool ?? ""), enabled: Boolean(pool) });
  if (!pool || trades.data?.length === 0) {
    return <p className="quiet">Nobody has traded this in the last day.</p>;
  }
  if (trades.isPending) {
    return <Loading label="Loading trades" />;
  }
  if (trades.isError) {
    return (
      <Trouble
        error={trades.error}
        onRetry={() => void trades.refetch()}
      />
    );
  }
  const rows = trades.data.slice(0, 50);
  const total = (side: "BUY" | "SELL"): number =>
    trades.data.reduce((sum, trade) => (trade.side === side ? sum + trade.usd : sum), 0);
  return (
    <>
      <Pressure
        bought={total("BUY")}
        sold={total("SELL")}
      />
      <TradeRows
        rows={rows.map((trade) => ({
          key: `${trade.signature}-${trade.side}-${trade.usd}`,
          side: trade.side,
          wallet: trade.wallet,
          who: (
            <a
              href={`https://solscan.io/account/${encodeURIComponent(trade.wallet)}`}
              target="_blank"
              rel="noreferrer"
              className="name-link num"
            >
              {shortAddress(trade.wallet)}
            </a>
          ),
          size: trade.usd,
          money: usd(trade.usd),
          also: null,
          at: trade.at,
          action: (
            <a
              href={`https://solscan.io/tx/${encodeURIComponent(trade.signature)}`}
              target="_blank"
              rel="noreferrer"
              className="tape-do"
              aria-label="See this trade on Solscan"
            >
              ↗
            </a>
          ),
        }))}
      />
    </>
  );
}

/** How many wallets hold it and how much the biggest ones have. */
export function MarketHolders({ mint }: { readonly mint: string }): ReactNode {
  const holders = useQuery(marketHoldersQuery(mint));
  if (holders.isPending) {
    return <Loading label="Loading holders" />;
  }
  if (holders.isError) {
    return (
      <Trouble
        error={holders.error}
        onRetry={() => void holders.refetch()}
      />
    );
  }
  const { count, groups, makerPct } = holders.data;
  if (count === null && groups.length === 0) {
    return <p className="quiet">Nobody has counted this one yet. It may be too new.</p>;
  }
  return (
    <div className="spread">
      {count !== null && (
        <p>
          <strong className="spread-count num">{count.toLocaleString("en-US")}</strong> holders
        </p>
      )}
      <div
        className="spread-bar"
        aria-hidden="true"
      >
        {groups.map(({ label, pct }, step) => (
          <span
            key={label}
            data-step={step}
            style={{ width: `${pct}%` }}
          />
        ))}
      </div>
      <dl className="spread-key num">
        {groups.map(({ label, pct }, step) => (
          <div key={label}>
            <dt>
              <span data-step={step} />
              {label}
            </dt>
            <dd>{pct.toFixed(1)}%</dd>
          </div>
        ))}
        {makerPct !== null && (
          <div>
            <dt>Whoever made it</dt>
            <dd>{makerPct.toFixed(1)}%</dd>
          </div>
        )}
      </dl>
    </div>
  );
}
