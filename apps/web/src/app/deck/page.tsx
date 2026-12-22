import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

/*
 * Pitch deck. Every figure here comes from docs/10-launchpad.md or docs/11-product.md, with its
 * source and date. Founder TODOs are rendered visibly so nobody presents a placeholder by mistake.
 * Slides stack vertically with CSS scroll-snap; print gives one slide per page (styles/deck.css).
 */

export const metadata: Metadata = {
  title: { absolute: "Pitch deck — MEEMS" },
  description:
    "MEEMS in twelve slides: meemcoins with a clock, a survival pot for the holders who stay, and a paid restream.",
};

const TOTAL = 12;

type SlideProps = {
  readonly n: number;
  readonly label: string;
  readonly children: ReactNode;
  readonly tone?: "title" | "plain";
};

function Slide({ n, label, children, tone = "plain" }: SlideProps): ReactNode {
  const id = `slide-${n}`;
  return (
    <section
      id={id}
      className="deck-slide"
      data-tone={tone}
      aria-labelledby={`${id}-h`}
    >
      <div className="deck-slide-inner">
        <p className="deck-kicker meems-label">
          <span className="deck-count meems-numeric">
            {String(n).padStart(2, "0")} / {TOTAL}
          </span>
          <span>{label}</span>
        </p>
        {children}
      </div>
    </section>
  );
}

function Todo({ children }: { readonly children: ReactNode }): ReactNode {
  return (
    <p className="deck-todo">
      <span className="meems-label">TODO · founder</span> {children}
    </p>
  );
}

function Source({ children }: { readonly children: ReactNode }): ReactNode {
  return <p className="deck-source">{children}</p>;
}

const SOLUTION = [
  ["The run", "Every meemcoin gets a clock, from 15 minutes to a year."],
  ["The survival pot", "Fees fill a pot. Wallets that hold to zero share it, in SOL."],
  ["The graveyard", "At zero, trading closes in MEEMS and the coin is laid to rest."],
  ["The restream", "Anybody can pay to bring it back for another run."],
] as const;

const STEPS = [
  ["Make", "Paste a post or upload an image, GIF or video. Pick a run."],
  ["Trade", "Buy and sell while the clock runs. Share a PnL card."],
  ["Hold", "The longest holders become King and Survivors, on public boards."],
  ["Return", "At zero the pot is shared. A restream starts a new run."],
] as const;

const LOOPS = [
  ["Make", "Post from any platform, or an upload up to 10 MB", "Built"],
  ["Trade", "Buy, sell, PnL card, copy a wallet", "Built"],
  ["Hold", "Kings, Survivors and five leaderboards", "Built"],
  ["Die", "Graveyard; the run's pot is shared", "Built"],
  ["Return", "Restream: 0.25 SOL, doubling to 8", "Built"],
] as const;

const FEES = [
  ["MEEMS fee", "2.75% of SOL spent on buys made in MEEMS", "60% MEEMS · 40% creator side"],
  [
    "Exchange fee",
    "0.25% on every buy and sale",
    "Meteora 20% · rest 20 creator / 20 pot / 60 MEEMS",
  ],
  ["Restream", "0.25 SOL, doubling, capped at 8 SOL", "50% pot · 25% creator · 25% MEEMS"],
  ["Outside swaps", "1% on coins from other launchpads swapped in MEEMS", "MEEMS treasury"],
] as const;

const MEEMS_LOOPS = [
  ["Restream", "Pay in $MEEMS at 20% off; the $MEEMS is burned", "Designed"],
  ["Trading", "Holding tiers lower the 1% outside-swap fee", "Designed"],
  ["Curation", "Lock $MEEMS to lift a meem in the feed; returned at the end", "Designed"],
  [
    "Treasury purchases",
    "Up to half of treasury income buys and burns $MEEMS",
    "Off until legal review",
  ],
] as const;

type Cell = string;
const COMPETITORS: readonly (readonly [Cell, Cell, Cell, Cell, Cell])[] = [
  ["", "MEEMS", "pump.fun", "Bags", "Raydium LaunchLab"],
  ["Fee on a buy", "3% (2.75% + 0.25%)", "1.25% on its curve", "Creator-set split", "—"],
  ["Creator share", "Creator splits 40% of the MEEMS fee", "0.30%", "Creator edits own share", "—"],
  ["Launchpad fees, 7 days", "No data yet", "$7.5M", "—", "$0.3M"],
  ["A clock on every coin", "Yes", "No", "No", "No"],
  ["Pot for holders who stay", "Yes, in SOL", "No", "No", "No"],
  ["Paid second run", "Restream", "No", "No", "No"],
];

const ROADMAP = [
  ["Now", "Launches open on Solana mainnet. Clock run by MEEMS, disclosed on /trust."],
  ["Next", "$MEEMS on the MEEMS curve. Automated survival payouts."],
  ["Then", "Expiry hook after outside audit: trading stops at zero everywhere, not only in MEEMS."],
  ["Later", "Copy-trading with published performance. Perps and options on live runs."],
] as const;

export default function DeckPage(): ReactNode {
  return (
    <div className="deck">
      <Slide
        n={1}
        label="MEEMS"
        tone="title"
      >
        <h1
          id="slide-1-h"
          className="deck-display"
        >
          Meemcoins with a clock.
        </h1>
        <p className="deck-lede">Turn a post into a coin that lives for a set time.</p>
        <p className="deck-url">
          <a href="https://meems.fun">meems.fun</a>
        </p>
      </Slide>

      <Slide
        n={2}
        label="Problem"
      >
        <h2
          id="slide-2-h"
          className="deck-h"
        >
          Nobody holds.
        </h2>
        <p className="deck-stat">
          <span className="deck-stat-n meems-numeric">58s</span>
          <span>average Solana memecoin hold in 2026, down from 100s in 2025.</span>
        </p>
        <ul className="deck-list">
          <li>Coins open, spike and are abandoned within minutes.</li>
          <li>Nothing rewards the people who stay.</li>
          <li>Dead coins get recycled with no edge for anyone.</li>
        </ul>
        <Source>
          Dune data,{" "}
          <a href="https://x.com/Cointelegraph/status/2039055293842104684">
            reported by Cointelegraph
          </a>
          , 2026.
        </Source>
      </Slide>

      <Slide
        n={3}
        label="Solution"
      >
        <h2
          id="slide-3-h"
          className="deck-h"
        >
          Reward time.
        </h2>
        <div className="deck-grid deck-grid-4">
          {SOLUTION.map(([title, text]) => (
            <div
              key={title}
              className="deck-card"
            >
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </Slide>

      <Slide
        n={4}
        label="How it works"
      >
        <h2
          id="slide-4-h"
          className="deck-h"
        >
          Four steps.
        </h2>
        <ol className="deck-steps">
          {STEPS.map(([title, text], i) => (
            <li key={title}>
              <span className="deck-step-n meems-numeric">{i + 1}</span>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </Slide>

      <Slide
        n={5}
        label="Product"
      >
        <h2
          id="slide-5-h"
          className="deck-h"
        >
          Built, end to end.
        </h2>
        <div className="deck-table-wrap">
          <table className="deck-table">
            <thead>
              <tr>
                <th scope="col">Loop</th>
                <th scope="col">What the user does</th>
                <th scope="col">State</th>
              </tr>
            </thead>
            <tbody>
              {LOOPS.map(([loop, text, state]) => (
                <tr key={loop}>
                  <th scope="row">{loop}</th>
                  <td>{text}</td>
                  <td>
                    <span className="deck-chip">{state}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="deck-note">
          The clock is run by MEEMS, not enforced on Solana. <Link href="/trust">/trust</Link> says
          exactly what you are trusting.
        </p>
        {/* TODO(founder): add product screenshots once real ones exist under public/assets. */}
      </Slide>

      <Slide
        n={6}
        label="Why now"
      >
        <h2
          id="slide-6-h"
          className="deck-h"
        >
          Launchpads earn. Holders leave.
        </h2>
        <div className="deck-grid deck-grid-3">
          <div className="deck-card">
            <p className="deck-stat-n meems-numeric">$7.5M</p>
            <p>pump.fun launchpad fees in 7 days, first place.</p>
          </div>
          <div className="deck-card">
            <p className="deck-stat-n meems-numeric">$0.3M</p>
            <p>Raydium LaunchLab in the same 7 days, second.</p>
          </div>
          <div className="deck-card">
            <p className="deck-stat-n meems-numeric">58s</p>
            <p>average hold. No launchpad pays the people who stay.</p>
          </div>
        </div>
        <Source>
          Launchpad fees: DefiLlama, read 2026-12-16. Hold time: Dune data via Cointelegraph, 2026.
        </Source>
      </Slide>

      <Slide
        n={7}
        label="Business model"
      >
        <h2
          id="slide-7-h"
          className="deck-h"
        >
          Fees on real trading.
        </h2>
        <div className="deck-table-wrap">
          <table className="deck-table">
            <thead>
              <tr>
                <th scope="col">Income</th>
                <th scope="col">Charged on</th>
                <th scope="col">Split</th>
              </tr>
            </thead>
            <tbody>
              {FEES.map(([name, on, split]) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td>{on}</td>
                  <td>{split}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="deck-note">
          On $5M of volume, half buys: treasury about $47k, creators about $16k, survivors about
          $16k. Arithmetic, not a forecast. Selling costs 0.25%.
        </p>
      </Slide>

      <Slide
        n={8}
        label="$MEEMS"
      >
        <h2
          id="slide-8-h"
          className="deck-h"
        >
          A token you use.
        </h2>
        <div className="deck-table-wrap">
          <table className="deck-table">
            <thead>
              <tr>
                <th scope="col">Loop</th>
                <th scope="col">Mechanism</th>
                <th scope="col">State</th>
              </tr>
            </thead>
            <tbody>
              {MEEMS_LOOPS.map(([loop, text, state]) => (
                <tr key={loop}>
                  <th scope="row">{loop}</th>
                  <td>{text}</td>
                  <td>
                    <span
                      className="deck-chip"
                      data-off={state !== "Designed" || undefined}
                    >
                      {state}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="deck-note">
          Launches on the MEEMS curve, no presale, no private price, no hidden allocation. Survival
          pots are paid in SOL, never in $MEEMS. A utility token: no promise about its price.
        </p>
      </Slide>

      <Slide
        n={9}
        label="Competitors"
      >
        <h2
          id="slide-9-h"
          className="deck-h"
        >
          The only launchpad with an ending.
        </h2>
        <div className="deck-table-wrap">
          <table className="deck-table deck-table-compare">
            <thead>
              <tr>
                {COMPETITORS[0]?.map((head) => (
                  <th
                    key={head || "row"}
                    scope="col"
                  >
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {COMPETITORS.slice(1).map(([row, ...cells]) => (
                <tr key={row}>
                  <th scope="row">{row}</th>
                  {cells.map((cell, i) => (
                    <td
                      key={COMPETITORS[0]?.[i + 1] ?? i}
                      data-us={i === 0 || undefined}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Source>
          <a href="https://pump.fun/docs/fees">pump.fun fees</a>,{" "}
          <a href="https://docs.bags.fm/how-to-guides/customize-token-fees.md">Bags fee docs</a>{" "}
          (read 2026-12-17); DefiLlama (2026-12-16). — means not published in our sources. MEEMS
          lists and trades pump.fun and LaunchLab coins too.
        </Source>
      </Slide>

      <Slide
        n={10}
        label="Traction"
      >
        <h2
          id="slide-10-h"
          className="deck-h"
        >
          Live on mainnet.
        </h2>
        <ul className="deck-list deck-list-big">
          <li>
            <a href="https://meems.fun">meems.fun</a> runs against Solana mainnet.
          </li>
          <li>Launches are open.</li>
          <li>Three mainnet launch settings created and read back, 48 of 48 checks passed.</li>
          <li>Expiry hook written and reviewed in-house; outside audit next.</li>
        </ul>
        <Todo>
          Add real launch, wallet and volume numbers from the live ledger, with the date read. Do
          not estimate.
        </Todo>
      </Slide>

      <Slide
        n={11}
        label="Roadmap"
      >
        <h2
          id="slide-11-h"
          className="deck-h"
        >
          What comes next.
        </h2>
        <ol className="deck-road">
          {ROADMAP.map(([when, text]) => (
            <li key={when}>
              <span className="meems-label">{when}</span>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </Slide>

      <Slide
        n={12}
        label="Team and contact"
      >
        <h2
          id="slide-12-h"
          className="deck-h"
        >
          Hold to the end.
        </h2>
        <div className="deck-grid deck-grid-2">
          <div className="deck-card">
            <h3>Team</h3>
            <Todo>Names, roles, photos and one line of track record each.</Todo>
          </div>
          <div className="deck-card">
            <h3>Talk to us</h3>
            <p className="deck-url">
              <a href="https://meems.fun">meems.fun</a>
            </p>
            <Todo>X, Telegram, Discord and email links.</Todo>
            <Todo>The ask: amount, use of funds, or partnership wanted.</Todo>
          </div>
        </div>
        <p className="deck-source">
          MEEMS runs the clock, the graveyard and survival payouts. Trading meemcoins can lose all
          the money you put in.
        </p>
      </Slide>
    </div>
  );
}
