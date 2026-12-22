import { creatorPercent, splitBuyFee } from "@meems/protocol/launchpad";
import type { CSSProperties, ReactNode } from "react";
import { formatUsd } from "@/lib/money";

/** A hundred dollars, in millionths. The shares are the same whatever the money is. */
const EXAMPLE = 100_000_000n;

/** Not built yet, so they are drawn as empty pipes and carry no share. */
const SOON = ["Live holders", "Leveraged position"] as const;

/** Heights in pixels. One percent of the fees is always SCALE tall, so the bands compare honestly. */
const SCALE = 1.3;
const SOURCE = 100 * SCALE;
const ROW = 44;
const SOON_ROW = 32;
const GAP = 8;
/** Lanes that run along each band, as fractions of its height. */
const LANES = [0.22, 0.5, 0.78] as const;

const curve = (from: number, to: number): string => `C 50 ${from} 50 ${to} 100 ${to}`;

/**
 * Where the creator's fees go, drawn to scale. MEEMS' own fee is separate and fixed, so the source
 * is labelled as the creator's fees and the live parts always make 100%.
 */
export function FeeFlow({
  creatorShareBps,
  creator = "Creator",
  pot = null,
}: {
  readonly creatorShareBps: number;
  readonly creator?: string;
  /** What is really in the pot, when the coin exists. */
  readonly pot?: ReactNode;
}): ReactNode {
  const percent = creatorPercent(creatorShareBps);
  const { creatorPart, survivalPart } = splitBuyFee(EXAMPLE, creatorShareBps);
  const parts = [
    {
      tone: "creator",
      who: creator,
      when: "The moment someone buys",
      percent,
      each: creatorPart,
    },
    {
      tone: "pot",
      who: "Survivors",
      when: pot ? <>In the pot now: {pot}</> : "Still holding at zero",
      percent: 100 - percent,
      each: survivalPart,
    },
  ];

  let taken = 0;
  let top = 0;
  const bands = parts.map((part) => {
    const size = part.percent * SCALE;
    const row = Math.max(size, ROW);
    const band = { ...part, size, row, from: taken, top, to: top + (row - size) / 2 };
    taken += size;
    top += row + GAP;
    return band;
  });
  const pipes = SOON.map((who, i) => ({
    who,
    y: top + i * (SOON_ROW + GAP) + SOON_ROW / 2,
  }));
  const height = top + SOON.length * (SOON_ROW + GAP) - GAP;

  return (
    <div
      className="flow num"
      style={{ "--flow-height": `${height}px`, "--flow-source": `${SOURCE}px` } as CSSProperties}
    >
      <div className="flow-drawing">
        <svg
          viewBox={`0 0 100 ${height}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {pipes.map(({ who, y }) => (
            <path
              key={who}
              className="flow-pipe"
              d={`M 0 ${SOURCE - 1} ${curve(SOURCE - 1, y)}`}
            />
          ))}
          {bands.map(
            ({ tone, size, from, to }) =>
              size > 0 && (
                <g
                  key={tone}
                  data-tone={tone}
                >
                  <path
                    className="flow-band"
                    d={`M 0 ${from} ${curve(from, to)} L 100 ${to + size} C 50 ${to + size} 50 ${from + size} 0 ${from + size} Z`}
                  />
                  {LANES.map((lane) => (
                    <path
                      key={lane}
                      className="flow-lane"
                      style={{ animationDelay: `${-lane * 7}s` }}
                      d={`M 0 ${from + size * lane} ${curve(from + size * lane, to + size * lane)}`}
                    />
                  ))}
                </g>
              ),
          )}
        </svg>
        <p className="flow-source">
          <strong>100%</strong>
          <span>creator fees</span>
        </p>
      </div>
      <ul className="flow-parts">
        {bands.map(({ tone, who, when, percent: share, each, row }) => (
          <li
            key={tone}
            data-tone={tone}
            data-none={share === 0}
            style={{ height: row }}
          >
            <i aria-hidden="true" />
            <span className="flow-who">
              <strong>{who}</strong>
              <span>{when}</span>
            </span>
            <span className="flow-share">
              <strong>{share}%</strong>
              <span>{formatUsd(each)}</span>
            </span>
          </li>
        ))}
        {SOON.map((who) => (
          <li
            key={who}
            data-tone="soon"
            style={{ height: SOON_ROW }}
          >
            <i aria-hidden="true" />
            <span className="flow-who">
              <strong>{who}</strong>
            </span>
            <span className="soon">Soon</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
