/** Proof that somebody controls an X account, taken from the sign-in provider, never from a form. */
import { HttpError, isAddress, isRecord } from "./http.ts";
import type { Fetch } from "./rpc.ts";

export type XAccount = {
  readonly handle: string;
  readonly name: string | null;
  readonly bio: string | null;
  readonly pictureUrl: string | null;
};

const clean = (value: unknown, max: number): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, max) : null;

/** X serves a 48 px picture by default. The same address without `_normal` has a bigger one. */
const bigger = (url: string | null): string | null =>
  url?.startsWith("https://pbs.twimg.com/") ? url.replace(/_normal(\.\w+)$/, "_400x400$1") : null;

/** Who this sign-in token belongs to: their X account and the Solana wallets linked beside it. */
export async function readXAccount(
  fetcher: Fetch,
  appId: string,
  origin: string,
  token: string,
): Promise<{ readonly account: XAccount; readonly wallets: readonly string[] }> {
  const reply = await fetcher("https://auth.privy.io/api/v1/users/me", {
    headers: { authorization: `Bearer ${token}`, "privy-app-id": appId, origin },
    signal: AbortSignal.timeout(8_000),
  });
  if (!reply.ok) {
    await reply.body?.cancel();
    throw new HttpError(401, "Sign in again, then connect X");
  }
  const body: unknown = await reply.json();
  const user = isRecord(body) && isRecord(body["user"]) ? body["user"] : body;
  const linked: readonly unknown[] =
    isRecord(user) && Array.isArray(user["linked_accounts"]) ? user["linked_accounts"] : [];
  const x = linked.filter(isRecord).find((a) => a["type"] === "twitter_oauth");
  const handle = clean(x?.["username"], 15);
  if (!x || !handle || !/^\w{1,15}$/.test(handle)) {
    throw new HttpError(409, "There is no X account on this sign-in yet");
  }
  const wallets = linked
    .filter(isRecord)
    .filter((a) => a["type"] === "wallet" && a["chain_type"] === "solana")
    .map((a) => a["address"])
    .filter(isAddress);
  const extra = await publicProfile(fetcher, handle);
  return {
    wallets,
    account: {
      handle,
      name: clean(x["name"], 32),
      bio: extra.bio,
      pictureUrl: bigger(clean(x["profile_picture_url"], 400)) ?? extra.pictureUrl,
    },
  };
}

/** The bio is not part of a sign-in, so it comes from the public profile. Missing is fine. */
async function publicProfile(
  fetcher: Fetch,
  handle: string,
): Promise<Pick<XAccount, "bio" | "pictureUrl">> {
  try {
    const reply = await fetcher(`https://api.fxtwitter.com/${handle}`, {
      headers: { accept: "application/json", "user-agent": "Mozilla/5.0 (compatible; bot)" },
      signal: AbortSignal.timeout(5_000),
    });
    const body: unknown = reply.ok ? await reply.json() : null;
    const user = isRecord(body) && isRecord(body["user"]) ? body["user"] : {};
    return {
      bio: clean(user["description"], 160),
      pictureUrl: bigger(clean(user["avatar_url"], 400)),
    };
  } catch {
    return { bio: null, pictureUrl: null };
  }
}
