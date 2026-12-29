import type { ReactNode } from "react";
import { MeemChart } from "@/components/meem-chart";
import { MeemMint } from "@/components/meem-token";
import { Staking } from "@/components/staking";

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

export function StakeSection(): ReactNode {
  return (
    <div
      id="stake"
      className="earn-section"
    >
      <Staking />
      <dl className="stake-uses">
        {LOCKS.map(([use, how, state]) => (
          <div key={use}>
            <dt>
              {use} <span className="meems-label">{state}</span>
            </dt>
            <dd>{how}</dd>
          </div>
        ))}
      </dl>
      <p className="fine">
        Locking is use, not a return. Nothing here promises a price, and survival pots are always
        paid in SOL, never in $MEEMS.
      </p>
      <MeemChart />
      <MeemMint />
    </div>
  );
}
