"use client";

import { useMutation } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { alertSupport, toggleCoinAlert, useAlerts } from "@/lib/alerts";
import type { ListedCoin } from "@/lib/coins";
import { useWallet } from "@/lib/wallet";

export function AlertButton({ coin }: { readonly coin: ListedCoin }): ReactNode {
  const alerts = useAlerts();
  const { session } = useWallet();
  const toggle = useMutation({
    mutationFn: () => toggleCoinAlert(coin.mint, session?.address ?? null),
  });
  if (!coin.run || alertSupport() !== "yes") {
    return null;
  }
  const on = alerts.on && alerts.mints.includes(coin.mint);
  return (
    <>
      <button
        type="button"
        className="btn btn-small btn-quiet"
        aria-pressed={on}
        disabled={toggle.isPending}
        onClick={() => toggle.mutate()}
      >
        {on ? "We'll warn you" : "Warn me before zero"}
      </button>
      {toggle.isError && (
        <span
          className="fine"
          role="status"
        >
          {toggle.error.message}
        </span>
      )}
    </>
  );
}
