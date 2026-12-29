"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";
import { Toy } from "@/components/landing/toy";
import { Money } from "@/components/money";
import { StakeSection } from "@/components/stake-section";
import { Loading, Trouble } from "@/components/states";
import { coinQuery, earningsQuery, feedQuery } from "@/lib/api";
import { useNowSeconds } from "@/lib/clock";
import { coinHref, safeMedia } from "@/lib/coins";
import { loadSolana, tradableCoin } from "@/lib/execute";
import { formatRemaining, plural, toBigInt, toSeconds } from "@/lib/format";
import type { Earnings } from "@/lib/launchpad/types";
import { useWallet, type WalletSession } from "@/lib/wallet";

const POTS = { feed: "ENDING", venue: "MEEMS", q: "" } as const;

const sum = (items: readonly { readonly lamports: string }[]): bigint =>
  items.reduce((total, { lamports }) => total + toBigInt(lamports), 0n);

function CoinPicture({
  url,
  symbol,
}: {
  readonly url: string | null;
  readonly symbol: string;
}): ReactNode {
  const media = safeMedia(url);
  return media ? (
    // biome-ignore lint/performance/noImgElement: creator media of unknown size
    <img
      className="earn-picture"
      src={media}
      alt=""
      loading="lazy"
    />
  ) : (
    <span className="earn-picture">{symbol.charAt(0)}</span>
  );
}

/** The exchange keeps a small creator fee on every trade. Unlike ours it has to be collected. */
function CollectButton({
  mint,
  wallet,
}: {
  readonly mint: string;
  readonly wallet: WalletSession;
}): ReactNode {
  const client = useQueryClient();
  const collect = useMutation({
    mutationFn: async () => {
      const coin = await client.fetchQuery(coinQuery(mint));
      if (!coin) {
        throw new Error("MEEMS could not find that coin. Try again.");
      }
      const { claimCreatorFees } = await loadSolana();
      return claimCreatorFees({ coin: tradableCoin(coin) }, wallet);
    },
  });
  return (
    <span className="earn-collect">
      <button
        type="button"
        className="btn btn-small"
        disabled={collect.isPending || collect.isSuccess}
        onClick={() => collect.mutate()}
      >
        {collect.isPending ? "Approve it" : collect.isSuccess ? "Collected" : "Collect extra"}
      </button>
      {collect.isError && <span role="alert">{collect.error.message}</span>}
    </span>
  );
}

function Mine({
  earnings,
  wallet,
}: {
  readonly earnings: Earnings;
  readonly wallet: WalletSession;
}): ReactNode {
  const { coins, pots } = earnings;
  const waiting = pots.filter((pot) => pot.paidSignature === null);
  const totals = [
    { label: "Your meemcoins paid you", lamports: sum(coins) },
    { label: "Won by holding", lamports: sum(pots) },
    { label: "Of that, on its way", lamports: sum(waiting) },
  ];
  return (
    <section
      className="earn-mine"
      aria-label="Your earnings"
    >
      <dl className="earn-totals num">
        {totals.map(({ label, lamports }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <Money lamports={lamports} />
            </dd>
          </div>
        ))}
      </dl>
      {coins.length > 0 && (
        <>
          <h2>Your meemcoins</h2>
          <ul className="earn-list">
            {coins.map((coin) => (
              <li key={coin.mint}>
                <Link href={coinHref(coin.mint)}>
                  <CoinPicture
                    url={coin.mediaUrl}
                    symbol={coin.symbol}
                  />
                  <span>
                    <strong>${coin.symbol}</strong>
                    <span className="quiet num">{plural(coin.buys, "paid buy")}</span>
                  </span>
                </Link>
                <b>
                  <Money lamports={toBigInt(coin.lamports)} />
                </b>
                <CollectButton
                  mint={coin.mint}
                  wallet={wallet}
                />
              </li>
            ))}
          </ul>
          <p className="quiet">
            Your share of every buy is already in your wallet. &quot;Collect extra&quot; picks up
            the small creator cut the exchange keeps for you.
          </p>
        </>
      )}
      {pots.length > 0 && (
        <>
          <h2>Pots you stayed for</h2>
          <ul className="earn-list">
            {pots.map((pot) => (
              <li key={`${pot.mint}:${pot.run}`}>
                <Link href={coinHref(pot.mint)}>
                  <CoinPicture
                    url={pot.mediaUrl}
                    symbol={pot.symbol}
                  />
                  <span>
                    <strong>${pot.symbol}</strong>
                    <span className="quiet">{pot.king ? "You were King" : "You survived"}</span>
                  </span>
                </Link>
                <b>
                  <Money lamports={toBigInt(pot.lamports)} />
                </b>
                {pot.paidSignature ? (
                  <a
                    className="inline-link"
                    href={`https://solscan.io/tx/${pot.paidSignature}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Paid
                  </a>
                ) : (
                  <span className="quiet">On its way</span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function OpenPots(): ReactNode {
  const now = useNowSeconds();
  const feed = useQuery(feedQuery(POTS));
  const open = (feed.data ?? []).filter(({ run }) => run !== null).slice(0, 6);
  if (open.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby="pots-title">
      <h2 id="pots-title">Pots filling right now</h2>
      <ul className="earn-list">
        {open.map(
          (coin) =>
            coin.run && (
              <li key={coin.mint}>
                <Link href={coinHref(coin.mint)}>
                  <CoinPicture
                    url={coin.meem.mediaUrl}
                    symbol={coin.symbol}
                  />
                  <span>
                    <strong>${coin.symbol}</strong>
                    <span className="quiet num">
                      {now === null
                        ? ""
                        : `${formatRemaining(Math.max(0, toSeconds(coin.run.endsAt) - now))} left`}
                    </span>
                  </span>
                </Link>
                <b>
                  <Money lamports={toBigInt(coin.run.potLamports)} />
                </b>
              </li>
            ),
        )}
      </ul>
    </section>
  );
}

export function EarnPage(): ReactNode {
  const { session } = useWallet();
  const earnings = useQuery(earningsQuery(session?.address ?? ""));
  return (
    <div className="earn">
      <header className="earn-head">
        <h1>Earn</h1>
        <nav
          className="section-tabs"
          aria-label="Sections"
        >
          <a href="#pots">Pots and fees</a>
          <a href="#stake">Stake $MEEMS</a>
        </nav>
      </header>

      <div
        id="pots"
        className="earn-section"
      >
        {session && earnings.isPending && <Loading label="Counting it up" />}
        {session && earnings.isError && (
          <Trouble
            error={earnings.error}
            onRetry={() => void earnings.refetch()}
          />
        )}
        {session && earnings.data && (
          <Mine
            earnings={earnings.data}
            wallet={session}
          />
        )}

        <h2 className="earn-now">Earn right now</h2>
        <div className="earn-ways">
          <Link
            href="/markets"
            className="earn-way"
          >
            <h3>Hold to zero</h3>
            <p>
              Every buy here feeds the coin&apos;s pot. Be in by halfway, don&apos;t sell, and you
              split it at zero. The more you hold and the longer you hold it, the bigger your cut.
            </p>
            <span className="fact-go">Find a coin</span>
            <Toy name="crown" />
          </Link>
          <Link
            href="/launch"
            className="earn-way"
          >
            <h3>Launch one</h3>
            <p>
              You get a cut of every buy made here. It goes straight to your wallet, with nothing to
              claim. You choose how much to share with your holders.
            </p>
            <span className="fact-go">Launch</span>
            <Toy name="cat" />
          </Link>
        </div>

        <OpenPots />
        <p className="quiet earn-fine">
          MEEMS signs the pot payouts, so they can take a little while. A pot can be tiny, and the
          coin itself can be worth nothing at zero.
        </p>
      </div>

      <StakeSection />
    </div>
  );
}
