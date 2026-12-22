"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { Crown, Face } from "@/components/marks";
import { Empty, Loading, Trouble } from "@/components/states";
import { Tape } from "@/components/tape";
import { activityQuery, boardQuery } from "@/lib/api";
import { personHref } from "@/lib/coins";
import { formatHeld, formatSignedSol, personName, plural, toBigInt } from "@/lib/format";
import type { Board as BoardId, Standing } from "@/lib/launchpad/types";

type BoardView = {
  readonly id: BoardId;
  readonly label: string;
  readonly rule: string;
  readonly score: (s: Standing) => string;
  /** The same score as a phrase that follows a name. */
  readonly says: (s: Standing) => string;
  readonly also: (s: Standing) => string;
  readonly empty: string;
};

const BOARDS: readonly BoardView[] = [
  {
    id: "SURVIVORS",
    label: "Survivors",
    rule: "Runs held to zero, without a break, for at least half of the run.",
    score: (s) => String(s.runsSurvived),
    says: (s) => `has survived ${plural(s.runsSurvived, "run")}.`,
    also: (s) => `longest hold ${formatHeld(s.longestHoldSeconds)}`,
    empty: "Nobody has survived a run yet.",
  },
  {
    id: "HOLDERS",
    label: "Longest hold",
    rule: "The longest unbroken time in one coin.",
    score: (s) => formatHeld(s.longestHoldSeconds),
    says: (s) => `did not sell for ${formatHeld(s.longestHoldSeconds)}.`,
    also: (s) => plural(s.runsSurvived, "run"),
    empty: "Nobody has held anything for long yet.",
  },
  {
    id: "KINGS",
    label: "Kings",
    rule: "Crowns: the most balance-time in a run.",
    score: (s) => String(s.crowns),
    says: (s) => `has been King ${s.crowns === 1 ? "once" : `${s.crowns} times`}.`,
    also: (s) => `${plural(s.runsSurvived, "run")} survived`,
    empty: "The throne is empty.",
  },
  {
    id: "TRADERS",
    label: "Traders",
    rule: "Profit actually taken, in SOL. Paper gains don't count.",
    score: (s) => formatSignedSol(toBigInt(s.realisedLamports)),
    says: (s) => `has taken ${formatSignedSol(toBigInt(s.realisedLamports))} SOL.`,
    also: (s) => `${plural(s.runsSurvived, "run")} survived`,
    empty: "Nobody has taken a profit yet.",
  },
  {
    id: "CREATORS",
    label: "Creators",
    rule: "Runs their coins completed, then how many people survived them.",
    score: (s) => String(s.runsCompleted),
    says: (s) => `made coins that finished ${plural(s.runsCompleted, "run")}.`,
    also: (s) => plural(s.profile.coinsCreated, "meem"),
    empty: "No coin has finished a run yet.",
  },
];

const FIRST = BOARDS[0];

function Standings({ view }: { readonly view: BoardView }): ReactNode {
  const board = useQuery(boardQuery(view.id));
  if (board.isPending) {
    return (
      <Loading
        label="Loading the board"
        lines={5}
      />
    );
  }
  const none = (
    <Empty title={view.empty}>
      <p>
        The board fills from trades that MEEMS has checked on Solana. We won't put made-up names on
        it. The first one could be yours.
      </p>
    </Empty>
  );
  if (board.isError) {
    return (
      <Trouble
        error={board.error}
        onRetry={() => void board.refetch()}
        notLive="The board is not switched on yet."
      />
    );
  }
  const [top, ...rest] = [...board.data].sort((a, b) => a.rank - b.rank);
  if (!top) {
    return none;
  }
  return (
    <>
      <Link
        href={personHref(top.profile)}
        className="top"
      >
        <span className="top-face">
          <Crown title="First place" />
          <Face
            wallet={top.profile.wallet}
            avatarUrl={top.profile.avatarUrl}
            size="large"
          />
        </span>
        <span className="top-line num">
          {personName(top.profile)} <span className="quiet">{view.says(top)}</span>
        </span>
      </Link>
      <ol
        className="ranks"
        start={2}
      >
        {rest.map((s) => (
          <li
            key={s.profile.wallet}
            data-near={s.rank <= 4}
          >
            <Link href={personHref(s.profile)}>
              <span className="ranks-place num quiet">{s.rank}</span>
              <Face
                wallet={s.profile.wallet}
                avatarUrl={s.profile.avatarUrl}
                size={s.rank <= 4 ? "medium" : "small"}
              />
              <span className="ranks-name">
                {personName(s.profile)}
                <span className="quiet num">{view.also(s)}</span>
              </span>
              <span className="ranks-score num">{view.score(s)}</span>
            </Link>
          </li>
        ))}
      </ol>
    </>
  );
}

/** Newest verified trades and burns everywhere. */
function Latest(): ReactNode {
  const activity = useQuery(activityQuery);
  if (!activity.data || activity.data.length === 0) {
    return null;
  }
  return (
    <section
      className="latest"
      aria-labelledby="latest-title"
    >
      <h2 id="latest-title">New moves</h2>
      <p className="quiet">
        Verified trades and burns across MEEMS. Copy opens the same meemcoin and side. You choose
        the size and sign it. MEEMS never trades for you.
      </p>
      <Tape
        trades={activity.data.slice(0, 12)}
        showCoin
      />
    </section>
  );
}

export function Board(): ReactNode {
  const asked = useSearchParams().get("board")?.toUpperCase();
  const view = BOARDS.find((b) => b.id === asked) ?? FIRST;
  if (!view) {
    return null;
  }
  return (
    <>
      <header className="board-head">
        <h1>The people who stayed</h1>
        <p>{view.rule}</p>
      </header>
      <nav
        className="feed-tabs"
        aria-label="Boards"
      >
        {BOARDS.map((b) => (
          <Link
            key={b.id}
            href={b.id === "SURVIVORS" ? "/board" : `/board?board=${b.id.toLowerCase()}`}
            aria-current={b.id === view.id ? "page" : undefined}
            scroll={false}
          >
            {b.label}
          </Link>
        ))}
      </nav>
      <Standings view={view} />
      <p className="fine board-fine">
        These are titles. They carry no extra payment. A position counts once it cost 0.05 SOL, and
        creators don't count on their own coins. One person can run many wallets, and we can't
        always tell.
      </p>
      {view.id === "TRADERS" && <Latest />}
    </>
  );
}
