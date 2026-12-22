"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";
import { configQuery } from "@/lib/api";
import { coinHref } from "@/lib/coins";

/** The only place an official $MEEMS address appears, and only when the Worker publishes one. */
export function MeemMint(): ReactNode {
  const config = useQuery(configQuery);
  const mint = config.data?.meemMint;
  if (mint) {
    return (
      <div className="mint">
        <p>The official mint</p>
        <code className="mint-address">{mint}</code>
        <Link
          href={coinHref(mint)}
          className="btn btn-primary"
        >
          Open $MEEMS
        </Link>
      </div>
    );
  }
  return (
    <div className="mint">
      <p className="mint-none">
        {config.isError ? "We could not check the address just now." : "$MEEMS does not exist yet."}
      </p>
      <p className="quiet">
        No address is official until it appears here. If somebody sends you one first, it is not
        ours.
      </p>
    </div>
  );
}

/** The $MEEMS facts on /brand that depend on whether the Worker publishes a mint. */
export function MeemAddressFact(): ReactNode {
  const mint = useQuery(configQuery).data?.meemMint;
  return (
    <div>
      <dt>Contract address</dt>
      <dd>{mint ? <code className="mint-address">{mint}</code> : "Not live yet"}</dd>
    </div>
  );
}

export function MeemAddressNote(): ReactNode {
  const mint = useQuery(configQuery).data?.meemMint;
  return (
    <p>
      {mint
        ? "This is the only official $MEEMS address. Any other address is not ours. It is also on "
        : "Anyone giving you a $MEEMS address today is lying to you. The real one goes on "}
      <Link
        href="/meem"
        className="inline-link"
      >
        the $MEEMS page
      </Link>
      {mint ? "." : " first."}
    </p>
  );
}

const FLYWHEEL_NODES = [
  { id: "launch", label: "Launch", sub: "Post + clock", x: 340, y: 54, tone: "live" },
  { id: "trade", label: "Trade", sub: "Buy & sell live", x: 548, y: 132, tone: "live" },
  { id: "fees", label: "Fees", sub: "3% on buys", x: 548, y: 268, tone: "info" },
  { id: "pot", label: "Pot & Treasury", sub: "SOL pot + vault", x: 340, y: 346, tone: "live" },
  { id: "payout", label: "Survivors", sub: "Split the pot", x: 132, y: 268, tone: "info" },
  { id: "graveyard", label: "Graveyard", sub: "Closed at zero", x: 132, y: 132, tone: "expiry" },
] as const;

/** Animated pure-CSS SVG flywheel of the MEEMS + $MEEMS utility loop (zero useEffect). */
export function MeemFlywheel(): ReactNode {
  return (
    <figure className="flywheel">
      <svg
        className="flywheel-svg"
        viewBox="0 0 680 400"
        role="img"
        aria-label="MEEMS flywheel: Launch to Trade to Fees to Pot and Treasury to Survivors to Graveyard and back to Launch"
      >
        <defs>
          <radialGradient
            id="flywheel-glow"
            cx="50%"
            cy="50%"
            r="50%"
          >
            <stop
              offset="0%"
              stopColor="#b6ff00"
              stopOpacity="0.12"
            />
            <stop
              offset="100%"
              stopColor="#b6ff00"
              stopOpacity="0"
            />
          </radialGradient>
        </defs>

        <ellipse
          cx="340"
          cy="200"
          rx="224"
          ry="148"
          fill="url(#flywheel-glow)"
        />

        {/* Base orbital track */}
        <ellipse
          className="flywheel-track"
          cx="340"
          cy="200"
          rx="212"
          ry="146"
        />

        {/* Animated electric green flow dash */}
        <ellipse
          className="flywheel-orbit"
          cx="340"
          cy="200"
          rx="212"
          ry="146"
        />

        {/* Center emblem */}
        <g className="flywheel-core">
          <text
            x="340"
            y="194"
            textAnchor="middle"
            className="flywheel-core-title"
          >
            $MEEMS
          </text>
          <text
            x="340"
            y="218"
            textAnchor="middle"
            className="flywheel-core-sub"
          >
            UTILITY LOOP
          </text>
        </g>

        {/* 6 stages */}
        {FLYWHEEL_NODES.map((node, index) => (
          <g
            key={node.id}
            className="flywheel-node"
            data-tone={node.tone}
            style={{ animationDelay: `${index * 0.45}s` }}
          >
            <rect
              x={node.x - 76}
              y={node.y - 26}
              width="152"
              height="52"
              rx="26"
              className="flywheel-pill"
            />
            <text
              x={node.x}
              y={node.y - 4}
              textAnchor="middle"
              className="flywheel-label"
            >
              {node.label}
            </text>
            <text
              x={node.x}
              y={node.y + 14}
              textAnchor="middle"
              className="flywheel-sub"
            >
              {node.sub}
            </text>
          </g>
        ))}
      </svg>
      <figcaption className="flywheel-caption quiet">
        Launch → Trade → Fees → Pot &amp; Treasury → Survivors → Graveyard. Survival pots always pay
        in SOL from real fees; $MEEMS utility hooks are designed below and not yet live.
      </figcaption>
    </figure>
  );
}

/** Addresses anyone can check, as the Worker publishes them. */
export function TrustAddresses(): ReactNode {
  const config = useQuery(configQuery);
  const rows: readonly (readonly [string, string | null | undefined])[] = [
    ["Treasury vault", config.data?.treasuryVault],
    ["Curve settings, 30 SOL", config.data?.dbcConfigs.QUICK],
    ["Curve settings, 85 SOL", config.data?.dbcConfigs.STANDARD],
    ["Curve settings, 200 SOL", config.data?.dbcConfigs.HIGH],
  ];
  const suffix = config.data?.cluster === "devnet" ? "?cluster=devnet" : "";
  return (
    <dl className="facts addresses">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            {value ? (
              <a
                href={`https://solscan.io/account/${encodeURIComponent(value)}${suffix}`}
                target="_blank"
                rel="noreferrer"
                className="inline-link num"
              >
                {value}
              </a>
            ) : config.isPending ? (
              "Checking"
            ) : config.isError ? (
              "Could not check"
            ) : (
              "Not set up yet"
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
