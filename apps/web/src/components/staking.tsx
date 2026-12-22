"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";
import { Toy } from "@/components/landing/toy";
import { useSignIn } from "@/components/privy-wallet";
import { configQuery, joinWhitelist, whitelistCountQuery, whitelistQuery } from "@/lib/api";
import { loadSolana } from "@/lib/execute";
import { useWallet } from "@/lib/wallet";

/** MEEMS is live. $MEEMS gets its own link once its mint is set; until then it is only "coming". */
export function MeemCountdown(): ReactNode {
  const config = useQuery(configQuery);
  if (config.data?.meemMint) {
    return (
      <Link
        href="/meem"
        className="btn btn-light"
      >
        $MEEMS is live
      </Link>
    );
  }
  return (
    <div className="countdown-done">
      <Link
        href="/launch"
        className="btn btn-light"
      >
        MEEMS is live. Launch a meemcoin
      </Link>
      <p>$MEEMS is coming soon.</p>
    </div>
  );
}

function WhitelistButton(): ReactNode {
  const { session } = useWallet();
  const signIn = useSignIn();
  const client = useQueryClient();
  const address = session?.address ?? "";
  const listed = useQuery(whitelistQuery(address));
  const join = useMutation({
    mutationFn: async () => {
      if (!session) {
        throw new Error("Sign in first.");
      }
      const { signRequest } = await loadSolana();
      await joinWhitelist(await signRequest("whitelist", {}, session));
    },
    onSuccess: () => {
      client.setQueryData(whitelistQuery(address).queryKey, true);
      void client.invalidateQueries({ queryKey: whitelistCountQuery.queryKey });
    },
  });
  if (session && listed.data) {
    return (
      <p
        className="whitelisted"
        role="status"
      >
        You&apos;re whitelisted.
      </p>
    );
  }
  return (
    <>
      <button
        type="button"
        className="btn btn-big staking-join"
        disabled={join.isPending}
        onClick={() => (session ? join.mutate() : signIn())}
      >
        {join.isPending ? "Approve it in your wallet" : "Join the whitelist"}
      </button>
      {join.isError && <p role="alert">{join.error.message}</p>}
    </>
  );
}

/** Too few to be worth saying. Below this the line invites people without a number. */
const WORTH_COUNTING = 10;

/** The real number of people on the list. It is counted by the server, never made up. */
function InLine(): ReactNode {
  const { data: count = 0 } = useQuery(whitelistCountQuery);
  return (
    <p
      className="in-line"
      aria-live="polite"
    >
      {count < WORTH_COUNTING ? (
        <>The whitelist is open. Be one of the first in.</>
      ) : (
        <>
          <strong
            key={count}
            className="num"
          >
            {count.toLocaleString("en-US")}
          </strong>{" "}
          people on the whitelist. Join now.
        </>
      )}
    </p>
  );
}

/** $MEEMS staking is not built yet. This says so, counts down to the token and takes names. */
export function Staking(): ReactNode {
  return (
    <section
      className="staking"
      aria-labelledby="staking-title"
    >
      <div className="staking-words">
        <span className="staking-soon">Coming soon</span>
        <h1 id="staking-title">Stake $MEEMS.</h1>
        <MeemCountdown />
        <div className="staking-do">
          <WhitelistButton />
          <InLine />
        </div>
        <p className="staking-fine">
          Free to join. Locking lowers your fees and lifts meemcoins up the wall. It pays no
          interest. The rules get posted here before it opens.
        </p>
      </div>
      <Toy
        name="coin"
        eager
      />
    </section>
  );
}
