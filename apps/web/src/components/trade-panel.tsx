"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { AlertButton } from "@/components/alert-button";
import { Money } from "@/components/money";
import { useSignIn } from "@/components/privy-wallet";
import { SpendField, useSpend } from "@/components/spend";
import { TradeDone } from "@/components/trade-done";
import { TradeSettings, TradeSettingsSummary } from "@/components/trade-settings";
import { configQuery, tradesQuery } from "@/lib/api";
import { lifeAt, useNowSeconds } from "@/lib/clock";
import { coinHref, type ListedCoin, type ListedVenue, VENUE_NAMES } from "@/lib/coins";
import { loadSolana, settle, type TradeQuote, tradableCoin } from "@/lib/execute";
import {
  formatAgo,
  formatBps,
  formatRemaining,
  formatTokenAmount,
  formatUnits,
  parseUnits,
  personName,
  toBigInt,
  toSeconds,
} from "@/lib/format";
import { moneyText, useSolPrice, WSOL } from "@/lib/money";
import { useTradePrefs } from "@/lib/prefs";
import { track } from "@/lib/track";
import { useWallet, type WalletSession } from "@/lib/wallet";

type Side = "BUY" | "SELL";

const SELL_PRESETS = [25n, 50n, 100n] as const;

type TradePanelProps = {
  readonly coin: ListedCoin;
  readonly side: Side;
  /** Signature of the trade being copied, from the address bar. */
  readonly copiedFrom: string | null;
};

export function explorerTx(signature: string, coin: ListedCoin): string {
  const suffix = coin.source?.cluster === "devnet" ? "?cluster=devnet" : "";
  return `https://solscan.io/tx/${encodeURIComponent(signature)}${suffix}`;
}

/** MEEMS policy (D17): trading closes at zero. */
export function isCoinDead(coin: ListedCoin, now: number | null): boolean {
  if (coin.venue !== "MEEMS") {
    return false;
  }
  if (!coin.alive) {
    return true;
  }
  if (!coin.run) {
    return false;
  }
  const life = lifeAt(toSeconds(coin.run.startedAt), toSeconds(coin.run.endsAt), coin.alive, now);
  return life.phase === "ended" || (life.remaining !== null && life.remaining <= 0);
}

/** Avoids architecture or removed-venue names in user-facing copy. */
export function externalVenueLabel(venue: ListedVenue): string {
  if (venue === "METEORA") {
    return "another launchpad";
  }
  return VENUE_NAMES[venue];
}

/** A sent transaction that Solana has not confirmed carries its signature. It may still land. */
export function signatureOf(error: Error): string | null {
  return "signature" in error && typeof error.signature === "string" ? error.signature : null;
}

function CopiedTrade({
  coin,
  signature,
}: {
  readonly coin: ListedCoin;
  readonly signature: string;
}): ReactNode {
  const now = useNowSeconds();
  const trades = useQuery(tradesQuery(coin.mint));
  const trade = trades.data?.find((t) => t.signature === signature);
  const solPrice = useSolPrice();
  return (
    <p className="trade-copy">
      {trade
        ? `Copying ${personName(trade)}, who ${trade.side === "BUY" ? "bought" : "sold"} ${moneyText(toBigInt(trade.lamports), solPrice)} ${formatAgo(trade.at, now)}. `
        : "Copying a trade. "}
      You pick the size and sign it yourself. The price has moved since.{" "}
      <Link
        href={coinHref(coin.mint)}
        className="inline-link"
        scroll={false}
      >
        Stop copying
      </Link>
    </p>
  );
}

/** The last tenth of a run. Said once, plainly, where the decision is made. */
export function LastCall({ coin }: { readonly coin: ListedCoin }): ReactNode {
  const now = useNowSeconds();
  if (coin.venue !== "MEEMS" || !coin.run) {
    return null;
  }
  const { remaining, phase } = lifeAt(
    toSeconds(coin.run.startedAt),
    toSeconds(coin.run.endsAt),
    coin.alive,
    now,
  );
  if (phase !== "ending" || remaining === null) {
    return null;
  }
  return (
    <p className="last-call num">
      <strong>Closes in {formatRemaining(remaining)}.</strong> After that you can&apos;t sell here.
    </p>
  );
}

function QuoteFacts({
  quote,
  decimals,
  coin,
}: {
  readonly quote: TradeQuote;
  readonly decimals: number;
  readonly coin: ListedCoin;
}): ReactNode {
  const out = (amount: bigint): ReactNode =>
    quote.side === "BUY" ? (
      `${formatTokenAmount(amount, decimals)} $${coin.symbol}`
    ) : (
      <Money lamports={amount} />
    );
  return (
    <dl className="facts num">
      <div className="facts-main">
        <dt>You get about</dt>
        <dd>{out(quote.amountOut)}</dd>
      </div>
      <div>
        <dt>At the very least</dt>
        <dd>{out(quote.minimumOut)}</dd>
      </div>
      {quote.priceImpactBps !== null && (
        <div data-warn={quote.priceImpactBps >= 500}>
          <dt>You move the price</dt>
          <dd>{formatBps(quote.priceImpactBps)}</dd>
        </div>
      )}
      {quote.feeLamports > 0n && (
        <div>
          <dt>
            {coin.venue !== "MEEMS"
              ? "MEEMS fee, included"
              : quote.side === "BUY"
                ? "Fee, included"
                : "Exchange fee. MEEMS takes none"}
          </dt>
          <dd>
            <Money lamports={quote.feeLamports} />
          </dd>
        </div>
      )}
      {quote.funding && (
        <div>
          <dt>Approvals</dt>
          <dd>2. First into SOL, then the buy</dd>
        </div>
      )}
      {quote.route === "JUPITER" && (
        <div>
          <dt>Routed by</dt>
          <dd>Jupiter</dd>
        </div>
      )}
    </dl>
  );
}

export function TradePanel({ coin, side: startSide, copiedFrom }: TradePanelProps): ReactNode {
  const client = useQueryClient();
  const { session } = useWallet();
  const signIn = useSignIn();
  const config = useQuery(configQuery);
  const now = useNowSeconds();
  const dead = isCoinDead(coin, now);
  const [side, setSide] = useState<Side>(startSide);
  const [amount, setAmount] = useState("");
  const { slippageBps, speed } = useTradePrefs();

  const wallet = session?.address ?? "";
  const spend = useSpend(wallet);
  const decimals = useQuery({
    queryKey: ["decimals", coin.mint],
    queryFn: async () => (await loadSolana()).fetchTokenDecimals(coin.mint),
    enabled: !dead && (session !== null || side === "SELL" || spend.typed.text !== ""),
    staleTime: Number.POSITIVE_INFINITY,
  });
  const held = useQuery({
    queryKey: ["held", wallet, coin.mint],
    queryFn: async () => (await loadSolana()).fetchTokenBalance(wallet, coin.mint),
    enabled: !dead && wallet !== "",
  });
  const solHeld = spend.tokens.find((token) => token.mint === WSOL)?.amount ?? null;

  const payMint = side === "BUY" ? spend.token.mint : null;
  const amountIn =
    side === "BUY"
      ? spend.amount
      : decimals.data === undefined
        ? null
        : parseUnits(amount, decimals.data);
  const hasAmount = amountIn !== null && amountIn > 0n;
  const closed = coin.venue !== "MEEMS" && config.data?.externalTradingOpen === false;

  const quote = useQuery({
    queryKey: ["quote", coin.mint, side, payMint, String(amountIn), slippageBps],
    queryFn: async ({ signal }) => {
      await settle(350, signal);
      const { quoteCurveTrade } = await loadSolana();
      return quoteCurveTrade({
        coin: tradableCoin(coin),
        side,
        amountIn: amountIn ?? 0n,
        slippageBps,
        ...(payMint ? { payMint } : {}),
      });
    },
    enabled: !dead && hasAmount && !closed,
    refetchInterval: 12_000,
    staleTime: 8_000,
    structuralSharing: false,
    retry: false,
  });

  const order = useMutation({
    mutationFn: async (input: { readonly quote: TradeQuote; readonly wallet: WalletSession }) => {
      if (dead) {
        throw new Error("Trading closes at zero.");
      }
      const { trade } = await loadSolana();
      return trade(
        {
          coin: tradableCoin(coin),
          quote: input.quote,
          speed,
          ...(copiedFrom ? { copiedFrom } : {}),
        },
        input.wallet,
      );
    },
    onSuccess: () => {
      track("trade");
      setAmount("");
      spend.clear();
      const refresh = () => {
        for (const queryKey of [
          ["coin", coin.mint],
          ["balance", wallet],
          ["held", wallet, coin.mint],
          ["profile", wallet],
        ]) {
          void client.invalidateQueries({ queryKey });
        }
      };
      // The node answering a balance can be a few seconds behind the trade, so ask again.
      refresh();
      setTimeout(refresh, 3_000);
      setTimeout(refresh, 9_000);
    },
  });

  if (order.isSuccess && decimals.data !== undefined) {
    return (
      <div className="trade">
        <TradeDone
          quote={order.variables.quote}
          symbol={coin.symbol}
          decimals={decimals.data}
          held={held.data}
          solHeld={solHeld}
          updating={held.isFetching}
          href={explorerTx(order.data.signature, coin)}
          onAgain={() => order.reset()}
        >
          {order.variables.quote.side === "BUY" && !dead && <AlertButton coin={coin} />}
        </TradeDone>
      </div>
    );
  }

  if (dead) {
    return (
      <section
        className="trade-closed"
        aria-label={`${coin.name} is dead`}
      >
        <p className="trade-closed-title">Trading closes at zero.</p>
        <p className="quiet">
          This meemcoin&apos;s run ended, so MEEMS no longer opens buy or sell orders for it.
        </p>
      </section>
    );
  }

  const tooMuch =
    session !== null &&
    (side === "BUY" ? spend.tooMuch : hasAmount && held.data !== undefined && amountIn > held.data);
  const change = (next: Side) => {
    setSide(next);
    setAmount("");
    order.reset();
  };
  const type = (value: string) => {
    setAmount(value.replace(",", ".").replace(/[^\d.]/g, ""));
    order.reset();
  };

  const problem = closed
    ? "Trading meemcoins from other launchpads is off right now."
    : (side === "BUY" ? spend.typed.text : amount) !== "" &&
        amountIn === null &&
        (side === "BUY" || decimals.data !== undefined)
      ? "That is not an amount this meemcoin can use."
      : tooMuch
        ? side === "BUY"
          ? `That is more ${spend.token.symbol} than this wallet holds.`
          : `That is more $${coin.symbol} than this wallet holds.`
        : (quote.error?.message ?? decimals.error?.message ?? null);
  const unconfirmed = order.error ? signatureOf(order.error) : null;
  const verb = side === "BUY" ? "Buy" : "Sell";
  const venueLabel = externalVenueLabel(coin.venue);

  return (
    <form
      className="trade"
      aria-label={`Trade ${coin.name}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (!dead && quote.data && session && !tooMuch) {
          order.mutate({ quote: quote.data, wallet: session });
        }
      }}
    >
      <fieldset
        className="switch"
        disabled={order.isPending}
      >
        <legend className="sr-only">Buy or sell</legend>
        {(["BUY", "SELL"] as const).map((s) => (
          <label key={s}>
            <input
              type="radio"
              name="side"
              checked={side === s}
              onChange={() => change(s)}
            />
            <span>{s === "BUY" ? "Buy" : "Sell"}</span>
          </label>
        ))}
      </fieldset>

      <LastCall coin={coin} />

      {copiedFrom && (
        <CopiedTrade
          coin={coin}
          signature={copiedFrom}
        />
      )}

      {session && (
        <p
          className="num trade-balance"
          aria-live="polite"
        >
          <span className="quiet">Balance</span>
          <strong>{solHeld === null ? "… SOL" : `${formatTokenAmount(solHeld, 9)} SOL`}</strong>
          <strong>
            {held.data === undefined || decimals.data === undefined
              ? `… $${coin.symbol}`
              : `${formatTokenAmount(held.data, decimals.data)} $${coin.symbol}`}
          </strong>
        </p>
      )}

      {side === "BUY" ? (
        <SpendField
          spend={spend}
          label="Spend"
          disabled={order.isPending}
        />
      ) : (
        <div className="amount">
          <label htmlFor="trade-amount">Sell</label>
          <div className="amount-line">
            <input
              id="trade-amount"
              className="num"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={amount}
              disabled={order.isPending}
              aria-describedby="trade-help"
              aria-invalid={problem !== null && hasAmount}
              onChange={(event) => type(event.target.value)}
            />
            <span>${coin.symbol}</span>
          </div>
          <div className="amount-picks num">
            {SELL_PRESETS.map((percent) => (
              <button
                key={String(percent)}
                type="button"
                disabled={!held.data || decimals.data === undefined || order.isPending}
                onClick={() =>
                  type(
                    formatUnits(
                      ((held.data ?? 0n) * percent) / 100n,
                      decimals.data ?? 0,
                      decimals.data ?? 0,
                    ).replaceAll(",", ""),
                  )
                }
              >
                {percent === 100n ? "All" : `${percent}%`}
              </button>
            ))}
          </div>
        </div>
      )}

      {quote.data && hasAmount && decimals.data !== undefined && (
        <QuoteFacts
          quote={quote.data}
          decimals={decimals.data}
          coin={coin}
        />
      )}

      <div
        id="trade-help"
        className="trade-help"
      >
        {problem && <p role="alert">{problem}</p>}
      </div>

      {session ? (
        <button
          type="submit"
          className="btn btn-primary btn-full trade-submit"
          disabled={!quote.data || !hasAmount || tooMuch || closed || order.isPending}
        >
          {order.isPending
            ? "Approve it in your wallet"
            : quote.isFetching && !quote.data
              ? "Getting a price"
              : hasAmount
                ? `${verb} $${coin.symbol}`
                : "Enter an amount"}
        </button>
      ) : (
        <button
          type="button"
          className="btn btn-primary btn-full trade-submit"
          onClick={signIn}
        >
          Sign in to trade
        </button>
      )}

      <details className="slippage">
        <summary className="num">
          <TradeSettingsSummary />
        </summary>
        <TradeSettings />
      </details>

      <div
        className="trade-result"
        aria-live="polite"
      >
        {order.isPending && (
          <p>After you approve, Solana usually needs a few seconds to confirm.</p>
        )}
        {order.isError && (
          <p data-bad="true">
            {order.error.message}
            {unconfirmed && (
              <>
                {" "}
                <a
                  href={explorerTx(unconfirmed, coin)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-link"
                >
                  Check it before you try again
                </a>
              </>
            )}
          </p>
        )}
      </div>

      <p className="fine">
        {coin.venue === "MEEMS"
          ? "Trading closes at zero. You may not find a buyer before the clock runs out."
          : `${venueLabel === "another launchpad" ? "This meemcoin comes from another launchpad" : `This is a ${venueLabel} meemcoin`}. MEEMS does not run it, and it has no clock or survival pot here.`}
      </p>
    </form>
  );
}
