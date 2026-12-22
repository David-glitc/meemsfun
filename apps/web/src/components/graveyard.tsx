"use client";

import { restreamPrice } from "@meems/protocol/launchpad";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";
import { MeemView } from "@/components/meem-view";
import { Money } from "@/components/money";
import { Loading } from "@/components/states";
import { feedQuery } from "@/lib/api";
import { coinHref, type ListedCoin } from "@/lib/coins";
import { RESTREAMS_OPEN } from "@/lib/features";
import { formatSol, formatUtc, plural, toBigInt, toSeconds } from "@/lib/format";

function Headstone({ coin }: { readonly coin: ListedCoin }): ReactNode {
  const next = (coin.run?.number ?? 1) + 1;
  return (
    <Link
      href={coinHref(coin.mint)}
      className="grave"
    >
      <div className="grave-meem">
        <MeemView
          meem={coin.meem}
          name={coin.name}
        />
      </div>
      <strong>${coin.symbol}</strong>
      {coin.run && (
        <span className="quiet num">
          {plural(coin.run.number, "run")}, last ended {formatUtc(toSeconds(coin.run.endsAt))}
        </span>
      )}
      {RESTREAMS_OPEN && (
        <span className="grave-back num">Bring back for {formatSol(restreamPrice(next))} SOL</span>
      )}
    </Link>
  );
}

const DEAD = { feed: "DEAD", venue: "MEEMS", q: "" } as const;

/** Real dead coins only. When there are none, says so. */
export function GraveRow({ limit = 4 }: { readonly limit?: number }): ReactNode {
  const dead = useQuery(feedQuery(DEAD));
  if (dead.isPending) {
    return (
      <Loading
        label="Walking the graveyard"
        lines={2}
      />
    );
  }
  const real = dead.data ?? [];
  return (
    <>
      {dead.isError && (
        <p
          role="alert"
          className="grave-note"
        >
          The real graves did not load. {dead.error.message}
        </p>
      )}
      {real.length > 0 ? (
        <div className="graves">
          {real.slice(0, limit).map((coin) => (
            <Headstone
              key={coin.mint}
              coin={coin}
            />
          ))}
        </div>
      ) : (
        !dead.isError && (
          <p className="grave-note">
            No meemcoin has died yet. The first one whose clock runs out rests here.
          </p>
        )
      )}
    </>
  );
}

/** Every real grave. */
export function FullGraveyard(): ReactNode {
  const dead = useQuery(feedQuery(DEAD));
  const real = dead.data ?? [];
  if (real.length === 0) {
    return <GraveRow limit={5} />;
  }
  const shared = real.reduce((sum, c) => sum + toBigInt(c.run?.potLamports ?? "0"), 0n);
  return (
    <>
      <dl className="person-stats grave-stats num">
        <div>
          <dd>{real.length.toLocaleString("en-US")}</dd>
          <dt>Meems ended</dt>
        </div>
        <div>
          <dd>
            <Money lamports={shared} />
          </dd>
          <dt>Left to survivors</dt>
        </div>
        <div>
          <dd>{new Set(real.map((c) => c.creator)).size.toLocaleString("en-US")}</dd>
          <dt>People who made them</dt>
        </div>
      </dl>
      <div className="graves">
        {real.map((coin) => (
          <Headstone
            key={coin.mint}
            coin={coin}
          />
        ))}
      </div>
    </>
  );
}
