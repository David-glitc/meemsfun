"use client";

import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { configQuery } from "@/lib/api";

/** Shown only while launches run the expiry contract (D21). */
export function HookRisks(): ReactNode {
  const { data } = useQuery(configQuery);
  if (!data?.hook) {
    return null;
  }
  return (
    <>
      <li>
        A coin still on its curve at zero stops moving for good, everywhere. Nobody can sell it, so
        the SOL in its curve stays there.
      </li>
      <li>
        MEEMS can still change the contract that does this. It is locked for good by 28 January
        2027.
      </li>
    </>
  );
}
