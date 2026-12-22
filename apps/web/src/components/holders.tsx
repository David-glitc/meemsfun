"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";
import { Crown, Face } from "@/components/marks";
import { ShareButton } from "@/components/share";
import { Loading, Trouble } from "@/components/states";
import { holdersQuery } from "@/lib/api";
import { type ListedCoin, personHref } from "@/lib/coins";
import { formatBps, formatHeld, personName } from "@/lib/format";

/** The King, then everybody else ranked by hold-seconds and balance-time share. */
export function Holders({ coin }: { readonly coin: ListedCoin }): ReactNode {
  const query = useQuery(holdersQuery(coin.mint));
  const king = query.data?.king ?? coin.king;
  const others = (query.data?.holders ?? []).filter((h) => h.wallet !== king?.wallet);
  const totalHolders = (king ? 1 : 0) + others.length;
  const maxHeldSeconds = Math.max(1, king?.heldSeconds ?? 0, ...others.map((h) => h.heldSeconds));
  const totalHeldSeconds =
    (king?.heldSeconds ?? 0) + others.reduce((sum, h) => sum + h.heldSeconds, 0);
  // The run's own figure, the same one the King's card states, as a bar width.
  const kingShare = king ? Math.min(100, Math.max(0, Number(king.shareBps) / 100)) : 0;

  return (
    <section
      className="court"
      aria-labelledby="court-title"
    >
      <div className="holders-summary">
        <div className="momentum-metrics num">
          <div className="momentum-metric">
            <span className="momentum-metric-label">Holders</span>
            <strong className="momentum-metric-value">
              {query.isPending ? "…" : totalHolders.toLocaleString("en-US")}
            </strong>
          </div>
          <div className="momentum-metric">
            <span className="momentum-metric-label">Longest hold</span>
            <strong className="momentum-metric-value">
              {king ? formatHeld(king.heldSeconds) : "—"}
            </strong>
          </div>
          <div className="momentum-metric">
            <span className="momentum-metric-label">Hold-time</span>
            <strong className="momentum-metric-value">
              {totalHeldSeconds > 0 ? formatHeld(totalHeldSeconds) : "—"}
            </strong>
          </div>
        </div>
        {king && totalHeldSeconds > 0 && (
          <div className="king-share">
            <div className="momentum-pressure-head">
              <span className="momentum-metric-label">King&apos;s share of hold-time</span>
              <span className="king-share-pct num">{formatBps(king.shareBps)}</span>
            </div>
            <div
              className="king-share-track"
              aria-hidden="true"
            >
              <span style={{ width: `${kingShare}%` }} />
            </div>
          </div>
        )}
      </div>

      <h2
        id="court-title"
        className="sr-only"
      >
        King and holders
      </h2>

      {king ? (
        <div className="king">
          <span className="king-face">
            <Crown title="King" />
            <Face
              wallet={king.wallet}
              size="large"
            />
          </span>
          <div className="king-body">
            <div className="king-top">
              <p className="king-name">
                <Link
                  href={personHref(king)}
                  className="name-link"
                >
                  {personName(king)}
                </Link>{" "}
                <span className="king-role">{coin.alive ? "is King" : "died King"}</span>
              </p>
              <ShareButton
                subject={{ type: "king", coin, king }}
                label="Share crown"
                className="text-link king-share"
              />
            </div>
            <p className="king-stats num">
              <span>Held {formatHeld(king.heldSeconds)}</span>
              <span className="quiet">·</span>
              <span className="quiet">{formatBps(king.shareBps)} of run hold-time</span>
            </p>
            <div
              className="holder-track holder-track-king"
              aria-hidden="true"
            >
              <span
                className="holder-fill holder-fill-king"
                style={{
                  width: `${Math.max(8, Math.min(100, (king.heldSeconds / maxHeldSeconds) * 100)).toFixed(1)}%`,
                }}
              />
            </div>
          </div>
        </div>
      ) : (
        !query.isPending &&
        !query.isError && (
          <div className="king king-empty">
            <span className="king-face">
              <Crown />
            </span>
            <p className="king-name">No King yet. Somebody has to hold it first.</p>
          </div>
        )
      )}

      {query.isPending && <Loading label="Loading holders" />}
      {query.isError && (
        <Trouble
          error={query.error}
          onRetry={() => void query.refetch()}
          notLive="Holder times are not switched on yet."
        />
      )}
      {others.length > 0 && (
        <ol
          className="holders"
          start={2}
        >
          {others.slice(0, 15).map((h, index) => {
            const pct = Math.max(4, Math.min(100, (h.heldSeconds / maxHeldSeconds) * 100));
            return (
              <li
                key={h.wallet}
                className="holder-row"
              >
                <div className="holder-row-top">
                  <span className="holder-rank num quiet">#{index + 2}</span>
                  <Link
                    href={personHref(h)}
                    className="name-link holder-name"
                  >
                    {personName(h)}
                  </Link>
                  <span className="holder-time num">{formatHeld(h.heldSeconds)}</span>
                  <span className="holder-share num quiet">{formatBps(h.shareBps)}</span>
                </div>
                <div
                  className="holder-track"
                  aria-hidden="true"
                >
                  <span
                    className="holder-fill"
                    style={{ width: `${pct.toFixed(1)}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <p className="fine">
        Ranked by how much was held and for how long in this run, from trades MEEMS has verified.
        King is a title. It pays nothing extra, and one person can run many wallets.
      </p>
    </section>
  );
}
