"use client";

import type { ReactNode } from "react";
import { Sol } from "@/components/sol";
import { formatSol } from "@/lib/format";
import { formatUsd, lamportsToUsd, useSolPrice } from "@/lib/money";

/** Dollars, with the SOL beside them in small. Only SOL while there is no price. */
export function Money({
  lamports,
  signed = false,
}: {
  readonly lamports: bigint;
  readonly signed?: boolean;
}): ReactNode {
  const usd = lamportsToUsd(lamports, useSolPrice());
  const plus = signed && lamports > 0n ? "+" : "";
  const sol = (
    <>
      {plus}
      {formatSol(lamports)} <Sol />
    </>
  );
  return usd === null ? (
    <span className="money num">{sol}</span>
  ) : (
    <span className="money num">
      {plus}
      {formatUsd(usd)} <small>{sol}</small>
    </span>
  );
}
