import { CURVE_FEE_BPS, LAMPORTS_PER_SOL, splitTrade } from "@meems/protocol/launchpad";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { HookRisks } from "@/components/hook-risks";
import { formatSol } from "@/lib/format";

export const metadata: Metadata = {
  title: "What you are trusting",
  description: "What is enforced on Solana, what MEEMS runs, where fees go and what can go wrong.",
};

const BUY = splitTrade("BUY", LAMPORTS_PER_SOL);
const SELL = splitTrade("SELL", LAMPORTS_PER_SOL);

const FEE_ROWS = [
  ["The whole fee", BUY.fee, SELL.fee],
  ["Meteora", BUY.protocolPart, SELL.protocolPart],
  ["The creator", BUY.creatorPart, SELL.creatorPart],
  ["The survival pot", BUY.survivalPart, SELL.survivalPart],
  ["MEEMS treasury", BUY.treasuryPart, SELL.treasuryPart],
] as const;

export default function TrustPage(): ReactNode {
  return (
    <div className="page prose-page">
      <header className="lead">
        <h1>What you are trusting</h1>
        <p>MEEMS is live on Solana. This is how it works, and what you are trusting us with.</p>
      </header>

      <section className="sides">
        <div>
          <h2>Solana enforces</h2>
          <ul>
            <li>A billion coins, no more minting.</li>
            <li>Graduation only at the full 30, 85 or 200 SOL.</li>
            <li>Liquidity locked for good after graduation.</li>
            <li>The creator&apos;s fee share, claimed directly.</li>
          </ul>
        </div>
        <div>
          <h2>We run</h2>
          <ul>
            <li>
              The clock. At zero we stop trading here and move the coin to the graveyard. The token
              still exists on Solana.
            </li>
            <li>Survival pot shares and payouts.</li>
            <li>
              The treasury: one MEEMS wallet receives our fees and holds survival pots until they
              are paid.
            </li>
            <li>The graveyard, the board and this site.</li>
          </ul>
        </div>
      </section>

      <section className="plain">
        <h2>Fees on a 1 SOL trade</h2>
        <div className="table-scroll">
          <table className="ledger num">
            <thead>
              <tr>
                <th scope="col">Goes to</th>
                <th scope="col">Buy</th>
                <th scope="col">Sell</th>
              </tr>
            </thead>
            <tbody>
              {FEE_ROWS.map(([label, buying, selling]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>{formatSol(buying)}</td>
                  <td>{formatSol(selling)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Up to 3% to buy, nothing from MEEMS to sell. The exchange keeps{" "}
          {Number(CURVE_FEE_BPS) / 100}%. Coins from elsewhere keep their own fees; we may add up to
          1% on a buy, shown before you sign.
        </p>
      </section>

      <section className="plain">
        <h2>Audits</h2>
        <p>
          Our code has not had an outside audit yet. When it has, we will publish the reports here.
        </p>
      </section>

      <section className="plain">
        <h2>Risks</h2>
        <ul className="risks">
          <li>You can lose all of it. Most meemcoins go to nearly nothing.</li>
          <li>Locked liquidity does not hold up a price.</li>
          <li>A pot can be small or empty. If nobody holds to zero, it stays with us.</li>
          <li>Clocks and payouts depend on us being up and right.</li>
          <HookRisks />
        </ul>
        <p className="fine">
          We count page views, trades and launches with page and country. No cookie, wallet or
          device id.
        </p>
      </section>
    </div>
  );
}
