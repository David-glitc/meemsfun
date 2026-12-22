"use client";

import Link from "next/link";
import { type CSSProperties, type ReactNode, useState } from "react";
import { Face } from "@/components/marks";
import { useNowSeconds } from "@/lib/clock";
import { coinHref, copyHref, personHref } from "@/lib/coins";
import {
  formatCompactUsd,
  formatSol,
  formatTokenAmount,
  personName,
  toBigInt,
  toSeconds,
} from "@/lib/format";
import type { Trade } from "@/lib/launchpad/types";
import { moneyText, useSolPrice } from "@/lib/money";

const PAGE = 12;
const TOKEN_DECIMALS = 6;

function BurnFlameIcon(): ReactNode {
  return (
    <svg
      viewBox="0 0 16 16"
      width={12}
      height={12}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M8.4 1.5c.3 2.1-.8 3.3-1.9 4.5-1.1 1.1-2.2 2.4-2.2 4.3A3.7 3.7 0 0 0 8 14a3.7 3.7 0 0 0 3.7-3.7c0-2.2-1.4-3.6-2-4.6-.2 1-.8 1.6-1.5 1.9.7-1.5 1-3.6.2-6.1Z"
        fill="currentColor"
      />
    </svg>
  );
}

export type TradeRow = {
  readonly key: string;
  readonly side: "BUY" | "SELL" | "BURN";
  readonly wallet: string;
  readonly who: ReactNode;
  /** How big it was, only to compare rows with each other. */
  readonly size: number;
  readonly money: string;
  readonly also: string | null;
  readonly at: number;
  readonly action: ReactNode;
};

const shortAgo = (at: number, now: number | null): string => {
  const s = now === null ? 0 : Math.max(0, now - toSeconds(at));
  return s < 60
    ? "now"
    : s < 3_600
      ? `${Math.floor(s / 60)}m`
      : s < 86_400
        ? `${Math.floor(s / 3_600)}h`
        : `${Math.floor(s / 86_400)}d`;
};

/** One line a trade. The bar behind it is how big it was next to the others. */
export function TradeRows({ rows }: { readonly rows: readonly TradeRow[] }): ReactNode {
  const now = useNowSeconds();
  const biggest = Math.max(...rows.map(({ size }) => size), 0);
  return (
    <ol className="tape">
      {rows.map(({ key, side, wallet, who, size, money, also, at, action }) => (
        <li
          key={key}
          data-side={side}
          // Square root, so one whale does not flatten everybody else.
          style={
            { "--size": biggest > 0 ? Math.sqrt(size / biggest).toFixed(3) : 0 } as CSSProperties
          }
        >
          <Face wallet={wallet} />
          <span className="tape-who">{who}</span>
          <span className="tape-money num">
            <strong>
              <span className="sr-only">
                {side === "BUY" ? "bought" : side === "SELL" ? "sold" : "burned"}{" "}
              </span>
              {money}
            </strong>
            {also && <small>{also}</small>}
          </span>
          <span className="tape-age num">{shortAgo(at, now)}</span>
          {action}
        </li>
      ))}
    </ol>
  );
}

/** Who is winning the last hour or so: buyers or sellers, by money. */
export function Pressure({
  bought,
  sold,
}: {
  readonly bought: number;
  readonly sold: number;
}): ReactNode {
  const all = bought + sold;
  if (all <= 0) {
    return null;
  }
  const percent = Math.round((bought / all) * 100);
  return (
    <div className="pressure num">
      <span data-side="BUY">{formatCompactUsd(bought)} in</span>
      <span
        className="pressure-bar"
        role="img"
        aria-label={`${percent}% of this money was buying`}
      >
        <span style={{ width: `${percent}%` }} />
      </span>
      <span data-side="SELL">{formatCompactUsd(sold)} out</span>
    </div>
  );
}

type TapeProps = {
  readonly trades: readonly Trade[];
  /** Name the coin on each line, for lists that mix coins. */
  readonly showCoin?: boolean;
  readonly showWho?: boolean;
};

/** Trades made in MEEMS, newest first. Copy opens the trade panel; it never trades by itself. */
export function Tape({ trades, showCoin = false, showWho = true }: TapeProps): ReactNode {
  const price = useSolPrice();
  return (
    <TradeRows
      rows={trades.map((trade) => {
        if (trade.side === "BURN") {
          const tokens = toBigInt(trade.tokens);
          return {
            key: trade.signature,
            side: "BURN",
            wallet: trade.wallet,
            who: (
              <>
                {showWho && (
                  <Link
                    href={personHref(trade)}
                    className="name-link"
                  >
                    {personName(trade)}
                  </Link>
                )}
                <span className="tape-burn-pill">
                  <BurnFlameIcon />
                  Burned
                </span>
                {showCoin && (
                  <Link
                    href={coinHref(trade.mint)}
                    className="name-link"
                  >
                    ${trade.symbol}
                  </Link>
                )}
              </>
            ),
            size: 0,
            money: formatTokenAmount(tokens, TOKEN_DECIMALS),
            also: showCoin ? "tokens" : trade.symbol ? `$${trade.symbol}` : "tokens",
            at: trade.at,
            action: (
              <a
                href={`https://solscan.io/tx/${encodeURIComponent(trade.signature)}`}
                target="_blank"
                rel="noreferrer"
                className="tape-do"
                aria-label={`View ${personName(trade)}'s $${trade.symbol} burn on Solscan`}
              >
                ↗
              </a>
            ),
          };
        }
        const lamports = toBigInt(trade.lamports);
        return {
          key: trade.signature,
          side: trade.side,
          wallet: trade.wallet,
          who: (
            <>
              {showWho && (
                <Link
                  href={personHref(trade)}
                  className="name-link"
                >
                  {personName(trade)}
                </Link>
              )}
              {showCoin && (
                <Link
                  href={coinHref(trade.mint)}
                  className="name-link"
                >
                  ${trade.symbol}
                </Link>
              )}
              {trade.copiedFrom && <small>copied</small>}
            </>
          ),
          size: Number(lamports),
          money: moneyText(lamports, price),
          also: price === null ? null : `${formatSol(lamports)} SOL`,
          at: trade.at,
          action: (
            <Link
              href={copyHref({
                mint: trade.mint,
                side: trade.side,
                signature: trade.signature,
              })}
              className="tape-do"
              aria-label={`Copy: ${personName(trade)} ${trade.side === "BUY" ? "bought" : "sold"} $${trade.symbol}`}
            >
              Copy
            </Link>
          ),
        };
      })}
    />
  );
}

export type WalletLine = {
  readonly wallet: string;
  readonly handle: string | null;
  readonly buys: number;
  readonly sells: number;
  readonly bought: bigint;
  readonly sold: bigint;
  /** Tokens still held, from these trades alone. */
  readonly tokens: bigint;
  /** Sold + what is still held at the latest price - bought, in lamports. */
  readonly net: bigint;
  readonly last: Trade;
  /** Every trade of this wallet on the coin, oldest first. */
  readonly trades: readonly Trade[];
};

/**
 * One line per wallet, newest activity first. Net is worked out at the price of the most recent
 * trade on the coin, so every line is measured against the same price.
 */
export function walletLines(trades: readonly Trade[]): readonly WalletLine[] {
  const latest = trades.reduce<Trade | null>(
    (a, t) => (t.side === "BURN" ? a : a === null || t.at > a.at ? t : a),
    null,
  );
  const priceTokens = latest ? toBigInt(latest.tokens) : 0n;
  const priceLamports = latest ? toBigInt(latest.lamports) : 0n;
  const byWallet = new Map<string, Omit<WalletLine, "net">>();
  for (const trade of [...trades].sort((a, b) => a.at - b.at)) {
    const lamports = toBigInt(trade.lamports);
    const tokens = toBigInt(trade.tokens);
    const was = byWallet.get(trade.wallet);
    if (trade.side === "BURN") {
      byWallet.set(trade.wallet, {
        wallet: trade.wallet,
        handle: trade.handle ?? was?.handle ?? null,
        buys: was?.buys ?? 0,
        sells: was?.sells ?? 0,
        bought: was?.bought ?? 0n,
        sold: was?.sold ?? 0n,
        tokens: (was?.tokens ?? 0n) - tokens,
        last: trade,
        trades: [...(was?.trades ?? []), trade],
      });
      continue;
    }
    const buy = trade.side === "BUY";
    byWallet.set(trade.wallet, {
      wallet: trade.wallet,
      handle: trade.handle ?? was?.handle ?? null,
      buys: (was?.buys ?? 0) + (buy ? 1 : 0),
      sells: (was?.sells ?? 0) + (buy ? 0 : 1),
      bought: (was?.bought ?? 0n) + (buy ? lamports : 0n),
      sold: (was?.sold ?? 0n) + (buy ? 0n : lamports),
      tokens: (was?.tokens ?? 0n) + (buy ? tokens : -tokens),
      last: trade,
      trades: [...(was?.trades ?? []), trade],
    });
  }
  return [...byWallet.values()]
    .map((line) => {
      // Sales of tokens bought before these trades can push the count below zero: count none held.
      const held = line.tokens > 0n ? line.tokens : 0n;
      const worth = priceTokens > 0n ? (held * priceLamports) / priceTokens : 0n;
      return { ...line, net: line.sold + worth - line.bought };
    })
    .sort((a, b) => b.last.at - a.last.at);
}

/** Dots on a line, oldest to newest: green buys, red sells, sized by how much moved. */
function Strip({ trades }: { readonly trades: readonly Trade[] }): ReactNode {
  const first = trades[0]?.at ?? 0;
  const last = trades.at(-1)?.at ?? first;
  const span = Math.max(1, last - first);
  const biggest = trades.reduce((m, t) => {
    const l = toBigInt(t.lamports);
    return l > m ? l : m;
  }, 1n);
  return (
    <span
      className="trade-strip"
      aria-hidden="true"
    >
      {trades.map((t) => (
        <i
          key={t.signature}
          data-side={t.side}
          style={
            {
              "--at": trades.length === 1 ? 1 : (t.at - first) / span,
              "--dot": (
                0.45 +
                0.55 * Math.sqrt(Number((toBigInt(t.lamports) * 1_000n) / biggest) / 1_000)
              ).toFixed(3),
            } as CSSProperties
          }
        />
      ))}
    </span>
  );
}

/** A wallet's trades, newest first, with what it had put in or taken out after each one. */
function History({
  trades,
  price,
  now,
}: {
  readonly trades: readonly Trade[];
  readonly price: bigint | null;
  readonly now: number | null;
}): ReactNode {
  let flow = 0n;
  const rows = trades.map((t) => {
    const lamports = toBigInt(t.lamports);
    flow += t.side === "BUY" ? -lamports : t.side === "SELL" ? lamports : 0n;
    return { t, lamports, flow };
  });
  return (
    <ol className="trade-history">
      {rows.reverse().map(({ t, lamports, flow: after }) => (
        <li
          key={t.signature}
          data-side={t.side}
        >
          <span className="trade-history-dot" />
          <span>
            {t.side === "BUY" ? "Bought" : t.side === "SELL" ? "Sold" : "Burned"}{" "}
            <strong className="num">
              {t.side === "BURN"
                ? `${formatTokenAmount(toBigInt(t.tokens), TOKEN_DECIMALS)} $${t.symbol}`
                : moneyText(lamports, price)}
            </strong>
          </span>
          <span className="num quiet">
            {after > 0n ? "out " : "in "}
            {moneyText(after < 0n ? -after : after, price)}
          </span>
          <span className="num quiet">
            {shortAgo(t.at, now)}
            {t.source === "POOL" ? " · pool" : ""}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** The coin's trades, one line per wallet with its running net, in a box that scrolls. */
export function WalletTape({ trades }: { readonly trades: readonly Trade[] }): ReactNode {
  const price = useSolPrice();
  const now = useNowSeconds();
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);
  const lines = walletLines(trades);
  const furthest = lines.reduce((m, { net }) => {
    const size = net < 0n ? -net : net;
    return size > m ? size : m;
  }, 0n);
  return (
    <div className="wallet-tape">
      <ol className="tape tape-wallets">
        {lines.slice(0, shown).map((line) => {
          const way = line.net > 0n ? "up" : line.net < 0n ? "down" : "flat";
          return (
            <li
              key={line.wallet}
              data-side={line.net < 0n ? "SELL" : "BUY"}
              style={
                {
                  "--size":
                    furthest > 0n
                      ? Math.sqrt(
                          Number(((line.net < 0n ? -line.net : line.net) * 1_000n) / furthest) /
                            1_000,
                        ).toFixed(3)
                      : 0,
                } as CSSProperties
              }
            >
              <Face wallet={line.wallet} />
              <span className="tape-who">
                <Link
                  href={personHref(line)}
                  className="name-link"
                >
                  {personName(line)}
                </Link>
                {line.trades.some((trade) => trade.source === "POOL") && <small>pool</small>}
                <button
                  type="button"
                  className="trade-strip-button"
                  aria-expanded={open === line.wallet}
                  onClick={() => setOpen(open === line.wallet ? null : line.wallet)}
                >
                  <Strip trades={line.trades} />
                  <small className="num">
                    {line.trades.length} {line.trades.length === 1 ? "trade" : "trades"} ·{" "}
                    {shortAgo(line.last.at, now)}
                  </small>
                </button>
              </span>
              <span
                className="tape-money num"
                data-way={way}
              >
                <strong>
                  <span className="sr-only">Net </span>
                  {moneyText(line.net, price, true)}
                </strong>
                <small>{line.tokens > 0n ? "still holding" : "all out"}</small>
              </span>
              {line.last.source === "POOL" || line.last.side === "BURN" ? (
                <a
                  href={`https://solscan.io/tx/${encodeURIComponent(line.last.signature)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="tape-do"
                  aria-label={`See ${personName(line)}'s transaction on Solscan`}
                >
                  ↗
                </a>
              ) : (
                <Link
                  href={copyHref({
                    mint: line.last.mint,
                    side: line.last.side,
                    signature: line.last.signature,
                  })}
                  className="tape-do"
                  aria-label={`Copy ${personName(line)}'s last trade`}
                >
                  Copy
                </Link>
              )}
              {open === line.wallet && (
                <History
                  trades={line.trades}
                  price={price}
                  now={now}
                />
              )}
            </li>
          );
        })}
      </ol>
      {lines.length > shown && (
        <button
          type="button"
          className="btn btn-small btn-quiet wallet-tape-more"
          onClick={() => setShown(shown + PAGE)}
        >
          Show more ({lines.length - shown})
        </button>
      )}
    </div>
  );
}
