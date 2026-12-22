"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { CoinAge } from "@/components/wall";
import { feedQuery } from "@/lib/api";
import { coinHref, type ListedCoin, safeMedia } from "@/lib/coins";
import { formatCompactUsd, formatPct } from "@/lib/format";

const HOT = { feed: "HOT", venue: "ALL", q: "" } as const;
const LAPS = ["first", "again"] as const;
const BLANKS = ["a", "b", "c", "d", "e", "f"] as const;

function Chip({
  coin,
  hidden,
}: {
  readonly coin: ListedCoin;
  readonly hidden: boolean;
}): ReactNode {
  const media = safeMedia(coin.meem.mediaUrl);
  const [broken, setBroken] = useState(false);
  const change = coin.change24hPct;
  return (
    <Link
      href={coinHref(coin.mint)}
      className="rail-chip"
      tabIndex={hidden ? -1 : undefined}
    >
      {media && !broken ? (
        // biome-ignore lint/performance/noImgElement: token pictures come from other sites
        <img
          src={media}
          alt=""
          width={72}
          height={72}
          loading="lazy"
          decoding="async"
          onError={() => setBroken(true)}
        />
      ) : (
        <span className="rail-letter">{coin.symbol.slice(0, 1)}</span>
      )}
      <span className="rail-name">
        <strong>
          ${coin.symbol} <CoinAge createdAt={coin.createdAt} />
        </strong>
        <span className="num">
          {coin.marketCapUsd === null ? coin.name : formatCompactUsd(coin.marketCapUsd)}
        </span>
      </span>
      {change !== null && (
        <span
          className="rail-change num"
          data-way={change < 0 ? "down" : "up"}
        >
          {formatPct(change)}
        </span>
      )}
    </Link>
  );
}

/** Real coins from the wall, in two lanes that the scroll pushes in opposite directions. */
export function Rail(): ReactNode {
  const feed = useQuery(feedQuery(HOT));
  const coins = feed.data?.slice(0, 20) ?? [];
  const half = Math.ceil(coins.length / 2);
  const lanes = [
    { id: "left", coins: coins.slice(0, half) },
    { id: "right", coins: coins.slice(half) },
  ];
  return (
    <section
      className="rail"
      data-scene="pass"
      aria-labelledby="rail-title"
    >
      <div className="rail-head">
        <h2 id="rail-title">Moving right now</h2>
        <Link
          href="/markets"
          className="btn"
        >
          Open the wall
        </Link>
      </div>
      {feed.isError && <p className="quiet rail-note">The wall did not load. Try again shortly.</p>}
      <div
        className="rail-lanes"
        data-waiting={coins.length === 0}
      >
        {lanes.map((lane) => (
          <div
            key={lane.id}
            className="rail-push"
            data-lane={lane.id}
          >
            <div className="rail-lane">
              {LAPS.map((lap) => (
                <div
                  key={lap}
                  className="rail-lap"
                  aria-hidden={lap === "again" || undefined}
                >
                  {feed.isPending &&
                    BLANKS.map((id) => (
                      <span
                        key={id}
                        className="rail-blank"
                      />
                    ))}
                  {lane.coins.map((coin) => (
                    <Chip
                      key={coin.mint}
                      coin={coin}
                      hidden={lap === "again"}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
