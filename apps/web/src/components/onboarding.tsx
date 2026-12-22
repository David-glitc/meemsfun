"use client";

import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useContext, useState } from "react";
import { AvatarPicker, firstPicture } from "@/components/avatar-picker";
import { GoldCheck } from "@/components/marks";
import { type Identity, IdentityFields, useSaveIdentity } from "@/components/profile-edit";
import { Sheet } from "@/components/sheet";
import { Loading } from "@/components/states";
import { profileQuery, proveX, type XProfile } from "@/lib/api";
import { type PrivyWallet, PrivyWalletContext, useWallet, type WalletSession } from "@/lib/wallet";

const asHandle = (raw: string): string => raw.replace(/[^A-Za-z0-9_]/g, "").slice(0, 20);

/** Between signing in and having a wallet. Everybody who came without one passes through here. */
function SettingUp({ privy }: { readonly privy: PrivyWallet }): ReactNode {
  const { setupError, retrySetup, logout } = privy;
  return (
    <Sheet title={setupError ? "That didn't finish" : "Setting up your account"}>
      {setupError ? (
        <div className="welcome-do">
          <p role="alert">We couldn&apos;t make your wallet. Nothing is lost.</p>
          <button
            type="button"
            className="btn btn-primary btn-big"
            onClick={retrySetup}
          >
            Try again
          </button>
          <button
            type="button"
            className="text-link"
            onClick={() => void logout()}
          >
            Sign out
          </button>
        </div>
      ) : (
        <Loading label="Making your wallet" />
      )}
    </Sheet>
  );
}

function Steps({
  wallet,
  x,
  fullName,
}: {
  readonly wallet: WalletSession;
  readonly x: XProfile | null;
  readonly fullName: string;
}) {
  const { disconnect } = useWallet();
  const [step, setStep] = useState<"FACE" | "NAME">("FACE");
  const [identity, setIdentity] = useState<Identity>({
    picture: firstPicture(wallet.address, x?.avatarUrl ?? null),
    name: x?.name ?? fullName.slice(0, 32),
    handle: asHandle(x?.handle ?? fullName),
    bio: x?.bio ?? "",
  });
  const save = useSaveIdentity(wallet, () => undefined);
  return (
    <form
      className="welcome"
      onSubmit={(event) => {
        event.preventDefault();
        if (step === "FACE") {
          setStep("NAME");
        } else {
          save.mutate(identity);
        }
      }}
    >
      <div
        className="welcome-steps"
        role="img"
        aria-label={step === "FACE" ? "Step 1 of 2" : "Step 2 of 2"}
      >
        <span data-on="true" />
        <span data-on={step === "NAME"} />
      </div>
      {x && (
        <p className="welcome-x">
          <GoldCheck handle={x.handle} />@{x.handle} is verified
        </p>
      )}
      {step === "FACE" ? (
        <AvatarPicker
          wallet={wallet.address}
          fromX={x?.avatarUrl ?? null}
          value={identity.picture}
          onChange={(picture) => setIdentity({ ...identity, picture })}
        />
      ) : (
        <IdentityFields
          value={identity}
          onChange={setIdentity}
        />
      )}
      {save.isError && (
        <p
          role="alert"
          data-bad="true"
        >
          {save.error.message}
        </p>
      )}
      <div className="welcome-do">
        <button
          type="submit"
          className="btn btn-primary btn-big"
          disabled={save.isPending}
        >
          {step === "FACE" ? "Looks good" : "I'm in"}
        </button>
        <button
          type="button"
          className="text-link"
          onClick={() => (step === "NAME" ? setStep("FACE") : void disconnect())}
        >
          {step === "NAME" ? "Back" : "Sign out"}
        </button>
      </div>
    </form>
  );
}

/**
 * Everybody picks a face and a name right after their first sign-in, however they signed in. It
 * can't be skipped.
 */
export function Onboarding(): ReactNode {
  const { session } = useWallet();
  const privy = useContext(PrivyWalletContext);
  const profile = useQuery(profileQuery(session?.address ?? ""));
  const isNew = session !== null && profile.isSuccess && profile.data.handle === null;
  const x = useQuery({
    queryKey: ["x-account", session?.address ?? ""],
    queryFn: async () => {
      const token = await privy?.accessToken();
      return token ? proveX(token) : null;
    },
    enabled: isNew && Boolean(privy?.twitterHandle),
    staleTime: Number.POSITIVE_INFINITY,
    retry: 1,
  });
  if (session === null && privy?.settingUp) {
    return <SettingUp privy={privy} />;
  }
  if (!isNew) {
    return null;
  }
  return (
    <Sheet title={x.isLoading ? "Getting your X profile" : "Who are you here?"}>
      {x.isLoading ? (
        <Loading label="One second" />
      ) : (
        <Steps
          key={session.address}
          wallet={session}
          x={x.data ?? null}
          fullName={privy?.session?.address === session.address ? (privy.fullName ?? "") : ""}
        />
      )}
    </Sheet>
  );
}
