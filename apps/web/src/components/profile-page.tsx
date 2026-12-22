"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type ReactNode, useContext, useState } from "react";
import { AgentBadge } from "@/components/launch/agent";
import { defaultAvatarFor, Face, GoldCheck } from "@/components/marks";
import { Money } from "@/components/money";
import { useSignIn } from "@/components/privy-wallet";
import { ProfileEditor } from "@/components/profile-edit";
import { formatRunTierPill } from "@/components/run-picker";
import { ShareButton } from "@/components/share";
import { Sol } from "@/components/sol";
import { Empty, Loading, Trouble } from "@/components/states";
import { Tape } from "@/components/tape";
import { WallPiece } from "@/components/wall";
import {
  balanceQuery,
  holdingsQuery,
  profileQuery,
  proveX,
  setFollow,
  type WalletDraft,
  walletCoinsQuery,
  walletDrafts,
  walletTradesQuery,
} from "@/lib/api";
import { useNowSeconds } from "@/lib/clock";
import { coinHref, safeMedia } from "@/lib/coins";
import { loadSolana } from "@/lib/execute";
import {
  formatBps,
  formatHeld,
  formatRemaining,
  formatSignedSol,
  formatTokenAmount,
  formatUtc,
  personName,
  plural,
  shortAddress,
  toBigInt,
} from "@/lib/format";
import type { BurnBadge, Holding, Profile } from "@/lib/launchpad/types";
import { moneyText, useSolPrice } from "@/lib/money";
import { resultOf } from "@/lib/share-card";
import { PrivyWalletContext, useWallet } from "@/lib/wallet";

function XIcon(): ReactNode {
  return (
    <svg
      className="x-icon"
      viewBox="0 0 24 24"
      width={14}
      height={14}
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function FollowButton({ target }: { readonly target: string }): ReactNode {
  const { session } = useWallet();
  const signIn = useSignIn();
  const follow = useMutation({
    mutationFn: async (action: "follow" | "unfollow") => {
      if (!session) {
        throw new Error("Sign in to follow people.");
      }
      const { signRequest } = await loadSolana();
      return setFollow(action, await signRequest(action, { target }, session));
    },
  });
  const following = follow.data === true;
  return (
    <>
      <button
        type="button"
        className="btn btn-light"
        disabled={follow.isPending}
        onClick={() => (session ? follow.mutate(following ? "unfollow" : "follow") : signIn())}
      >
        {following ? "Following" : "Follow"}
      </button>
      {follow.isError && (
        <span
          className="fine"
          role="alert"
        >
          {follow.error.message}
        </span>
      )}
    </>
  );
}

function HoldingRow({
  holding,
  who,
  mine,
}: {
  readonly holding: Holding;
  readonly who: string;
  readonly mine: boolean;
}): ReactNode {
  const result = resultOf(holding);
  const picture = safeMedia(holding.mediaUrl);
  const still = toBigInt(holding.tokens) > 0n;
  const price = useSolPrice();
  return (
    <li className="bag">
      <Link
        href={coinHref(holding.mint)}
        className="bag-coin"
      >
        {picture ? (
          // biome-ignore lint/performance/noImgElement: creator media
          <img
            src={picture}
            alt=""
            loading="lazy"
          />
        ) : (
          <span
            className="bag-blank"
            aria-hidden="true"
          />
        )}
        <span>
          <strong>${holding.symbol}</strong>
          <span className="quiet num">
            {still
              ? result.value === null
                ? `Paid ${moneyText(result.cost, price)}, no price now`
                : `Paid ${moneyText(result.cost, price)}, worth ${moneyText(result.value, price)}`
              : "Sold all of it"}
          </span>
        </span>
      </Link>
      <span
        className="bag-result num"
        data-way={result.total < 0n ? "down" : "up"}
      >
        <Money
          lamports={result.total}
          signed
        />
      </span>
      {mine && (
        <ShareButton
          subject={{ type: "pnl", holding, who }}
          label={result.total < 0n ? "Share the damage" : "Share"}
          className="btn btn-small btn-quiet"
        />
      )}
    </li>
  );
}

/** Connecting X is what earns the gold check. Already connected means one more tap to prove it. */
function GetGoldCheck({ wallet }: { readonly wallet: string }): ReactNode {
  const privy = useContext(PrivyWalletContext);
  const client = useQueryClient();
  const connected = Boolean(privy?.twitterHandle);
  const get = useMutation({
    mutationFn: async () => {
      if (!privy) {
        throw new Error("Connecting X isn't available right now.");
      }
      if (!connected) {
        await privy.connectX();
        return;
      }
      const token = await privy.accessToken();
      if (!token) {
        throw new Error("Sign in again, then try once more.");
      }
      await proveX(token);
      await client.invalidateQueries({ queryKey: ["profile", wallet] });
    },
  });
  return (
    <>
      <button
        type="button"
        className="btn btn-gold"
        disabled={get.isPending}
        onClick={() => get.mutate()}
      >
        <XIcon />
        {connected ? "Claim your gold check" : "Connect X, get the gold check"}
      </button>
      {get.isError && <span role="alert">{get.error.message}</span>}
    </>
  );
}

function TraderView({
  profile,
  mine,
}: {
  readonly profile: Profile;
  readonly mine: boolean;
}): ReactNode {
  const price = useSolPrice();
  const balance = useQuery(balanceQuery(profile.wallet));
  const holdings = useQuery(holdingsQuery(profile.wallet));
  const trades = useQuery(walletTradesQuery(profile.wallet));

  const holdingsList = holdings.data ?? [];
  const tradesList = trades.data ?? [];
  const burnCount = tradesList.filter((t) => t.side === "BURN").length;
  const tradeCount = tradesList.length - burnCount;
  const totalPnl = holdingsList.reduce((sum, h) => sum + resultOf(h).total, 0n);
  const unpriced = holdings.data?.some((h) => h.valueLamports === null && h.tokens !== "0");
  const holdingsValueLamports = holdingsList.reduce((sum, h) => {
    if (toBigInt(h.tokens) <= 0n || h.valueLamports === null) {
      return sum;
    }
    return sum + toBigInt(h.valueLamports);
  }, 0n);
  const walletLamports = balance.data ?? 0n;
  const portfolioLamports = walletLamports + holdingsValueLamports;
  const portfolioLoading = balance.isPending && holdings.isPending;
  const pnlWay = totalPnl > 0n ? "up" : totalPnl < 0n ? "down" : "flat";

  return (
    <div className="trader">
      <section
        className="portfolio-strip"
        aria-label="Portfolio and trading stats"
      >
        <article className="stat-card">
          <span className="stat-label">Worth</span>
          <strong className="stat-value num">
            {portfolioLoading ? "—" : <Money lamports={portfolioLamports} />}
          </strong>
          <span className="stat-sub num">
            {portfolioLoading
              ? "Reading wallet and bags"
              : balance.data !== undefined
                ? `${moneyText(balance.data, price)} wallet + ${moneyText(holdingsValueLamports, price)} bags`
                : `${moneyText(holdingsValueLamports, price)} in priced bags`}
          </span>
        </article>

        <article className="stat-card">
          <span className="stat-label">Traded</span>
          <strong className="stat-value num">
            {holdings.isPending && trades.isPending ? "—" : plural(holdingsList.length, "meemcoin")}
          </strong>
          <span className="stat-sub num">
            {trades.isPending
              ? "Loading trade history"
              : `${plural(tradeCount, "trade")}${burnCount > 0 ? ` · ${plural(burnCount, "burn")}` : ""}`}
          </span>
        </article>

        <article className="stat-card">
          <span className="stat-label">Profit</span>
          <strong
            className="stat-value num"
            data-pnl={holdings.isPending ? "flat" : pnlWay}
          >
            {holdings.isPending ? (
              "—"
            ) : (
              <>
                {formatSignedSol(totalPnl)} <Sol />
              </>
            )}
          </strong>
          <span className="stat-sub">
            {holdings.isPending
              ? "Calculating realized and open PnL"
              : holdingsList.length === 0
                ? "No meemcoin trades yet"
                : unpriced
                  ? "Realized + priced bags"
                  : "Realized + unrealized"}
          </span>
        </article>
      </section>

      <section aria-labelledby="bags-title">
        <h2 id="bags-title">Bags</h2>
        {holdings.isPending && <Loading label="Loading holdings" />}
        {holdings.isError && (
          <Trouble
            error={holdings.error}
            onRetry={() => void holdings.refetch()}
          />
        )}
        {holdings.data?.length === 0 && (
          <p className="quiet">
            {mine ? "You hold no meemcoins from MEEMS yet." : "Holding no meemcoins from MEEMS."}
          </p>
        )}
        {holdings.data && holdings.data.length > 0 && (
          <>
            <p className="bags-total num">
              {formatSignedSol(totalPnl)} <Sol /> all together
              <span className="quiet">
                {" "}
                after average cost{unpriced ? ", leaving out meemcoins with no price" : ""}
              </span>
            </p>
            <ul className="bags">
              {holdings.data.map((h) => (
                <HoldingRow
                  key={h.mint}
                  holding={h}
                  who={personName(profile)}
                  mine={mine}
                />
              ))}
            </ul>
          </>
        )}
      </section>
      <section aria-labelledby="moves-title">
        <h2 id="moves-title">Moves</h2>
        {trades.isPending && <Loading label="Loading trades" />}
        {trades.isError && (
          <Trouble
            error={trades.error}
            onRetry={() => void trades.refetch()}
          />
        )}
        {trades.data?.length === 0 && <p className="quiet">No moves yet.</p>}
        {trades.data && trades.data.length > 0 && (
          <Tape
            trades={trades.data.slice(0, 40)}
            showCoin
            showWho={false}
          />
        )}
      </section>
    </div>
  );
}

function MakerView({
  profile,
  mine,
}: {
  readonly profile: Profile;
  readonly mine: boolean;
}): ReactNode {
  const coins = useQuery(walletCoinsQuery(profile.wallet));
  if (coins.isPending) {
    return <Loading label="Loading their meemcoins" />;
  }
  if (coins.isError) {
    return (
      <Trouble
        error={coins.error}
        onRetry={() => void coins.refetch()}
      />
    );
  }
  if (coins.data.length === 0) {
    return (
      <Empty
        title={mine ? "You have not launched a meemcoin yet." : "Has not launched a meemcoin yet."}
        action={
          mine ? (
            <Link
              href="/launch"
              className="btn btn-light"
            >
              Launch a meemcoin
            </Link>
          ) : undefined
        }
      />
    );
  }
  return (
    <div className="wall">
      {coins.data.map((coin) => (
        <WallPiece
          key={coin.mint}
          coin={coin}
        />
      ))}
    </div>
  );
}

function DraftsView(): ReactNode {
  const { session } = useWallet();
  const now = useNowSeconds();
  const [drafts, setDrafts] = useState<readonly WalletDraft[] | null>(null);
  const load = useMutation({
    mutationFn: async () => {
      if (!session) {
        throw new Error("Sign in to see your drafts.");
      }
      const { signRequest } = await loadSolana();
      return walletDrafts(await signRequest("drafts", {}, session));
    },
    onSuccess: (next) => setDrafts(next),
  });
  const live = drafts?.filter((draft) => now === null || draft.expiresAt > now) ?? [];
  const unlock = (
    <button
      type="button"
      className="btn btn-light"
      disabled={load.isPending}
      onClick={() => load.mutate()}
    >
      {load.isPending
        ? "Waiting for your signature"
        : drafts === null
          ? "Show my drafts"
          : "Refresh"}
    </button>
  );

  return (
    <section
      className="drafts"
      aria-labelledby="drafts-title"
    >
      <div className="drafts-head">
        <h2 id="drafts-title">Drafts</h2>
        <p className="quiet">
          Launches your agents prepared for this wallet. Sign a message to see them — it does not
          move any money.
        </p>
      </div>
      {drafts === null ? (
        <div className="draft-actions">{unlock}</div>
      ) : live.length === 0 ? (
        <Empty
          title="No drafts waiting."
          action={unlock}
        >
          When an agent using one of your keys prepares a launch, it will wait here for you to check
          and sign.
        </Empty>
      ) : (
        <>
          <ul className="draft-list">
            {live.map((draft) => (
              <li
                className="draft-row"
                key={draft.id}
              >
                <div className="draft-main">
                  <p className="draft-title">
                    <strong>${draft.symbol}</strong>
                    <span>{draft.name}</span>
                  </p>
                  <div className="draft-meta">
                    <AgentBadge name={draft.agent} />
                    <span>{formatRunTierPill(draft.runTier)}</span>
                    <span>
                      {now === null
                        ? `Expires ${formatUtc(draft.expiresAt)}`
                        : `Expires in ${formatRemaining(draft.expiresAt - now)}`}
                    </span>
                  </div>
                  {draft.preview && <p className="draft-preview">{draft.preview}</p>}
                </div>
                <Link
                  href={`/launch?draft=${encodeURIComponent(draft.id)}`}
                  className="btn btn-primary"
                >
                  Review &amp; sign
                </Link>
              </li>
            ))}
          </ul>
          <div className="draft-actions">{unlock}</div>
        </>
      )}
      {load.isError && (
        <p
          role="alert"
          data-bad="true"
        >
          {load.error.message}
        </p>
      )}
    </section>
  );
}

const TOKEN_DECIMALS = 6;

const TIER_NAME: Record<BurnBadge["tier"], string> = {
  ASH: "Ash",
  SPARK: "Spark",
  FLAME: "Flame",
  BLAZE: "Blaze",
};

function BurnCrest(): ReactNode {
  return (
    <svg
      className="burn-badge-crest"
      viewBox="0 0 24 24"
      width={16}
      height={16}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12.6 2.2c.4 3.1-1.3 4.9-2.9 6.6-1.6 1.7-3.4 3.6-3.4 6.4A5.7 5.7 0 0 0 12 21a5.7 5.7 0 0 0 5.7-5.8c0-3.3-2.1-5.5-3-7-.3 1.5-1.2 2.4-2.3 2.9 1-2.2 1.5-5.3.2-8.9Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M12 18.2a2.5 2.5 0 0 0 2.5-2.5c0-1.4-.9-2.4-1.7-3.3-.6.9-1.5 1.4-2 2.2-.3.4-.5.9-.5 1.4A2.2 2.2 0 0 0 12 18.2Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** Burn badges (D23): collectible cards, one per meemcoin, tier from share of supply burned. */
function Badges({ badges }: { readonly badges: readonly BurnBadge[] }): ReactNode {
  return (
    <section
      className="badges"
      aria-label="Burn badges"
    >
      <div className="badges-head">
        <h2 className="badges-title">Burn badges</h2>
        <span className="badges-count num">{plural(badges.length, "meemcoin")}</span>
      </div>
      <ul className="burn-badges-grid">
        {badges.map((badge) => {
          const thumb = safeMedia(badge.mediaUrl ?? null) ?? defaultAvatarFor(badge.mint);
          const symbol = badge.symbol || shortAddress(badge.mint);
          return (
            <li key={badge.mint}>
              <Link
                href={coinHref(badge.mint)}
                className="burn-badge-card"
                data-tier={badge.tier}
              >
                <div className="burn-badge-top">
                  {/* biome-ignore lint/performance/noImgElement: meemcoin artwork or deterministic avatar */}
                  <img
                    className="burn-badge-thumb"
                    src={thumb}
                    alt=""
                    loading="lazy"
                  />
                  <div className="burn-badge-identity">
                    <strong className="burn-badge-symbol">${symbol}</strong>
                    <span className="burn-badge-tier">
                      <BurnCrest />
                      {TIER_NAME[badge.tier]}
                    </span>
                  </div>
                </div>
                <div className="burn-badge-stats num">
                  <span className="burn-badge-amount">
                    {formatTokenAmount(toBigInt(badge.tokens), TOKEN_DECIMALS)} burned
                  </span>
                  <span className="burn-badge-share">{formatBps(badge.shareBps)} supply</span>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ProfileView({ profile }: { readonly profile: Profile }): ReactNode {
  const params = useSearchParams();
  const { session } = useWallet();
  const mine = session?.address === profile.wallet;
  const [editing, setEditing] = useState(false);
  const asked = params.get("view");
  const view =
    asked === "made" || asked === "trades" || (asked === "drafts" && mine)
      ? asked
      : profile.coinsCreated > 0
        ? "made"
        : "trades";
  const id = params.get("id");
  const viewHref = (next: string): string =>
    `/u?${new URLSearchParams({ ...(id ? { id } : {}), view: next })}`;

  return (
    <div className="person">
      <header className="person-head">
        <Face
          wallet={profile.wallet}
          avatarUrl={profile.avatarUrl}
          size="large"
        />
        <div className="person-who">
          <h1>
            {profile.name ?? personName(profile)}
            {profile.xHandle && <GoldCheck handle={profile.xHandle} />}
          </h1>
          <p className="person-ids">
            {profile.name && profile.handle && <span>@{profile.handle}</span>}
            {profile.xHandle && (
              <a
                href={`https://x.com/${encodeURIComponent(profile.xHandle)}`}
                target="_blank"
                rel="noreferrer"
              >
                <XIcon />@{profile.xHandle}
              </a>
            )}
            <a
              href={`https://solscan.io/account/${encodeURIComponent(profile.wallet)}`}
              target="_blank"
              rel="noreferrer"
              className="num"
            >
              {profile.name || profile.handle ? shortAddress(profile.wallet) : "View on Solscan"}
            </a>
          </p>
          <p className="person-follow num">
            <span>
              <strong>{profile.followers}</strong>{" "}
              {profile.followers === 1 ? "follower" : "followers"}
            </span>
            <span>
              <strong>{profile.following}</strong> following
            </span>
          </p>
          {profile.bio && <p className="person-bio">{profile.bio}</p>}
          <div className="person-do">
            {mine && session ? (
              <>
                <button
                  type="button"
                  className="btn btn-light"
                  onClick={() => setEditing(true)}
                >
                  Edit
                </button>
                <Link
                  href="/settings"
                  className="btn"
                >
                  Preferences
                </Link>
                {!profile.xHandle && <GetGoldCheck wallet={profile.wallet} />}
              </>
            ) : (
              <FollowButton target={profile.wallet} />
            )}
            {profile.runsSurvived > 0 && (
              <ShareButton
                subject={{ type: "survivor", profile }}
                label="Share"
              />
            )}
          </div>
        </div>
      </header>

      <dl className="person-stats num">
        {[
          { label: "Runs survived", value: String(profile.runsSurvived) },
          { label: "Crowns", value: String(profile.crowns) },
          {
            label: "Longest hold",
            value: profile.longestHoldSeconds > 0 ? formatHeld(profile.longestHoldSeconds) : "0",
          },
          { label: "Launched", value: String(profile.coinsCreated) },
        ].map(({ label, value }) => (
          <div key={label}>
            <dd>{value}</dd>
            <dt>{label}</dt>
          </div>
        ))}
      </dl>

      {profile.badges.length > 0 && <Badges badges={profile.badges} />}

      <nav
        className="feed-tabs person-tabs"
        aria-label="Profile views"
      >
        <Link
          href={viewHref("made")}
          aria-current={view === "made" ? "page" : undefined}
          scroll={false}
        >
          Made
        </Link>
        <Link
          href={viewHref("trades")}
          aria-current={view === "trades" ? "page" : undefined}
          scroll={false}
        >
          Traded
        </Link>
        {mine && (
          <Link
            href={viewHref("drafts")}
            aria-current={view === "drafts" ? "page" : undefined}
            scroll={false}
          >
            Drafts
          </Link>
        )}
      </nav>
      {view === "drafts" ? (
        <DraftsView />
      ) : view === "made" ? (
        <MakerView
          profile={profile}
          mine={mine}
        />
      ) : (
        <TraderView
          profile={profile}
          mine={mine}
        />
      )}
      {editing && session && (
        <ProfileEditor
          profile={profile}
          wallet={session}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}

export function ProfilePage(): ReactNode {
  const id = useSearchParams().get("id") ?? "";
  const { session } = useWallet();
  const signIn = useSignIn();
  const who = id || session?.address || "";
  const profile = useQuery(profileQuery(who));

  if (!who) {
    return (
      <Empty
        title="Who are you?"
        action={
          <button
            type="button"
            className="btn btn-primary btn-big"
            onClick={signIn}
          >
            Sign in
          </button>
        }
      >
        <p>
          Your profile keeps the meemcoins you made, what you hold, and every run you stayed for. It
          belongs to your wallet.
        </p>
      </Empty>
    );
  }
  if (profile.isPending) {
    return (
      <Loading
        label="Loading the profile"
        lines={4}
      />
    );
  }
  if (profile.isError) {
    return (
      <Trouble
        error={profile.error}
        onRetry={() => void profile.refetch()}
        notLive="Profiles are not switched on yet."
      />
    );
  }
  return (
    <ProfileView
      key={profile.data.wallet}
      profile={profile.data}
    />
  );
}
