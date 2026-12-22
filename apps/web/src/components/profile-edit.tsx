"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { AvatarPicker, firstPicture, keepPicture, type Picture } from "@/components/avatar-picker";
import { Sheet } from "@/components/sheet";
import { profileQuery, saveProfile } from "@/lib/api";
import { loadSolana } from "@/lib/execute";
import type { Profile } from "@/lib/launchpad/types";
import { say, waitFor } from "@/lib/waiting";
import type { WalletSession } from "@/lib/wallet";

export type Identity = {
  readonly picture: Picture;
  readonly name: string;
  readonly handle: string;
  readonly bio: string;
};

/** Signs and saves who somebody is. Sign-up and the editor both end here. */
export function useSaveIdentity(wallet: WalletSession, onSaved: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ picture, name, handle, bio }: Identity) =>
      waitFor("One second", async () => {
        const avatarUrl = await keepPicture(picture, wallet);
        const { signRequest } = await loadSolana();
        say(picture.kind === "saved" ? "Approve your profile" : "Approve your profile, 2 of 2");
        const signed = await signRequest(
          "profile",
          {
            avatarUrl,
            name: name.trim() || null,
            handle: handle.trim().replace(/^@/, "").toLowerCase(),
            bio: bio.trim() || null,
          },
          wallet,
        );
        say("Saving your profile");
        return saveProfile(signed);
      }),
    onSuccess: (profile) => {
      client.setQueryData(profileQuery(wallet.address).queryKey, profile);
      void client.invalidateQueries({ queryKey: ["profile"] });
      onSaved();
    },
  });
}

export function IdentityFields({
  value,
  onChange,
}: {
  readonly value: Identity;
  readonly onChange: (identity: Identity) => void;
}): ReactNode {
  return (
    <div className="startup-fields">
      <label>
        <span>Name</span>
        <input
          required
          maxLength={32}
          autoComplete="nickname"
          placeholder="What people call you"
          value={value.name}
          onChange={(event) => onChange({ ...value, name: event.target.value })}
        />
      </label>
      <label>
        <span>Handle</span>
        <span className="handle-field">
          @
          <input
            required
            minLength={3}
            maxLength={20}
            pattern="[A-Za-z0-9_]{3,20}"
            title="3 to 20 letters, numbers or underscores"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            value={value.handle}
            onChange={(event) =>
              onChange({ ...value, handle: event.target.value.replace(/[^A-Za-z0-9_]/g, "") })
            }
          />
        </span>
      </label>
      <label>
        <span>Bio</span>
        <textarea
          rows={2}
          maxLength={160}
          placeholder="Optional"
          value={value.bio}
          onChange={(event) => onChange({ ...value, bio: event.target.value })}
        />
      </label>
    </div>
  );
}

export function ProfileEditor({
  profile,
  wallet,
  onClose,
}: {
  readonly profile: Profile;
  readonly wallet: WalletSession;
  readonly onClose: () => void;
}): ReactNode {
  const [saved] = useState<Identity>(() => ({
    picture: firstPicture(wallet.address, profile.avatarUrl),
    name: profile.name ?? "",
    handle: profile.handle ?? "",
    bio: profile.bio ?? "",
  }));
  const [identity, setIdentity] = useState<Identity>(saved);
  // Nothing to sign until something is different. The picture counts as changed once picked.
  const changed =
    identity.picture !== saved.picture ||
    (["name", "handle", "bio"] as const).some(
      (field) => identity[field].trim() !== saved[field].trim(),
    );
  const save = useSaveIdentity(wallet, onClose);
  return (
    <Sheet
      title="Edit profile"
      onClose={onClose}
    >
      <form
        className="welcome"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(identity);
        }}
      >
        <AvatarPicker
          wallet={wallet.address}
          fromX={profile.avatarUrl?.startsWith("/api/media/") ? profile.avatarUrl : null}
          value={identity.picture}
          onChange={(picture) => setIdentity({ ...identity, picture })}
        />
        <IdentityFields
          value={identity}
          onChange={setIdentity}
        />
        {save.isError && (
          <p
            role="alert"
            data-bad="true"
          >
            {save.error.message}
          </p>
        )}
        <button
          type="submit"
          className="btn btn-primary btn-big"
          disabled={save.isPending || !changed}
        >
          {changed ? "Save" : "Nothing changed yet"}
        </button>
      </form>
    </Sheet>
  );
}
