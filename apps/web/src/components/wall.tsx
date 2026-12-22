"use client";

import { RUN_SECONDS, type RunTier } from "@meems/protocol/launchpad";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, type ReactNode, useState } from "react";
import { AgentBadge } from "@/components/launch/agent";
import { OriginGlyph } from "@/components/launch/origin";
import { Crown } from "@/components/marks";
import { MeemView } from "@/components/meem-view";
import { RUN_TIER_OPTIONS } from "@/components/run-picker";
import { Trouble } from "@/components/states";
import { type FeedFilter, feedQuery } from "@/lib/api";
import { lifeAt, useNowSeconds } from "@/lib/clock";
import { coinHref, type ListedCoin, safeMedia, safeUrl } from "@/lib/coins";
import {
  formatAge,
  formatCompactUsd,
  formatPct,
  formatPrice,
  formatRemaining,
  formatUtc,
  personName,
  toBigInt,
  toSeconds,
} from "@/lib/format";
import type { MeemKind, Run } from "@/lib/launchpad/types";
import { moneyText, useSolPrice } from "@/lib/money";
import { classifyOrigin, type OriginId } from "@/lib/origin";

export type FeedViewMode = "CARDS" | "TABLE";

const KIND_LABELS: Readonly<Record<MeemKind, string>> = {
  POST: "Post",
  RATIO: "Ratio",
  GIF: "GIF",
  IMAGE: "Image",
};

/** The run length closest to how long this run was set to last. */
export function runTierOf(run: Run | null): RunTier | null {
  if (!run) {
    return null;
  }
  const duration = Math.max(0, toSeconds(run.endsAt) - toSeconds(run.startedAt));
  let best: RunTier = "FLASH";
  for (const [tier, seconds] of Object.entries(RUN_SECONDS) as [RunTier, number][]) {
    if (
      Math.abs(Math.log(seconds / Math.max(1, duration))) <
      Math.abs(Math.log(RUN_SECONDS[best] / Math.max(1, duration)))
    ) {
      best = tier;
    }
  }
  return best;
}

/** How long the run is, the way the badge says it: 15M, 4H, 3D. */
export function tierLabel(tier: RunTier): string {
  return (RUN_TIER_OPTIONS.find((option) => option.tier === tier)?.duration ?? tier).toUpperCase();
}

export function tierAccent(tier: RunTier): "purple" | "acid" {
  return RUN_SECONDS[tier] <= RUN_SECONDS.HALFDAY ? "purple" : "acid";
}

export type CoinOrigin = { readonly id: OriginId | null; readonly label: string };

/** Where a meemcoin came from: the platform of its post, or what kind of meem was uploaded. */
export function originOf(coin: ListedCoin): CoinOrigin | null {
  const source = safeUrl(coin.meem.sourceUrl);
  if (source) {
    const found = classifyOrigin(source);
    return found.id === "other"
      ? { id: "other", label: found.host?.replace(/^www\./, "") ?? "Web" }
      : { id: found.id, label: found.label };
  }
  if (coin.venue !== "MEEMS") {
    return null;
  }
  return { id: null, label: KIND_LABELS[coin.meem.kind] };
}

export function originLabelOf(coin: ListedCoin): string | null {
  return originOf(coin)?.label ?? null;
}

/** The launch label on cards and coin pages: the platform's mark beside its name. */
export function OriginBadge({ coin }: { readonly coin: ListedCoin }): ReactNode {
  const origin = originOf(coin);
  if (!origin) {
    return null;
  }
  return (
    <span
      className="origin-badge"
      data-origin={origin.id ?? "upload"}
    >
      {origin.id && origin.id !== "other" && (
        <OriginGlyph
          id={origin.id}
          size={11}
        />
      )}
      {origin.label}
    </span>
  );
}

function deltaWay(value: number | null): "up" | "down" | "flat" {
  if (value === null || value === 0) {
    return "flat";
  }
  return value > 0 ? "up" : "down";
}

function TokenAvatar({
  coin,
  size = "md",
}: {
  readonly coin: ListedCoin;
  readonly size?: "sm" | "md";
}): ReactNode {
  const media = safeMedia(coin.meem.mediaUrl);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = media !== null && media !== failedUrl;
  const initials = coin.symbol.slice(0, 2).toUpperCase() || "M";

  return (
    <span
      className="coin-avatar"
      data-size={size}
      aria-hidden="true"
    >
      {showImage ? (
        // biome-ignore lint/performance/noImgElement: external token media cannot be optimised at build time
        <img
          src={media}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailedUrl(media)}
        />
      ) : (
        <span className="coin-avatar-fallback">{initials}</span>
      )}
    </span>
  );
}

export function BuysSellsBar({
  buys,
  sells,
  compact = false,
}: {
  readonly buys: number;
  readonly sells: number;
  readonly compact?: boolean;
}): ReactNode {
  const total = buys + sells;
  if (total <= 0) {
    return null;
  }
  const buyPct = Math.round((buys / total) * 100);
  const sellPct = 100 - buyPct;

  return (
    <div
      className="pressure"
      data-compact={compact}
    >
      <div className="pressure-labels num">
        <span className="pressure-buy">{buys.toLocaleString("en-US")} buys</span>
        <span className="pressure-sell">{sells.toLocaleString("en-US")} sells</span>
      </div>
      <div
        className="pressure-track"
        role="img"
        aria-label={`${buyPct}% buys, ${sellPct}% sells`}
      >
        <span
          className="pressure-fill-buy"
          style={{ width: `${buyPct}%` }}
        />
        <span
          className="pressure-fill-sell"
          style={{ width: `${sellPct}%` }}
        />
      </div>
    </div>
  );
}

function RunClock({
  run,
  alive,
  now,
}: {
  readonly run: Run | null;
  readonly alive: boolean;
  readonly now: number | null;
}): ReactNode {
  if (!run) {
    return <span className="clock-chip clock-none">No clock</span>;
  }
  const startsAt = toSeconds(run.startedAt);
  const endsAt = toSeconds(run.endsAt);
  const { remaining, phase } = lifeAt(startsAt, endsAt, alive, now);
  const iso = new Date(endsAt * 1_000).toISOString();

  if (phase === "ended") {
    return (
      <time
        dateTime={iso}
        className="clock-chip num"
        data-phase="ended"
      >
        Ended
      </time>
    );
  }
  return (
    <time
      dateTime={iso}
      className="clock-chip num"
      data-phase={phase}
    >
      <span
        className="clock-dot"
        aria-hidden="true"
      />
      {remaining === null ? formatUtc(endsAt) : formatRemaining(remaining)}
    </time>
  );
}

/** Shown wherever a coin is listed, so nobody mistakes a ten-minute-old coin for a survivor. */
export function CoinAge({ createdAt }: { readonly createdAt: number }): ReactNode {
  const age = formatAge(createdAt, useNowSeconds());
  return (
    age && (
      <span
        className="coin-age num"
        title={`Made ${formatUtc(toSeconds(createdAt))}`}
      >
        <span className="sr-only">Age </span>
        {age}
      </span>
    )
  );
}

/** One rich meemcoin card on the wall. The whole card is one link. */
export function WallPiece({
  coin,
  eager = false,
  buys = coin.stats?.buys24h ?? null,
  sells = coin.stats?.sells24h ?? null,
}: {
  readonly coin: ListedCoin;
  readonly eager?: boolean;
  readonly buys?: number | null;
  readonly sells?: number | null;
}): ReactNode {
  const now = useNowSeconds();
  const price = formatPrice(coin.priceUsd);
  const change = coin.change24hPct;
  const runTier = runTierOf(coin.run);
  const life = coin.run
    ? lifeAt(toSeconds(coin.run.startedAt), toSeconds(coin.run.endsAt), coin.alive, now)
    : null;
  const dead = coin.venue === "MEEMS" && (!coin.alive || life?.phase === "ended");
  const ending = life?.phase === "ending";
  const potLamports = coin.run ? toBigInt(coin.run.potLamports) : null;
  const solPrice = useSolPrice();
  const showPressure = buys !== null && sells !== null && buys + sells > 0;

  return (
    <article
      className="piece"
      data-dead={dead}
      data-ending={ending}
      data-shape={coin.meem.text ? "words" : "picture"}
    >
      <Link
        href={coinHref(coin.mint)}
        className="piece-link"
      >
        <header className="piece-head">
          <TokenAvatar coin={coin} />
          <div className="piece-title-group">
            <div className="piece-symbol-row">
              <span className="piece-symbol">${coin.symbol}</span>
              <div className="piece-badges">
                {runTier && (
                  <span
                    className="tier-badge"
                    data-accent={tierAccent(runTier)}
                  >
                    {tierLabel(runTier)}
                  </span>
                )}
                <OriginBadge coin={coin} />
                {coin.agent && <AgentBadge name={coin.agent} />}
              </div>
            </div>
            <div className="piece-name-row">
              <h3 className="piece-name">{coin.name}</h3>
              <CoinAge createdAt={coin.createdAt} />
            </div>
          </div>
        </header>

        <div className="piece-stage">
          {coin.meem.mediaUrl || coin.meem.text ? (
            <MeemView
              meem={coin.meem}
              name={coin.name}
              eager={eager}
            />
          ) : (
            <span
              className="piece-ticker"
              aria-hidden="true"
            >
              ${coin.symbol}
            </span>
          )}
        </div>

        <dl className="piece-metrics num">
          <div className="metric-cell">
            <dt>PRICE</dt>
            <dd>{price ?? "—"}</dd>
          </div>
          <div className="metric-cell">
            <dt>24H</dt>
            <dd
              className="metric-delta"
              data-delta={deltaWay(change)}
            >
              {change === null ? "—" : formatPct(change)}
            </dd>
          </div>
          <div className="metric-cell">
            <dt>24H VOL</dt>
            <dd>{coin.volume24hUsd === null ? "—" : formatCompactUsd(coin.volume24hUsd)}</dd>
          </div>
          <div className="metric-cell">
            <dt>DEPTH</dt>
            <dd>{coin.liquidityUsd === null ? "—" : formatCompactUsd(coin.liquidityUsd)}</dd>
          </div>
          <div className="metric-cell">
            <dt>FDV</dt>
            <dd>{coin.marketCapUsd === null ? "—" : formatCompactUsd(coin.marketCapUsd)}</dd>
          </div>
        </dl>

        {showPressure && (
          <BuysSellsBar
            buys={buys}
            sells={sells}
            compact
          />
        )}

        <footer className="piece-foot">
          {coin.venue === "MEEMS" && (
            <RunClock
              run={coin.run}
              alive={coin.alive}
              now={now}
            />
          )}
          <div className="piece-status-group">
            {potLamports !== null && (
              <span className="status-chip num">
                {dead ? "Final pot" : "Pot"} {moneyText(potLamports, solPrice)}
              </span>
            )}
            {coin.graduated && coin.venue === "MEEMS" && (
              <span
                className="status-chip"
                data-tone="live"
              >
                Graduated
              </span>
            )}
            {coin.stats?.holders ? (
              <span className="status-chip num">
                {coin.stats.holders.toLocaleString("en-US")} holders
              </span>
            ) : null}
            {coin.king && !dead && (
              <span className="piece-king quiet">
                <Crown />
                {personName(coin.king)}
              </span>
            )}
          </div>
        </footer>
      </Link>
    </article>
  );
}

function WallTable({ coins }: { readonly coins: readonly ListedCoin[] }): ReactNode {
  const router = useRouter();
  const now = useNowSeconds();

  return (
    <div className="wall-table-wrap">
      <table className="wall-table">
        <thead>
          <tr>
            <th scope="col">Meemcoin</th>
            <th
              scope="col"
              className="col-num"
            >
              Age
            </th>
            <th
              scope="col"
              className="col-num"
            >
              Price
            </th>
            <th
              scope="col"
              className="col-num"
            >
              1h
            </th>
            <th
              scope="col"
              className="col-num"
            >
              24h
            </th>
            <th
              scope="col"
              className="col-num"
            >
              24h Vol
            </th>
            <th
              scope="col"
              className="col-num"
            >
              Depth
            </th>
            <th
              scope="col"
              className="col-num"
            >
              FDV
            </th>
            <th
              scope="col"
              className="col-num"
            >
              Holders
            </th>
            <th
              scope="col"
              className="col-num"
            >
              Buys/Sells
            </th>
            <th scope="col">Tier</th>
            <th
              scope="col"
              className="col-num"
            >
              Clock
            </th>
          </tr>
        </thead>
        <tbody>
          {coins.map((coin) => {
            const href = coinHref(coin.mint);
            const price = formatPrice(coin.priceUsd);
            const change = coin.change24hPct;
            const runTier = runTierOf(coin.run);
            const life = coin.run
              ? lifeAt(toSeconds(coin.run.startedAt), toSeconds(coin.run.endsAt), coin.alive, now)
              : null;
            const dead = coin.venue === "MEEMS" && (!coin.alive || life?.phase === "ended");
            const ending = life?.phase === "ending";

            return (
              <tr
                key={coin.mint}
                className="wall-row"
                data-dead={dead}
                data-ending={ending}
                onClick={() => router.push(href)}
              >
                <td className="col-coin">
                  <Link
                    href={href}
                    className="table-coin-link"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <TokenAvatar
                      coin={coin}
                      size="sm"
                    />
                    <span className="table-coin-text">
                      <span className="table-coin-top">
                        <strong>${coin.symbol}</strong>
                        <OriginBadge coin={coin} />
                      </span>
                      <span className="table-coin-name quiet">{coin.name}</span>
                    </span>
                  </Link>
                </td>
                <td className="col-num num">{formatAge(coin.createdAt, now) ?? "—"}</td>
                <td className="col-num num">{price ?? "—"}</td>
                <td
                  className="col-num num metric-delta"
                  data-delta={deltaWay(coin.stats?.change1hPct ?? null)}
                >
                  {coin.stats?.change1hPct == null ? "—" : formatPct(coin.stats.change1hPct)}
                </td>
                <td
                  className="col-num num metric-delta"
                  data-delta={deltaWay(change)}
                >
                  {change === null ? "—" : formatPct(change)}
                </td>
                <td className="col-num num">
                  {coin.volume24hUsd === null ? "—" : formatCompactUsd(coin.volume24hUsd)}
                </td>
                <td className="col-num num">
                  {coin.liquidityUsd === null ? "—" : formatCompactUsd(coin.liquidityUsd)}
                </td>
                <td className="col-num num">
                  {coin.marketCapUsd === null ? "—" : formatCompactUsd(coin.marketCapUsd)}
                </td>
                <td className="col-num num">
                  {coin.stats?.holders?.toLocaleString("en-US") ?? "—"}
                </td>
                <td className="col-num num">
                  {coin.stats?.buys24h == null || coin.stats.sells24h === null ? (
                    <span className="quiet">—</span>
                  ) : (
                    `${coin.stats.buys24h.toLocaleString("en-US")} / ${coin.stats.sells24h.toLocaleString("en-US")}`
                  )}
                </td>
                <td>
                  {runTier ? (
                    <span
                      className="tier-badge"
                      data-accent={tierAccent(runTier)}
                    >
                      {tierLabel(runTier)}
                    </span>
                  ) : (
                    <span className="quiet">—</span>
                  )}
                </td>
                <td className="col-num">
                  <RunClock
                    run={coin.run}
                    alive={coin.alive}
                    now={now}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The open place on the wall. Shown when MEEMS has nothing hanging yet. */
export function OpenPlace(): ReactNode {
  return (
    <article className="piece piece-open">
      <Link
        href="/launch"
        className="piece-link"
      >
        <p className="piece-open-line">Your meem could hang here.</p>
        <span className="text-link">Start with a post, a GIF or a picture</span>
      </Link>
    </article>
  );
}

const GHOSTS = ["a", "b", "c", "d", "e", "f"] as const;

function WallLoading({ view }: { readonly view: FeedViewMode }): ReactNode {
  if (view === "TABLE") {
    return (
      <div
        className="wall-table-loading"
        role="status"
      >
        <span className="sr-only">Loading meemcoins</span>
        {GHOSTS.map((key) => (
          <div
            key={key}
            className="table-ghost-row"
          />
        ))}
      </div>
    );
  }
  return (
    <div
      className="wall"
      role="status"
    >
      <span className="sr-only">Loading meemcoins</span>
      {GHOSTS.map((key) => (
        <div
          key={key}
          className="piece piece-ghost"
          aria-hidden="true"
        >
          <span />
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}

type WallProps = {
  readonly filter: FeedFilter;
  readonly limit?: number;
  readonly empty: ReactNode;
  /** Hang the open place among the first few when no MEEMS coin is on the wall. */
  readonly invite?: boolean;
  readonly view?: FeedViewMode;
  /** Filters and orders what came back. */
  readonly arrange?: (coins: readonly ListedCoin[]) => readonly ListedCoin[];
};

export function Wall({
  filter,
  limit = 60,
  empty,
  invite = false,
  view = "CARDS",
  arrange,
}: WallProps): ReactNode {
  const feed = useQuery(feedQuery(filter));
  if (feed.isPending) {
    return <WallLoading view={view} />;
  }
  if (feed.isError) {
    return (
      <Trouble
        error={feed.error}
        onRetry={() => void feed.refetch()}
      />
    );
  }
  const coins = arrange ? arrange(feed.data) : feed.data;
  if (coins.length === 0) {
    return empty;
  }
  if (view === "TABLE") {
    return <WallTable coins={coins.slice(0, limit)} />;
  }
  const opens = invite && !coins.some((c) => c.venue === "MEEMS");
  return (
    <div className="wall">
      {coins.slice(0, opens ? limit - 1 : limit).map((coin, index) => (
        <Fragment key={coin.mint}>
          {opens && index === 3 && <OpenPlace />}
          <WallPiece
            coin={coin}
            eager={index < 3}
          />
        </Fragment>
      ))}
    </div>
  );
}
