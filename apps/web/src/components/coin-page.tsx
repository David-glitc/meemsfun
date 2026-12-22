"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type ReactNode, useState } from "react";
import { AlertButton } from "@/components/alert-button";
import { Comments } from "@/components/comments";
import { FeeFlow } from "@/components/fee-flow";
import { Holders } from "@/components/holders";
import { AgentBadge } from "@/components/launch/agent";
import { Lifeline } from "@/components/lifeline";
import { MarketHolders, MarketTape } from "@/components/market";
import { Face } from "@/components/marks";
import { MeemView } from "@/components/meem-view";
import { Money } from "@/components/money";
import { Position } from "@/components/position";
import { CurveProgress, PriceChart } from "@/components/price-chart";
import { Restream } from "@/components/restream";
import { ShareButton } from "@/components/share";
import { Sheet } from "@/components/sheet";
import { Empty, Loading, Trouble } from "@/components/states";
import { WalletTape } from "@/components/tape";
import { TokenArt } from "@/components/token-art";
import { externalVenueLabel, isCoinDead, LastCall, TradePanel } from "@/components/trade-panel";
import {
  BuysSellsBar,
  CoinAge,
  OriginBadge,
  originLabelOf,
  runTierOf,
  tierAccent,
  tierLabel,
} from "@/components/wall";
import { coinQuery, dexPairQuery, profileQuery, tradesQuery } from "@/lib/api";
import { useNowSeconds } from "@/lib/clock";
import { type DexPairData, type ListedCoin, personHref, safeMedia, safeUrl } from "@/lib/coins";
import { RESTREAMS_OPEN } from "@/lib/features";
import {
  formatAgo,
  formatCompactUsd,
  formatPct,
  formatPrice,
  formatUtc,
  personName,
  shortAddress,
  toBigInt,
  toSeconds,
} from "@/lib/format";
import type { MeemKind, Trade } from "@/lib/launchpad/types";
import { type CreatorFacts, creatorQuery } from "@/lib/solana/creator";
import { useWide } from "@/lib/wide";

type CoinTab = "trades" | "holders" | "lore" | "comments";

const KIND_LABELS: Readonly<Record<MeemKind, string>> = {
  POST: "Post",
  RATIO: "Ratio",
  GIF: "GIF",
  IMAGE: "Image",
};

function deltaWay(value: number | null): "up" | "down" | "flat" {
  if (value === null || value === 0) {
    return "flat";
  }
  return value > 0 ? "up" : "down";
}

function tradeUnitPrice(trade: Trade): number | null {
  const lamports = Number(trade.lamports);
  const tokens = Number(trade.tokens);
  if (!Number.isFinite(lamports) || !Number.isFinite(tokens) || lamports <= 0 || tokens <= 0) {
    return null;
  }
  return lamports / tokens;
}

/** Computes real % price change over `windowSeconds` from actual recorded trades, or null. */
function windowChangePct(
  trades: readonly Trade[],
  windowSeconds: number,
  now: number | null,
): number | null {
  if (trades.length < 2) {
    return null;
  }
  const ordered = [...trades].sort((a, b) => toSeconds(b.at) - toSeconds(a.at));
  const latest = ordered[0];
  if (!latest) {
    return null;
  }
  const latestPrice = tradeUnitPrice(latest);
  if (latestPrice === null) {
    return null;
  }
  const referenceNow = now ?? toSeconds(latest.at);
  const cutoff = referenceNow - windowSeconds;
  const baseline = ordered.find((t) => toSeconds(t.at) <= cutoff);
  if (!baseline) {
    return null;
  }
  const basePrice = tradeUnitPrice(baseline);
  if (basePrice === null || basePrice <= 0) {
    return null;
  }
  return ((latestPrice - basePrice) / basePrice) * 100;
}

function formatAge(createdAtSeconds: number | null, now: number | null): string | null {
  if (createdAtSeconds === null || createdAtSeconds <= 0 || now === null) {
    return null;
  }
  const s = Math.max(0, now - toSeconds(createdAtSeconds));
  if (s < 60) {
    return `${s}s`;
  }
  if (s < 3_600) {
    return `${Math.floor(s / 60)}m`;
  }
  if (s < 86_400) {
    return `${Math.floor(s / 3_600)}h`;
  }
  const days = Math.floor(s / 86_400);
  if (days < 365) {
    return `${days}d`;
  }
  const years = Math.floor(days / 365);
  const remDays = days % 365;
  return remDays > 0 ? `${years}y ${remDays}d` : `${years}y`;
}

const SOCIAL_LABELS: Readonly<Record<string, string>> = {
  twitter: "X",
  x: "X",
  telegram: "Telegram",
  discord: "Discord",
  tiktok: "TikTok",
  instagram: "Instagram",
  reddit: "Reddit",
  youtube: "YouTube",
};

function socialLabel(type: string): string {
  const lower = type.toLowerCase();
  const mapped = SOCIAL_LABELS[lower];
  if (mapped) {
    return mapped;
  }
  return lower.length > 0 ? `${lower[0]?.toUpperCase() ?? ""}${lower.slice(1)}` : "Social";
}

type SocialLinkItem = {
  readonly label: string;
  readonly url: string;
};

function collectSocialLinks(
  dex: DexPairData | null,
  excludeUrl: string | null = null,
): readonly SocialLinkItem[] {
  if (!dex) {
    return [];
  }
  const seen = new Set<string>();
  if (excludeUrl) {
    seen.add(excludeUrl);
  }
  const links: SocialLinkItem[] = [];
  for (const site of dex.websites) {
    const url = safeUrl(site.url);
    if (!url || seen.has(url)) {
      continue;
    }
    seen.add(url);
    links.push({ label: site.label || "Website", url });
  }
  for (const social of dex.socials) {
    const url = safeUrl(social.url);
    if (!url || seen.has(url)) {
      continue;
    }
    seen.add(url);
    links.push({ label: socialLabel(social.type), url });
  }
  return links;
}

function SocialPills({
  dex,
  excludeUrl = null,
}: {
  readonly dex: DexPairData | null;
  readonly excludeUrl?: string | null;
}): ReactNode {
  const links = collectSocialLinks(dex, excludeUrl);
  if (links.length === 0) {
    return null;
  }
  return (
    <>
      {links.map((item) => (
        <a
          key={item.url}
          href={item.url}
          target="_blank"
          rel="noreferrer"
          className="social-pill"
        >
          {item.label} ↗
        </a>
      ))}
    </>
  );
}

function TokenThumb({
  coin,
  fallbackImageUrl = null,
}: {
  readonly coin: ListedCoin;
  readonly fallbackImageUrl?: string | null;
}): ReactNode {
  const primaryMedia = safeMedia(coin.meem.mediaUrl);
  const dexMedia = safeMedia(fallbackImageUrl);
  const [failedUrls, setFailedUrls] = useState<readonly string[]>([]);

  const primaryAvailable =
    primaryMedia !== null && primaryMedia.length > 0 && !failedUrls.includes(primaryMedia);
  const dexAvailable =
    !primaryAvailable && dexMedia !== null && dexMedia.length > 0 && !failedUrls.includes(dexMedia);

  const markFailed = (url: string): void => {
    setFailedUrls((prev) => (prev.includes(url) ? prev : [...prev, url]));
  };

  return (
    <span
      className="coin-thumb"
      aria-hidden="true"
    >
      {primaryAvailable ? (
        // biome-ignore lint/performance/noImgElement: external token media cannot be optimised at build time
        <img
          src={primaryMedia}
          alt=""
          loading="eager"
          decoding="async"
          onError={() => markFailed(primaryMedia)}
        />
      ) : dexAvailable ? (
        // biome-ignore lint/performance/noImgElement: live external token media from DexScreener
        <img
          src={dexMedia}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => markFailed(dexMedia)}
        />
      ) : (
        <TokenArt coin={coin} />
      )}
    </span>
  );
}

function Maker({ wallet }: { readonly wallet: string }): ReactNode {
  const profile = useQuery(profileQuery(wallet));
  const person = { wallet, handle: profile.data?.handle ?? null };
  return (
    <span className="maker">
      <Face
        wallet={wallet}
        avatarUrl={profile.data?.avatarUrl ?? null}
      />
      <span className="quiet">
        by{" "}
        <Link
          href={personHref(person)}
          className="name-link"
        >
          {personName(person)}
        </Link>
      </span>
    </span>
  );
}

/** What a creator has earned from the pool itself, read on-chain. Nothing is estimated. */
function CreatorFees({
  coin,
  facts,
  reading,
  failed,
}: {
  readonly coin: ListedCoin;
  readonly facts: CreatorFacts | null;
  readonly reading: boolean;
  readonly failed: boolean;
}): ReactNode {
  const lifetime = coin.stats?.feesUsd ?? null;
  if (!facts && lifetime === null && !reading && !failed) {
    return null;
  }
  return (
    <section className="rail-card creator-fees">
      <header>
        <h2>Creator fees</h2>
        {facts && (
          <a
            href={`https://solscan.io/account/${facts.creator}`}
            target="_blank"
            rel="noreferrer"
            className="inline-link num"
          >
            {shortAddress(facts.creator)}
          </a>
        )}
      </header>
      {facts || lifetime !== null ? (
        <dl className="creator-fees-facts num">
          {facts?.earnedLamports != null && (
            <div>
              <dt>Creator fees earned</dt>
              <dd>
                <Money lamports={facts.earnedLamports} />
              </dd>
            </div>
          )}
          {facts?.unclaimedLamports != null && (
            <div>
              <dt>Not claimed yet</dt>
              <dd>
                <Money lamports={facts.unclaimedLamports} />
              </dd>
            </div>
          )}
          {lifetime !== null && (
            <div>
              <dt>Trading fees since it opened</dt>
              <dd>{formatCompactUsd(lifetime)}</dd>
            </div>
          )}
        </dl>
      ) : (
        <p className="quiet">
          {failed
            ? "Creator fees could not be read from Solana right now."
            : "Reading creator fees from the pool…"}
        </p>
      )}
      {facts && (
        <Link
          href={personHref({ wallet: facts.creator, handle: null })}
          className="text-link"
        >
          Creator&apos;s profile
        </Link>
      )}
    </section>
  );
}

function Pot({ coin }: { readonly coin: ListedCoin }): ReactNode {
  if (!coin.run) {
    return null;
  }
  const pot = toBigInt(coin.run.potLamports);
  return (
    <section className="rail-card pot">
      <div className="pot-head">
        <span className="rail-eyebrow">Survival Pot</span>
        <strong className="pot-figure">
          <Money lamports={pot} />
        </strong>
      </div>
      <p className="pot-copy">
        {coin.alive
          ? "At zero the survival pot splits by how much each wallet held and for how long. The creator gets none."
          : "Split by how much each wallet held and for how long when the run ended."}
      </p>
      <p className="fine">
        MEEMS calculates the shares and approves each payout from the treasury vault.
      </p>
    </section>
  );
}

function MomentumSection({
  coin,
  trades,
  dex,
  now,
}: {
  readonly coin: ListedCoin;
  readonly trades: readonly Trade[];
  readonly dex: DexPairData | null;
  readonly now: number | null;
}): ReactNode {
  const change5m = dex?.change5m ?? windowChangePct(trades, 300, now);
  const change1h = dex?.change1h ?? windowChangePct(trades, 3_600, now);
  const change6h = dex?.change6h ?? windowChangePct(trades, 21_600, now);
  const change24h = dex?.change24h ?? coin.change24hPct;

  const windows: readonly { readonly label: string; readonly value: number | null }[] = [
    { label: "5m", value: change5m },
    { label: "1h", value: change1h },
    { label: "6h", value: change6h },
    { label: "24h", value: change24h },
  ];

  const maxAbs = Math.max(1, ...windows.map((w) => (w.value === null ? 0 : Math.abs(w.value))));

  const vol1h = dex?.vol1h ?? null;
  const vol6h = dex?.vol6h ?? null;
  const vol24h = dex?.vol24h ?? coin.volume24hUsd;
  const marketDepth = dex?.liquidityUsd ?? coin.liquidityUsd;
  const fdv = dex?.fdvUsd ?? dex?.marketCapUsd ?? coin.marketCapUsd;
  const createdSeconds =
    dex?.pairCreatedAt ?? (coin.createdAt > 0 ? toSeconds(coin.createdAt) : null);
  const ageLabel = formatAge(createdSeconds, now);

  let localBuys = 0;
  let localSells = 0;
  for (const trade of trades) {
    if (trade.side === "BUY") {
      localBuys += 1;
    } else {
      localSells += 1;
    }
  }

  const hasDex24h =
    dex !== null && dex.buys24h !== null && dex.sells24h !== null && dex.buys24h + dex.sells24h > 0;
  const buys = hasDex24h ? (dex.buys24h ?? 0) : localBuys;
  const sells = hasDex24h ? (dex.sells24h ?? 0) : localSells;
  const pressureLabel = hasDex24h ? "24h Buys / Sells" : "Buys / Sells";

  const hasDex1h =
    dex !== null && dex.buys1h !== null && dex.sells1h !== null && dex.buys1h + dex.sells1h > 0;

  return (
    <section
      className="momentum-card"
      aria-labelledby="momentum-title"
    >
      <div className="momentum-head">
        <h2
          id="momentum-title"
          className="momentum-title"
        >
          Price Momentum &amp; Market Pulse
        </h2>
        <span className="momentum-sub quiet">Live verified market metrics</span>
      </div>

      <div className="momentum-bars num">
        {windows.map((item) => {
          const way = deltaWay(item.value);
          const pctWidth =
            item.value === null || item.value === 0
              ? 0
              : Math.max(10, Math.min(100, (Math.abs(item.value) / maxAbs) * 100));
          return (
            <div
              key={item.label}
              className="momentum-cell"
              data-delta={way}
            >
              <div className="momentum-cell-top">
                <span className="momentum-window">{item.label}</span>
                <strong
                  className="momentum-pct metric-delta"
                  data-delta={way}
                >
                  {item.value === null ? "—" : formatPct(item.value)}
                </strong>
              </div>
              <div
                className="momentum-track"
                aria-hidden="true"
              >
                <span
                  className="momentum-fill"
                  data-delta={way}
                  style={{ width: `${pctWidth.toFixed(1)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="momentum-metrics num">
        <div className="momentum-metric">
          <span className="momentum-metric-label">1h Vol</span>
          <strong className="momentum-metric-value">
            {vol1h === null ? "—" : formatCompactUsd(vol1h)}
          </strong>
        </div>
        <div className="momentum-metric">
          <span className="momentum-metric-label">6h Vol</span>
          <strong className="momentum-metric-value">
            {vol6h === null ? "—" : formatCompactUsd(vol6h)}
          </strong>
        </div>
        <div className="momentum-metric">
          <span className="momentum-metric-label">24h Vol</span>
          <strong className="momentum-metric-value">
            {vol24h === null ? "—" : formatCompactUsd(vol24h)}
          </strong>
        </div>
        <div className="momentum-metric">
          <span className="momentum-metric-label">Market Depth</span>
          <strong className="momentum-metric-value">
            {marketDepth === null ? "—" : formatCompactUsd(marketDepth)}
          </strong>
        </div>
        <div className="momentum-metric">
          <span className="momentum-metric-label">FDV</span>
          <strong className="momentum-metric-value">
            {fdv === null ? "—" : formatCompactUsd(fdv)}
          </strong>
        </div>
        <div className="momentum-metric">
          <span className="momentum-metric-label">Age</span>
          <strong className="momentum-metric-value">{ageLabel ?? "—"}</strong>
        </div>
      </div>

      <div className="momentum-pressure">
        <div className="momentum-pressure-head">
          <span className="momentum-metric-label">{pressureLabel}</span>
          {hasDex1h && (
            <span className="momentum-pressure-sub num">
              1h:{" "}
              <span className="pressure-buy">{(dex.buys1h ?? 0).toLocaleString("en-US")} buys</span>{" "}
              /{" "}
              <span className="pressure-sell">
                {(dex.sells1h ?? 0).toLocaleString("en-US")} sells
              </span>
            </span>
          )}
        </div>
        {buys + sells > 0 ? (
          <BuysSellsBar
            buys={buys}
            sells={sells}
          />
        ) : (
          <span className="momentum-empty quiet">No verified trades recorded yet</span>
        )}
      </div>
    </section>
  );
}

function LoreCard({
  coin,
  dex,
  now,
}: {
  readonly coin: ListedCoin;
  readonly dex: DexPairData | null;
  readonly now: number | null;
}): ReactNode {
  const source = safeUrl(coin.meem.sourceUrl);
  const byline =
    coin.meem.authorName ?? (coin.meem.authorHandle ? `@${coin.meem.authorHandle}` : null);
  const createdSeconds =
    dex?.pairCreatedAt ?? (coin.createdAt > 0 ? toSeconds(coin.createdAt) : null);
  const runTier = runTierOf(coin.run);
  const socialLinks = collectSocialLinks(dex);

  return (
    <section
      className="lore-card"
      aria-labelledby="lore-title"
    >
      <div className="lore-head">
        <span className="lore-eyebrow">Lore &amp; Story</span>
        <div className="lore-tags">
          <OriginBadge coin={coin} />
          {runTier && (
            <span
              className="tier-badge"
              data-accent={tierAccent(runTier)}
            >
              {tierLabel(runTier)}
            </span>
          )}
        </div>
      </div>

      <h2
        id="lore-title"
        className="lore-title"
      >
        {coin.name} <span className="quiet">${coin.symbol}</span>
      </h2>

      {coin.meem.text ? (
        <blockquote className="lore-quote">
          <p>{coin.meem.text}</p>
        </blockquote>
      ) : (
        <p className="lore-caption quiet">
          {coin.venue === "MEEMS"
            ? `Launched on MEEMS as a ${KIND_LABELS[coin.meem.kind].toLowerCase()} meemcoin${coin.run ? ` on Run ${coin.run.number}` : ""}.`
            : `Tracked from ${externalVenueLabel(coin.venue)} as a Solana meemcoin.`}
        </p>
      )}

      {socialLinks.length > 0 && (
        <div className="lore-socials">
          <SocialPills dex={dex} />
        </div>
      )}

      <div className="lore-meta">
        {byline && (
          <span className="lore-byline">
            Source author: <strong>{byline}</strong>
            {coin.meem.authorName && coin.meem.authorHandle ? (
              <span className="quiet"> (@{coin.meem.authorHandle})</span>
            ) : null}
          </span>
        )}
        {createdSeconds !== null && (
          <time
            dateTime={new Date(createdSeconds * 1_000).toISOString()}
            className="quiet num"
          >
            Launched {formatAgo(createdSeconds, now)} · {formatUtc(createdSeconds)}
          </time>
        )}
        {source && (
          <a
            href={source}
            target="_blank"
            rel="noreferrer"
            className="lore-source-link inline-link"
          >
            View original post ↗
          </a>
        )}
      </div>
    </section>
  );
}

function PerpsComingSoon(): ReactNode {
  return (
    <aside
      className="rail-card soon-tile"
      aria-label="Perps and options-backed tokens: coming soon"
    >
      <div
        className="soon-icons"
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 17 10 11l4 4 6-8M16 7h4v4" />
        </svg>
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 12h6l4-5h6M10 12l4 5h6M18 5l2 2-2 2M18 15l2 2-2 2" />
        </svg>
      </div>
      <div className="soon-copy">
        <p className="soon-title">
          Perps and options-backed tokens <span className="soon-tag">Coming soon</span>
        </p>
        <p className="quiet">Perps and options-backed meemcoin runs are on the way.</p>
      </div>
    </aside>
  );
}

function CoinView({ coin }: { readonly coin: ListedCoin }): ReactNode {
  const params = useSearchParams();
  const now = useNowSeconds();
  const wide = useWide();
  const [activeTab, setActiveTab] = useState<CoinTab>("trades");
  const ours = coin.venue === "MEEMS";
  // Any Meteora coin, including ones launched here, names its creator and fees in its pool account.
  const maker = useQuery(creatorQuery(coin.poolAddress, coin.graduated));
  const trades = useQuery({ ...tradesQuery(coin.mint), enabled: ours });
  const dexPair = useQuery(dexPairQuery(coin.mint));
  const live = dexPair.data ?? null;
  const price = formatPrice(live?.priceUsd ?? coin.priceUsd);
  const liveChange24h = live?.change24h ?? coin.change24hPct;
  const source = safeUrl(coin.meem.sourceUrl);
  const dead = isCoinDead(coin, now);
  const side = params.get("side") === "SELL" ? "SELL" : "BUY";
  const copy = params.get("copy");
  const runTier = runTierOf(coin.run);
  const origin = originLabelOf(coin);
  const tradeCount = trades.data?.length ?? 0;
  const stageMeem =
    !coin.meem.mediaUrl && (live?.headerUrl ?? live?.imageUrl)
      ? { ...coin.meem, mediaUrl: live?.headerUrl ?? live?.imageUrl ?? null }
      : coin.meem;

  const tabs: readonly {
    readonly id: CoinTab;
    readonly label: string;
    readonly count: number | null;
  }[] = [
    { id: "trades", label: "Trades", count: tradeCount > 0 ? tradeCount : null },
    { id: "holders", label: "Holders", count: null },
    { id: "lore", label: "Lore", count: null },
    { id: "comments", label: "Chat", count: null },
  ];

  /** Your position, the pot and the finish line: what is at stake, kept together. */
  const stakes = (
    <>
      <Position
        coin={coin}
        trades={trades.data ?? []}
        dead={dead}
      />
      {ours && <Pot coin={coin} />}
      {ours && <CurveProgress coin={coin} />}
    </>
  );

  return (
    <div
      className="coin"
      data-dead={dead}
    >
      <header className="coin-header">
        <div className="coin-header-top">
          <div className="coin-identity">
            <TokenThumb
              coin={coin}
              fallbackImageUrl={live?.imageUrl ?? null}
            />
            <div className="coin-identity-text">
              <div className="coin-title-line">
                <h1>
                  <span className="coin-symbol">${coin.symbol}</span>{" "}
                  <span className="coin-name">{coin.name}</span>
                </h1>
              </div>
              <div className="coin-header-meta">
                {runTier && (
                  <span
                    className="tier-badge"
                    data-accent={tierAccent(runTier)}
                  >
                    {tierLabel(runTier)}
                  </span>
                )}
                {source ? (
                  <a
                    href={source}
                    target="_blank"
                    rel="noreferrer"
                    className="origin-badge-link"
                    aria-label={`Open the original post on ${origin ?? "the web"}`}
                  >
                    <OriginBadge coin={coin} />
                  </a>
                ) : (
                  <OriginBadge coin={coin} />
                )}
                <a
                  href={`https://solscan.io/token/${encodeURIComponent(coin.mint)}${coin.source?.cluster === "devnet" ? "?cluster=devnet" : ""}`}
                  target="_blank"
                  rel="noreferrer"
                  className="coin-mint-link inline-link num"
                  aria-label={`Mint address ${coin.mint} on Solscan`}
                >
                  Mint {shortAddress(coin.mint)}
                </a>
                <CoinAge createdAt={coin.createdAt} />
                {coin.agent && <AgentBadge name={coin.agent} />}
                <SocialPills
                  dex={live}
                  excludeUrl={source}
                />
                {ours && coin.creator && <Maker wallet={coin.creator} />}
                {!ours && maker.data && <Maker wallet={maker.data.creator} />}
              </div>
            </div>
          </div>

          <div className="coin-header-right">
            <div className="coin-price num">
              <strong className="coin-price-figure">{price ?? "No price yet"}</strong>
              {liveChange24h !== null && (
                <span
                  className="coin-price-delta metric-delta"
                  data-delta={deltaWay(liveChange24h)}
                >
                  {formatPct(liveChange24h)} 24h
                </span>
              )}
            </div>
            <div className="coin-header-actions">
              <ShareButton
                subject={{ type: dead ? "obituary" : "coin", coin }}
                label={dead ? "Share obituary" : "Share"}
                className="btn btn-small btn-quiet"
              />
              {!dead && <AlertButton coin={coin} />}
            </div>
          </div>
        </div>

        {coin.run && (
          <div className="coin-header-life">
            <Lifeline
              run={coin.run}
              alive={coin.alive}
              detail="full"
            />
          </div>
        )}

        {dead && (
          <p className="coin-epitaph">
            The clock hit zero. Trading this meemcoin on MEEMS is over.
          </p>
        )}
      </header>

      <div className="coin-main">
        <PriceChart
          coin={coin}
          trades={trades.data ?? []}
          dex={live}
          dexPending={dexPair.isPending}
        />

        {/* On a phone your stake and the run's sit right under the chart, before the detail. */}
        {!wide && stakes}

        <MomentumSection
          coin={coin}
          trades={trades.data ?? []}
          dex={live}
          now={now}
        />

        <section
          className="coin-tabs-section"
          aria-label="Meemcoin live data and story"
        >
          <div
            className="coin-tablist"
            role="tablist"
            aria-label="Meemcoin details"
          >
            {tabs.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`panel-${tab.id}`}
                  className="coin-tab"
                  data-active={selected}
                  onClick={() => setActiveTab(tab.id)}
                >
                  <span>{tab.label}</span>
                  {tab.count !== null && <span className="coin-tab-badge num">{tab.count}</span>}
                </button>
              );
            })}
          </div>

          <div
            id={`panel-${activeTab}`}
            role="tabpanel"
            aria-labelledby={`tab-${activeTab}`}
            className="coin-tabpanel"
          >
            {activeTab === "trades" && (
              <div className="coin-tape">
                {ours ? (
                  <>
                    {trades.isPending && <Loading label="Loading trades" />}
                    {trades.isError && (
                      <Trouble
                        error={trades.error}
                        onRetry={() => void trades.refetch()}
                      />
                    )}
                    {trades.data?.length === 0 && (
                      <p className="quiet">No trades yet. The first verified trade appears here.</p>
                    )}
                    {trades.data && trades.data.length > 0 && <WalletTape trades={trades.data} />}
                  </>
                ) : (
                  <MarketTape pool={coin.poolAddress} />
                )}
              </div>
            )}

            {activeTab === "holders" &&
              (ours ? <Holders coin={coin} /> : <MarketHolders mint={coin.mint} />)}

            {activeTab === "lore" && (
              <div className="coin-lore-panel">
                <div className="coin-stage">
                  {!stageMeem.mediaUrl && (
                    <TokenArt
                      coin={coin}
                      size="poster"
                    />
                  )}
                  <MeemView
                    meem={stageMeem}
                    name={coin.name}
                    size="stage"
                    eager
                  />
                </div>
                <LoreCard
                  coin={coin}
                  dex={live}
                  now={now}
                />
                {!ours && (
                  <p className="coin-elsewhere">
                    This meemcoin was launched on {externalVenueLabel(coin.venue)}. MEEMS lists it
                    and can send your trade to Jupiter. It has no MEEMS clock and no survival pot,
                    and we have not checked who made it.
                  </p>
                )}
              </div>
            )}

            {activeTab === "comments" &&
              (ours || coin.source !== null ? (
                <Comments mint={coin.mint} />
              ) : (
                <p className="quiet">Comments are open on MEEMS-listed meemcoins.</p>
              ))}
          </div>
        </section>

        {coin.venue === "MEEMS" && coin.run && (
          <section className="rail-card flow-card">
            <header>
              <h2>Where the fees go</h2>
              <span>Per $100 bought</span>
            </header>
            <FeeFlow
              creatorShareBps={coin.creatorShareBps}
              pot={<Money lamports={toBigInt(coin.run.potLamports)} />}
            />
            <p>
              Set at launch. It can't change. <Link href="/trust">See every fee</Link>
            </p>
          </section>
        )}

        <CreatorFees
          coin={coin}
          facts={maker.data ?? null}
          reading={coin.poolAddress !== null && maker.isPending}
          failed={coin.poolAddress !== null && maker.isError}
        />
      </div>

      <aside
        className="coin-rail"
        aria-label={dead ? "Run stats" : "Trade and run stats"}
      >
        {(dead || wide) && (
          <div
            id="trade"
            className="rail-card coin-trade"
            data-live={!dead}
          >
            {dead ? (
              <div className="coin-dead-actions">
                <div className="trade-closed">
                  <p className="trade-closed-title">Trading closes at zero.</p>
                  <p className="quiet">
                    MEEMS stops building buy and sell orders once the clock hits zero.
                  </p>
                </div>
                {RESTREAMS_OPEN && <Restream coin={coin} />}
              </div>
            ) : (
              wide && (
                <TradePanel
                  key={`${coin.mint}-${side}-${copy ?? ""}`}
                  coin={coin}
                  side={side}
                  copiedFrom={copy}
                />
              )
            )}
          </div>
        )}

        {wide && stakes}
        <PerpsComingSoon />
      </aside>

      {!dead && !wide && (
        <TradeDock
          coin={coin}
          start={copy ? side : null}
          copiedFrom={copy}
        />
      )}
    </div>
  );
}

/** Phones: Buy and Sell stay under the thumb and open the ticket as a sheet. */
function TradeDock({
  coin,
  start,
  copiedFrom,
}: {
  readonly coin: ListedCoin;
  readonly start: "BUY" | "SELL" | null;
  readonly copiedFrom: string | null;
}): ReactNode {
  const [side, setSide] = useState(start);
  return (
    <>
      <div className="trade-dock">
        <LastCall coin={coin} />
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => setSide("BUY")}
        >
          Buy
        </button>
        <button
          type="button"
          className="btn btn-sell"
          onClick={() => setSide("SELL")}
        >
          Sell
        </button>
      </div>
      {side && (
        <Sheet
          title={`$${coin.symbol}`}
          onClose={() => setSide(null)}
        >
          <TradePanel
            coin={coin}
            side={side}
            copiedFrom={copiedFrom}
          />
        </Sheet>
      )}
    </>
  );
}

const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function CoinPage(): ReactNode {
  const mint = useSearchParams().get("mint") ?? "";
  const valid = MINT.test(mint);
  const coin = useQuery({ ...coinQuery(mint), enabled: valid });
  const back = (
    <Link
      href="/markets"
      className="btn btn-light"
    >
      Back to the wall
    </Link>
  );

  if (!valid) {
    return (
      <Empty
        title="Which meemcoin?"
        action={back}
      >
        <p>This link is missing a mint address, or the address is not a real one.</p>
      </Empty>
    );
  }
  if (coin.isPending) {
    return (
      <Loading
        label="Loading the meemcoin"
        lines={6}
      />
    );
  }
  if (coin.isError) {
    return (
      <Trouble
        error={coin.error}
        onRetry={() => void coin.refetch()}
      />
    );
  }
  if (!coin.data) {
    return (
      <Empty
        title="Nobody has heard of it."
        action={back}
      >
        <p>No meemcoin with this mint trades on a Solana exchange we can read.</p>
      </Empty>
    );
  }
  return <CoinView coin={coin.data} />;
}
