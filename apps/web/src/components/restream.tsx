"use client";

import { type RunTier, restreamPrice, splitRestream } from "@meems/protocol/launchpad";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { useSignIn } from "@/components/privy-wallet";
import { RunPicker } from "@/components/run-picker";
import { ShareButton } from "@/components/share";
import { Sol } from "@/components/sol";
import { explorerTx, signatureOf } from "@/components/trade-panel";
import { configQuery, recordRestream } from "@/lib/api";
import { fromApi, type ListedCoin } from "@/lib/coins";
import { loadSolana } from "@/lib/execute";
import { formatSol } from "@/lib/format";
import { track } from "@/lib/track";
import { useWallet } from "@/lib/wallet";

/** Pay once, start another run. The price and the split come from the protocol package. */
export function Restream({ coin }: { readonly coin: ListedCoin }): ReactNode {
  const client = useQueryClient();
  const { session } = useWallet();
  const signIn = useSignIn();
  const config = useQuery(configQuery);
  const [runTier, setRunTier] = useState<RunTier>("SPRINT");
  const price = restreamPrice((coin.run?.number ?? 1) + 1);
  const split = splitRestream(price);
  const ready = config.data?.treasuryVault != null && coin.source !== null;

  // Paying and starting the run are separate, so a paid run can always be started again.
  const start = useMutation({
    mutationFn: async (signature: string) => fromApi(await recordRestream(signature)),
    retry: 2,
    onSuccess: () => void client.invalidateQueries({ queryKey: ["coin", coin.mint] }),
  });
  const pay = useMutation({
    mutationFn: async () => {
      if (!session || !coin.source) {
        throw new Error("Sign in first.");
      }
      const { restream } = await loadSolana();
      return restream({ coin: coin.source, runTier }, session);
    },
    onSuccess: ({ signature }) => {
      track("restream");
      start.mutate(signature);
    },
  });
  const unconfirmed = pay.error ? signatureOf(pay.error) : null;

  if (pay.isSuccess && !start.isSuccess) {
    return (
      <div
        className="restream"
        aria-live="polite"
      >
        <h2>{start.isError ? "You paid. The run has not started." : "Paid. Starting the run."}</h2>
        {start.isError && (
          <>
            <p>
              Solana confirmed your payment, but MEEMS did not start the clock:{" "}
              {start.error.message} Do not pay again.
            </p>
            <div className="row">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => start.mutate(pay.data.signature)}
              >
                Start the run
              </button>
              <a
                href={explorerTx(pay.data.signature, coin)}
                target="_blank"
                rel="noreferrer"
                className="text-link"
              >
                See your payment
              </a>
            </div>
          </>
        )}
      </div>
    );
  }

  if (pay.isSuccess && start.isSuccess) {
    return (
      <div className="restream">
        <h2>It's alive again.</h2>
        <p>You paid for this run. Everyone who still holds ${coin.symbol} is back in.</p>
        <div className="row">
          <ShareButton
            subject={{ type: "restream", coin: start.data }}
            label="Tell people"
            className="btn btn-primary"
          />
          <a
            href={explorerTx(pay.data.signature, coin)}
            target="_blank"
            rel="noreferrer"
            className="text-link"
          >
            See the transaction
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="restream">
      <h2 className="num">
        Bring it back for {formatSol(price)} <Sol />
      </h2>
      <p>
        The same coin gets another run. Nothing about the supply or its locked liquidity changes.
      </p>
      <RunPicker
        value={runTier}
        onChange={setRunTier}
        disabled={pay.isPending}
      />
      <dl className="facts num">
        <div>
          <dt>Into the new survival pot</dt>
          <dd>
            {formatSol(split.survivalPart)} <Sol />
          </dd>
        </div>
        <div>
          <dt>To the person who made it</dt>
          <dd>
            {formatSol(split.creatorPart)} <Sol />
          </dd>
        </div>
        <div>
          <dt>To the MEEMS treasury</dt>
          <dd>
            {formatSol(split.treasuryPart)} <Sol />
          </dd>
        </div>
      </dl>
      {session ? (
        <button
          type="button"
          className="btn btn-primary btn-big btn-full"
          disabled={!ready || pay.isPending}
          onClick={() => pay.mutate()}
        >
          {pay.isPending ? "Approve it in your wallet" : `Pay ${formatSol(price)} SOL`}
        </button>
      ) : (
        <button
          type="button"
          className="btn btn-primary btn-big btn-full"
          onClick={signIn}
        >
          Sign in to bring it back
        </button>
      )}
      <p
        className="fine"
        aria-live="polite"
      >
        {pay.isError
          ? pay.error.message
          : ready || config.isPending
            ? "One transaction, not refundable. MEEMS starts the clock once Solana confirms it. The price doubles with each restream, up to 8 SOL."
            : "Restreams are not open yet. They need the treasury vault to be live first."}{" "}
        {unconfirmed && (
          <a
            href={explorerTx(unconfirmed, coin)}
            target="_blank"
            rel="noreferrer"
            className="inline-link"
          >
            Check it before you pay again
          </a>
        )}
      </p>
    </div>
  );
}
