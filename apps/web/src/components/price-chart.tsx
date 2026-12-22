"use client";

import { GRADUATION_LAMPORTS } from "@meems/protocol/launchpad";
import { type ReactNode, useId, useState } from "react";
import { Money } from "@/components/money";
import type { DexPairData, ListedCoin } from "@/lib/coins";
import { formatBps, formatPct, formatUtc, toBigInt, toSeconds } from "@/lib/format";
import type { Trade } from "@/lib/launchpad/types";

const WIDTH = 1_000;
const HEIGHT = 320;
const PAD = 14;

type Point = { readonly x: number; readonly y: number; readonly trade: Trade };

/** Price of each trade is SOL paid over tokens received, scaled to ints before it becomes a pixel. */
function plot(trades: readonly Trade[]): readonly Point[] {
  const ordered = [...trades].sort((a, b) => a.at - b.at);
  if (ordered.length === 1 && ordered[0]) {
    return [{ x: WIDTH / 2, y: HEIGHT / 2, trade: ordered[0] }];
  }
  const prices = ordered.map((t) =>
    Number((toBigInt(t.lamports) * 1_000_000_000n) / (toBigInt(t.tokens) || 1n)),
  );
  const low = Math.min(...prices);
  const span = Math.max(...prices) - low || 1;
  const first = ordered[0]?.at ?? 0;
  const time = (ordered.at(-1)?.at ?? 0) - first || 1;
  return ordered.map((trade, i) => ({
    x: ((trade.at - first) / time) * WIDTH,
    y: PAD + (1 - ((prices[i] ?? low) - low) / span) * (HEIGHT - PAD * 2),
    trade,
  }));
}

function priceOf(trade: Trade): number {
  return Number(toBigInt(trade.lamports)) / Number(toBigInt(trade.tokens) || 1n);
}

/** SOL per token, short enough for a tooltip. Display only: the ledger keeps integers. */
function priceLabel(trade: Trade): string {
  const price = priceOf(trade);
  return price >= 0.001 ? price.toFixed(4) : price.toPrecision(3);
}

/**
 * Every trade MEEMS has verified, joined up. No candles are invented between them.
 * Drawn to the Chartsy rules: a takeaway title, horizontal grid only, a soft area, a tooltip.
 */
function TradeLine({ trades }: { readonly trades: readonly Trade[] }): ReactNode {
  const fill = useId();
  const [picked, setPicked] = useState<number | null>(null);
  const points = plot(trades);
  const point = points[picked ?? points.length - 1];
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last || !point) {
    return null;
  }
  const single = points.length === 1;
  const change = single ? 0 : (priceOf(last.trade) / priceOf(first.trade) - 1) * 100;
  const title = single
    ? "First trade in"
    : change >= 0
      ? `Up ${formatPct(change).replace("+", "")} since the first trade`
      : `Down ${formatPct(change).replace("-", "").replace("−", "")} since the first trade`;
  const line = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" L");
  return (
    <figure
      className="chart chart-frame"
      data-trend={change >= 0 ? "up" : "down"}
    >
      <figcaption className="chart-head">
        <span className="chart-title">{title}</span>
        <span className="chart-note num">
          SOL per token · {points.length} verified {points.length === 1 ? "trade" : "trades"}
        </span>
      </figcaption>
      <div className="chart-plot">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={
            single
              ? "One verified trade. The price line begins with the next trade."
              : `Price across ${points.length} trades, ${formatPct(change)} since the first`
          }
          onPointerMove={(event) => {
            if (single) {
              return;
            }
            const box = event.currentTarget.getBoundingClientRect();
            const x = ((event.clientX - box.left) / box.width) * WIDTH;
            let nearest = 0;
            for (const [i, p] of points.entries()) {
              if (Math.abs(p.x - x) < Math.abs((points[nearest]?.x ?? 0) - x)) {
                nearest = i;
              }
            }
            setPicked(nearest);
          }}
          onPointerLeave={() => setPicked(null)}
        >
          <defs>
            <linearGradient
              id={fill}
              x1="0"
              x2="0"
              y1="0"
              y2="1"
            >
              <stop
                offset="0%"
                className="chart-fill-top"
              />
              <stop
                offset="100%"
                className="chart-fill-bottom"
              />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75].map((share) => (
            <line
              key={share}
              className="chart-grid"
              x1="0"
              x2={WIDTH}
              y1={HEIGHT * share}
              y2={HEIGHT * share}
            />
          ))}
          {single ? (
            <path
              className="chart-tick"
              d={`M${WIDTH / 2} ${HEIGHT / 2 - 22}V${HEIGHT / 2 + 22}`}
            />
          ) : (
            <>
              <path
                className="chart-area"
                fill={`url(#${fill})`}
                d={`M${line} L${last.x.toFixed(1)},${HEIGHT} L${first.x.toFixed(1)},${HEIGHT} Z`}
              />
              <path
                className="chart-line"
                d={`M${line}`}
              />
            </>
          )}
          {picked !== null && !single && (
            <path
              className="chart-cursor"
              d={`M${point.x} 0V${HEIGHT}`}
            />
          )}
        </svg>
        {picked !== null && !single && (
          <div
            className="chart-tooltip num"
            data-flip={point.x > WIDTH * 0.66}
            style={{ left: `${(point.x / WIDTH) * 100}%`, top: `${(point.y / HEIGHT) * 100}%` }}
          >
            <strong>{priceLabel(point.trade)} SOL</strong>
            <span data-side={point.trade.side}>{point.trade.side === "BUY" ? "Buy" : "Sell"}</span>
            <span className="quiet">{formatUtc(toSeconds(point.trade.at))}</span>
          </div>
        )}
      </div>
    </figure>
  );
}

/** Escape Velocity progress toward going Undead on Solana. */
export function CurveProgress({ coin }: { readonly coin: ListedCoin }): ReactNode {
  if (coin.graduated) {
    return (
      <div className="rail-card escape-velocity escape-velocity-undead">
        <div className="escape-velocity-head">
          <span className="escape-velocity-badge">UNDEAD</span>
          <span className="rail-eyebrow">Escape Velocity</span>
        </div>
        <p className="escape-velocity-note">Escaped the clock — lives forever on Solana.</p>
      </div>
    );
  }
  if (coin.curveProgressBps === null || !coin.tier) {
    return null;
  }
  const pct = Math.min(100, Math.max(0, coin.curveProgressBps / 100));
  const goal = GRADUATION_LAMPORTS[coin.tier];
  const raised = (goal * BigInt(coin.curveProgressBps)) / 10_000n;
  return (
    <details className="rail-card escape-velocity">
      <summary className="escape-velocity-summary">
        <div className="escape-velocity-top">
          <span className="escape-velocity-label">Escape Velocity</span>
          <span className="escape-velocity-meta">
            <strong className="num escape-velocity-pct">{formatBps(coin.curveProgressBps)}</strong>
            <span className="escape-velocity-pill">→ $100K Undead</span>
          </span>
        </div>
        <div
          className="escape-velocity-track"
          aria-hidden="true"
        >
          <span
            className="escape-velocity-fill"
            style={{ width: `${pct}%` }}
          />
        </div>
      </summary>
      <div className="escape-velocity-body">
        <p className="quiet">
          Hit $100K Escape Velocity before the clock hits zero and this meemcoin goes Undead, living
          forever on Solana. Otherwise trading closes at zero and holders split the survival pot.
        </p>
        <p className="quiet num escape-velocity-raised">
          <Money lamports={raised} /> of <Money lamports={goal} /> toward Escape Velocity.
        </p>
      </div>
    </details>
  );
}

function embedUrl(address: string): string {
  const options =
    "embed=1&loadChartSettings=0&trades=0&tabs=0&info=0&chartLeftToolbar=0&chartDefaultOnMobile=1&chartTheme=dark&theme=dark&chartStyle=1&chartType=usd&interval=15";
  return `https://dexscreener.com/solana/${encodeURIComponent(address)}?${options}`;
}

/** DexScreener when a public market exists, our own verified trades otherwise. */
/**
 * DexScreener's chart, which can take a while. Until it has loaded, our own chart from the ledger
 * shows underneath (or a quiet placeholder), and it stays there if DexScreener never loads.
 */
export function DexChart({
  pool,
  name,
  fallback,
}: {
  readonly pool: string;
  readonly name: string;
  readonly fallback: ReactNode;
}): ReactNode {
  const [loaded, setLoaded] = useState(false);
  return (
    <div
      className="chart-frame dex-chart"
      data-loaded={loaded}
    >
      <div
        className="dex-chart-under"
        aria-hidden={loaded}
      >
        {fallback ?? <p className="quiet">Loading the chart…</p>}
      </div>
      <iframe
        className="chart-embed"
        title={`${name} price chart on DexScreener`}
        src={embedUrl(pool)}
        loading="lazy"
        onLoad={() => setLoaded(true)}
      />
    </div>
  );
}

export function PriceChart({
  coin,
  trades,
  dex = null,
  dexPending = false,
}: {
  readonly coin: ListedCoin;
  readonly trades: readonly Trade[];
  readonly dex?: DexPairData | null;
  readonly dexPending?: boolean;
}): ReactNode {
  const pool = coin.poolAddress;
  if (pool && coin.source?.cluster !== "devnet" && (coin.venue === "MEEMS" || dex !== null)) {
    return (
      <DexChart
        pool={pool}
        name={coin.name}
        fallback={trades.length > 0 ? <TradeLine trades={trades} /> : null}
      />
    );
  }
  if (trades.length > 0) {
    return <TradeLine trades={trades} />;
  }
  if (dexPending) {
    return (
      <div
        className="chart-frame chart-placeholder"
        role="status"
      >
        <p className="quiet">Looking for a market chart…</p>
      </div>
    );
  }
  return (
    <div className="chart-frame chart-placeholder">
      <p className="chart-placeholder-title">No chart yet</p>
      <p className="quiet">
        The first verified trade draws the price line, and DexScreener adds a market chart once this
        meemcoin is indexed.
      </p>
    </div>
  );
}
