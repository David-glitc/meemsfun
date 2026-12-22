"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { Money } from "@/components/money";
import { walletLines } from "@/components/tape";
import type { ListedCoin } from "@/lib/coins";
import { loadSolana } from "@/lib/execute";
import { formatUnits, toBigInt } from "@/lib/format";
import type { Trade } from "@/lib/launchpad/types";
import { useWallet } from "@/lib/wallet";

/** MEEMS coins have six decimals. */
const DECIMALS = 6;

export type Standing = {
  readonly held: bigint;
  /** What the holding fetches at the latest trade's price, in lamports. */
  readonly worth: bigint;
  readonly putIn: bigint;
  readonly tookOut: bigint;
  /** Took out + worth - put in. */
  readonly pnl: bigint;
  /** P&L as basis points of what went in; null when nothing went in. */
  readonly pnlBps: bigint | null;
};

/**
 * One wallet's standing in a coin: its own trades for cost, the chain's balance for what it holds
 * when we have it, and the latest trade for price. Integer maths only.
 */
export function standing(
  trades: readonly Trade[],
  wallet: string,
  balance: bigint | null,
): Standing | null {
  const line = walletLines(trades).find((entry) => entry.wallet === wallet);
  const held = balance ?? (line && line.tokens > 0n ? line.tokens : 0n);
  if (!line && held === 0n) {
    return null;
  }
  const latest = trades.reduce<Trade | null>((a, t) => (a === null || t.at > a.at ? t : a), null);
  const priceTokens = latest ? toBigInt(latest.tokens) : 0n;
  const priceLamports = latest ? toBigInt(latest.lamports) : 0n;
  const worth = priceTokens > 0n ? (held * priceLamports) / priceTokens : 0n;
  const putIn = line?.bought ?? 0n;
  const tookOut = line?.sold ?? 0n;
  const pnl = tookOut + worth - putIn;
  return { held, worth, putIn, tookOut, pnl, pnlBps: putIn > 0n ? (pnl * 10_000n) / putIn : null };
}

function percent(bps: bigint): string {
  const sign = bps > 0n ? "+" : bps < 0n ? "-" : "";
  const size = bps < 0n ? -bps : bps;
  return `${sign}${size / 100n}.${(size % 100n).toString().padStart(2, "0").slice(0, 1)}%`;
}

/** The signed-in wallet's holding, value and profit in this coin. Nothing when it has none. */
export function Position({
  coin,
  trades,
  dead,
}: {
  readonly coin: ListedCoin;
  readonly trades: readonly Trade[];
  readonly dead: boolean;
}): ReactNode {
  const { session } = useWallet();
  const wallet = session?.address ?? "";
  // The same query the trade panel refreshes after a trade, so both move together.
  const held = useQuery({
    queryKey: ["held", wallet, coin.mint],
    queryFn: async () => (await loadSolana()).fetchTokenBalance(wallet, coin.mint),
    enabled: !dead && wallet !== "",
  });
  if (wallet === "") {
    return null;
  }
  const mine = standing(trades, wallet, held.data ?? null);
  if (!mine) {
    return null;
  }
  const way = mine.pnl > 0n ? "up" : mine.pnl < 0n ? "down" : "flat";
  return (
    <section
      className="rail-card position"
      aria-label="Your position"
    >
      <div className="position-head">
        <span className="rail-eyebrow">Your position</span>
        {mine.pnlBps !== null && (
          <span
            className="position-pct num"
            data-way={way}
          >
            {percent(mine.pnlBps)}
          </span>
        )}
      </div>
      <strong
        className="position-pnl num"
        data-way={way}
      >
        <Money
          lamports={mine.pnl}
          signed
        />
      </strong>
      <dl className="position-grid">
        <div>
          <dt>Holding</dt>
          <dd className="num">{formatUnits(mine.held, DECIMALS, 0)}</dd>
        </div>
        <div>
          <dt>{dead ? "Worth at zero" : "Worth now"}</dt>
          <dd className="num">
            <Money lamports={mine.worth} />
          </dd>
        </div>
        <div>
          <dt>Put in</dt>
          <dd className="num">
            <Money lamports={mine.putIn} />
          </dd>
        </div>
        {mine.tookOut > 0n && (
          <div>
            <dt>Took out</dt>
            <dd className="num">
              <Money lamports={mine.tookOut} />
            </dd>
          </div>
        )}
      </dl>
      <p className="fine">Priced at the last trade. Selling can fetch less.</p>
      {held.data !== undefined && held.data > 0n && (
        <BurnForBadge
          mint={coin.mint}
          symbol={coin.symbol}
          held={held.data}
        />
      )}
    </section>
  );
}

const BURN_SHARES = [
  { label: "1%", bps: 100n },
  { label: "10%", bps: 1_000n },
  { label: "All", bps: 10_000n },
] as const;

/** D23: burn part of your bag for a badge on your profile. Badges only, no prizes. */
function BurnForBadge({
  mint,
  symbol,
  held,
}: {
  readonly mint: string;
  readonly symbol: string;
  readonly held: bigint;
}): ReactNode {
  const { session } = useWallet();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [bps, setBps] = useState<bigint>(100n);
  const tokens = (held * bps) / 10_000n;
  const burning = useMutation({
    mutationFn: async () => {
      if (!session) {
        throw new Error("Connect your wallet first.");
      }
      return (await loadSolana()).burn({ mint, tokens }, session);
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["held"] });
      void client.invalidateQueries({ queryKey: ["profile"] });
    },
  });
  if (burning.isSuccess) {
    return (
      <p className="burn-done">
        Burned. Your badge is on <Link href="/u">your profile</Link>.
      </p>
    );
  }
  if (!open) {
    return (
      <button
        type="button"
        className="burn-open"
        onClick={() => setOpen(true)}
      >
        Burn for a badge
      </button>
    );
  }
  return (
    <div className="burn">
      <fieldset className="burn-shares">
        <legend className="sr-only">How much to burn</legend>
        {BURN_SHARES.map((share) => (
          <button
            key={share.label}
            type="button"
            aria-pressed={bps === share.bps}
            onClick={() => setBps(share.bps)}
          >
            {share.label}
          </button>
        ))}
      </fieldset>
      <button
        type="button"
        className="btn burn-go"
        disabled={burning.isPending || tokens === 0n}
        onClick={() => burning.mutate()}
      >
        {burning.isPending ? "Burning…" : `Burn ${formatUnits(tokens, DECIMALS, 0)} $${symbol}`}
      </button>
      <p className="fine">Burned coins are gone for good. You get a badge, not money.</p>
      {burning.error && <p className="fine burn-error">{burning.error.message}</p>}
    </div>
  );
}
