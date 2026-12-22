import type { Metadata } from "next";
import type { ReactNode } from "react";
import { MeemChart } from "@/components/meem-chart";
import { MeemMint } from "@/components/meem-token";
import { Staking } from "@/components/staking";

export const metadata: Metadata = {
  title: "Stake $MEEMS",
  description: "Lock $MEEMS for lower fees and to lift meemcoins up the wall. No interest is paid.",
};

const LOCKS = [
  [
    "Lower fees",
    "Holding tiers lower the 1% fee on buying coins from other launchpads in MEEMS.",
    "Designed",
  ],
  [
    "Lift a meemcoin",
    "Lock $MEEMS behind a live meemcoin to move it up the wall. All of it comes back when the lock ends.",
    "Designed",
  ],
  [
    "Cheaper restreams",
    "Pay for a restream in $MEEMS at 20% off. That $MEEMS is burned.",
    "Designed",
  ],
] as const;

export default function StakePage(): ReactNode {
  return (
    <div className="page stake-page">
      <Staking />
      <section aria-labelledby="locks-title">
        <h2 id="locks-title">What locking does</h2>
        <table className="stake-table">
          <thead>
            <tr>
              <th scope="col">Use</th>
              <th scope="col">How</th>
              <th scope="col">State</th>
            </tr>
          </thead>
          <tbody>
            {LOCKS.map(([use, how, state]) => (
              <tr key={use}>
                <th scope="row">{use}</th>
                <td>{how}</td>
                <td>{state}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="quiet">
          Locking is use, not a return. Nothing here promises a price, and survival pots are always
          paid in SOL, never in $MEEMS.
        </p>
      </section>
      <section aria-labelledby="chart-title">
        <h2 id="chart-title">$MEEMS chart</h2>
        <MeemChart />
      </section>
      <MeemMint />
    </div>
  );
}
