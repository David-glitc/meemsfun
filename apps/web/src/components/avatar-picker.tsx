"use client";

import { type ReactNode, useState } from "react";
import { defaultAvatarFor, Face, GENERATED_AVATARS } from "@/components/marks";
import { uploadMedia } from "@/lib/api";
import { loadSolana } from "@/lib/execute";
import { say } from "@/lib/waiting";
import type { WalletSession } from "@/lib/wallet";

const MAX_BYTES = 10 * 1024 * 1024;

export type Picture =
  | { readonly kind: "saved"; readonly url: string }
  | { readonly kind: "file"; readonly url: string; readonly file: File };

export const firstPicture = (wallet: string, saved: string | null): Picture => ({
  kind: "saved",
  url: saved ?? defaultAvatarFor(wallet),
});

/** Uploads their own file if they picked one, and returns the address to save. */
export async function keepPicture(picture: Picture, wallet: WalletSession): Promise<string> {
  if (picture.kind === "saved") {
    return picture.url;
  }
  const { file } = picture;
  const { signRequest } = await loadSolana();
  say("Approve your picture, 1 of 2");
  const signed = await signRequest("upload", { type: file.type, size: file.size }, wallet);
  say("Saving your picture");
  return uploadMedia(file, signed);
}

/** Their X picture first when we have it, then ours, then their own file. */
export function AvatarPicker({
  wallet,
  fromX,
  value,
  onChange,
}: {
  readonly wallet: string;
  readonly fromX: string | null;
  readonly value: Picture;
  readonly onChange: (picture: Picture) => void;
}): ReactNode {
  const [problem, setProblem] = useState<string | null>(null);
  const choices = [...(fromX ? [fromX] : []), ...GENERATED_AVATARS];
  return (
    <div className="picker">
      <div className="picker-now">
        <Face
          wallet={wallet}
          avatarUrl={value.url}
          size="large"
        />
        <label className="btn btn-small file-button">
          Use my own
          <input
            type="file"
            className="sr-only"
            accept="image/png,image/jpeg,image/gif,image/webp"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file && file.size > MAX_BYTES) {
                setProblem("That picture is over 10 MB. Try a smaller one.");
              } else if (file) {
                setProblem(null);
                onChange({ kind: "file", file, url: URL.createObjectURL(file) });
              }
            }}
          />
        </label>
      </div>
      <fieldset className="avatar-grid">
        <legend className="sr-only">Pick a picture</legend>
        {choices.map((url, index) => (
          <button
            key={url}
            type="button"
            className="avatar-choice"
            data-selected={value.url === url || undefined}
            aria-label={url === fromX ? "Your X picture" : `Picture ${index + 1}`}
            aria-pressed={value.url === url}
            onClick={() => onChange({ kind: "saved", url })}
          >
            {/* biome-ignore lint/performance/noImgElement: static drawings and stored pictures */}
            <img
              src={url}
              alt=""
              loading="lazy"
            />
          </button>
        ))}
      </fieldset>
      {problem && <p role="alert">{problem}</p>}
    </div>
  );
}
