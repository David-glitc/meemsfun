import { CURVE_FEE_BPS } from "@meems/protocol/launchpad";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { MeemFlywheel, MeemMint } from "@/components/meem-token";
import { MeemCountdown } from "@/components/staking";

export const metadata: Metadata = {
  title: "$MEEMS Utility",
  description:
    "How $MEEMS plugs into the MEEMS loop, what is designed vs. off until legal review, and what $MEEMS is not.",
};

type UseItem = {
  readonly name: string;
  readonly text: string;
  readonly chip: "Designed" | "Off until legal review";
  readonly tone: "designed" | "legal";
};

const USES: readonly UseItem[] = [
  {
    name: "Lower fees on outside venues.",
    text: "Holding $MEEMS lowers the 1% fee planned for buying meemcoins from other Solana launchpads.",
    chip: "Designed",
    tone: "designed",
  },
  {
    name: "Lift a live meemcoin up the wall.",
    text: "Lock $MEEMS behind an active meemcoin to boost its visibility. You get 100% of your $MEEMS back when the lock ends.",
    chip: "Designed",
    tone: "designed",
  },
  {
    name: "Treasury buy-and-burn.",
    text: "Up to half of treasury income could purchase $MEEMS and burn it on a published schedule signed by the treasury.",
    chip: "Off until legal review",
    tone: "legal",
  },
];

const NOT_MEEM = [
  {
    title: "Not equity or ownership",
    text: "Holding $MEEMS does not grant shares, governance rights, dividends, or any claim on MEEMS revenue or treasury assets.",
  },
  {
    title: "No promised price or return",
    text: "Nothing in the loop guarantees that $MEEMS will rise, hold value, or find a buyer. It can go to zero.",
  },
  {
    title: "Utility only, still being built",
    text: "Every utility hook on this page is either Designed or Off until legal review. Do not buy $MEEMS expecting a financial return.",
  },
  {
    title: "Not how survival pots pay",
    text: "Survival pots are always paid in SOL from fees actually collected during the run — never in $MEEMS.",
  },
] as const;

export default function MeemPage(): ReactNode {
  return (
    <div className="page prose-page">
      <header className="lead">
        <div className="chip-row">
          <span
            className="state-chip"
            data-state="designed"
          >
            Designed
          </span>
          <span
            className="state-chip"
            data-state="legal"
          >
            Off until legal review
          </span>
        </div>
        <h1>$MEEMS</h1>
        <p>
          The utility token for using MEEMS — launched under the exact same published rules as every
          other meemcoin here.
        </p>
      </header>

      <MeemCountdown />
      <MeemMint />

      <section
        className="flywheel-section"
        aria-labelledby="flywheel-title"
      >
        <div className="flywheel-head">
          <h2 id="flywheel-title">The flywheel</h2>
          <p className="quiet">
            Meemcoins launch, trade, hit zero and pay out. It only turns when people actually use
            MEEMS.
          </p>
        </div>
        <MeemFlywheel />
      </section>

      <section className="uses">
        <h2>What it&apos;s for</h2>
        <ol>
          {USES.map((use) => (
            <li key={use.name}>
              <span
                className="state-chip"
                data-state={use.tone}
              >
                {use.chip}
              </span>
              <h3>{use.name}</h3>
              <p>{use.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section
        className="plain"
        aria-labelledby="not-meem-title"
      >
        <h2 id="not-meem-title">What $MEEMS is not</h2>
        <ul className="not-list">
          {NOT_MEEM.map((item) => (
            <li key={item.title}>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="plain">
        <h2>How it launches</h2>
        <p>
          Under the exact same published terms as every other 85 SOL meemcoin on MEEMS. There is no
          presale, no private price, and no hidden allocation for us. If the team buys, it buys in
          the open from a wallet published here first.
        </p>
        <dl className="facts num">
          <div>
            <dt>Supply</dt>
            <dd>1,000,000,000 fixed — no mint authority</dd>
          </div>
          <div>
            <dt>Graduation target</dt>
            <dd>85 SOL from real buyers</dd>
          </div>
          <div>
            <dt>Trading fee</dt>
            <dd>
              Up to 3% to buy. {Number(CURVE_FEE_BPS) / 100}% to sell, none of it added by MEEMS
            </dd>
          </div>
          <div>
            <dt>Backing after graduation</dt>
            <dd>Permanently locked</dd>
          </div>
        </dl>
        <Link
          href="/trust"
          className="text-link"
        >
          Read the full mechanics on /trust
        </Link>
      </section>
    </div>
  );
}
