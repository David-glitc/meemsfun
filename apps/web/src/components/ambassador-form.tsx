"use client";

import { useMutation } from "@tanstack/react-query";
import type { FormEvent, ReactNode } from "react";
import { useSignIn } from "@/components/privy-wallet";
import { applyAmbassador } from "@/lib/api";
import { loadSolana } from "@/lib/execute";
import type { AmbassadorApplication } from "@/lib/launchpad/types";
import { useWallet } from "@/lib/wallet";

function field(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === "string" ? value.trim() : "";
}

/** Signed by the applicant's wallet, so one wallet is one application and bots pay in effort. */
export function AmbassadorForm(): ReactNode {
  const { session } = useWallet();
  const signIn = useSignIn();
  const apply = useMutation({
    mutationFn: async (form: AmbassadorApplication) => {
      if (!session) {
        throw new Error("Sign in first.");
      }
      const { signRequest } = await loadSolana();
      await applyAmbassador(await signRequest("ambassador", form, session));
    },
  });

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!session) {
      signIn();
      return;
    }
    const data = new FormData(event.currentTarget);
    const telegram = field(data, "telegram");
    apply.mutate({
      x: field(data, "x").replace(/^@/, ""),
      telegram: telegram === "" ? null : telegram,
      region: field(data, "region"),
      audience: field(data, "audience"),
      plan: field(data, "plan"),
    });
  }

  if (apply.isSuccess) {
    return (
      <p
        className="whitelisted"
        role="status"
      >
        Got it. We read every one and reply on X.
      </p>
    );
  }

  return (
    <form
      className="form ambassador-form"
      onSubmit={submit}
    >
      <label>
        <span>X handle</span>
        <input
          name="x"
          required
          maxLength={16}
          pattern="@?[A-Za-z0-9_]{1,15}"
          placeholder="@you"
          autoCapitalize="none"
          spellCheck={false}
        />
      </label>
      <label>
        <span>Telegram (optional)</span>
        <input
          name="telegram"
          maxLength={33}
          placeholder="@you"
          autoCapitalize="none"
          spellCheck={false}
        />
      </label>
      <label>
        <span>Where you are</span>
        <input
          name="region"
          required
          minLength={2}
          maxLength={60}
          placeholder="City or country"
        />
      </label>
      <label>
        <span>Who follows you</span>
        <input
          name="audience"
          required
          minLength={2}
          maxLength={300}
          placeholder="Traders, artists, a group chat of 40…"
        />
      </label>
      <label>
        <span>What you would do</span>
        <textarea
          name="plan"
          required
          minLength={10}
          maxLength={1000}
          rows={4}
          placeholder="Spaces, threads, launches you would bring, events…"
        />
      </label>
      <button
        type="submit"
        className="btn btn-primary btn-big"
        disabled={apply.isPending}
      >
        {session ? (apply.isPending ? "Sign it in your wallet" : "Apply") : "Sign in to apply"}
      </button>
      {apply.isError && <p role="alert">{apply.error.message}</p>}
      <p className="quiet">
        Signing proves the wallet is yours. It costs nothing and sends nothing.
      </p>
    </form>
  );
}
