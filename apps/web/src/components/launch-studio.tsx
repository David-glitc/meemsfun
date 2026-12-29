"use client";

import {
  type CurveTier,
  creatorPercent,
  firstBuyTokens,
  LAUNCH_TIER,
  RUN_SECONDS,
  type RunTier,
} from "@meems/protocol/launchpad";
import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type ReactNode, useState } from "react";
import { FeeSplitter } from "@/components/fee-splitter";
import { AgentBadge, AgentDoor } from "@/components/launch/agent";
import { CardStyler } from "@/components/launch/card-style";
import { ClockDial } from "@/components/launch/clock-dial";
import { LaunchConfetti } from "@/components/launch/confetti";
import { ExtrasPanel } from "@/components/launch/extras";
import { MeemOrigin, OriginGlyph, StartupOrigin } from "@/components/launch/origin";
import { PairPicker } from "@/components/launch/pair";
import {
  type Draft,
  type Extras,
  guessSymbol,
  type Mode,
  meemFromFile,
  STARTS,
} from "@/components/launch/types";
import { MeemView } from "@/components/meem-view";
import { useSignIn } from "@/components/privy-wallet";
import { ShareButton } from "@/components/share";
import { SpendField, useSpend } from "@/components/spend";
import { PageLoader } from "@/components/states";
import { signatureOf } from "@/components/trade-panel";
import { configQuery, createMetadata, draftQuery, registerLaunch, uploadMedia } from "@/lib/api";
import { useNowSeconds } from "@/lib/clock";
import { coinHref, fromApi } from "@/lib/coins";
import { loadSolana } from "@/lib/execute";
import { formatTokenAmount, formatUnits } from "@/lib/format";
import type { Meem, RegisterLaunch } from "@/lib/launchpad/types";
import { amountFor, usdOf, useSolPrice, WSOL } from "@/lib/money";
import { classifyOrigin, getOriginMeta } from "@/lib/origin";
import { DEFAULT_CARD, drawPost } from "@/lib/post-card";
import { track } from "@/lib/track";
import { useWallet, type WalletSession } from "@/lib/wallet";

type Plan = {
  readonly draft: Draft;
  readonly meem: Meem;
  readonly name: string;
  readonly symbol: string;
  readonly tier: CurveTier;
  readonly runTier: RunTier;
  /** In the token's base units. Anything but SOL is changed to SOL first. */
  readonly firstBuy: { readonly mint: string; readonly amount: bigint };
  readonly creatorShareBps: number;
  /** Written into the metadata, where trading sites read them. */
  readonly links: Extras;
};

const TIER_FALLBACK_ORDER: readonly CurveTier[] = [LAUNCH_TIER, "STANDARD", "QUICK"];

/** Silently picks the ~$100K Escape Velocity tier, falling back only if unconfigured. */
function resolveLaunchTier(
  dbcConfigs: Readonly<Record<CurveTier, string | null>> | undefined,
  hasHook: boolean,
): CurveTier {
  if (hasHook || !dbcConfigs) {
    return LAUNCH_TIER;
  }
  return TIER_FALLBACK_ORDER.find((candidate) => Boolean(dbcConfigs[candidate])) ?? LAUNCH_TIER;
}

const STEPS = [
  { id: "UPLOAD", label: "Saving the picture. Sign the message." },
  { id: "METADATA", label: "Writing its name down for good" },
  { id: "SWAP", label: "Changing your first buy into SOL. Approve it." },
  { id: "BUILD", label: "Preparing the transaction" },
  { id: "SIGN", label: "Waiting for you to approve it in your wallet" },
  { id: "SEND", label: "Sending it to Solana" },
  { id: "CONFIRM", label: "Waiting for Solana to confirm" },
] as const;

type StepId = (typeof STEPS)[number]["id"];

function withLinks(meem: Meem, { website, twitter, telegram }: Extras): Meem {
  const links = [
    website.trim() && `Web: ${website.trim()}`,
    twitter.trim() && `X: ${twitter.trim()}`,
    telegram.trim() && `TG: ${telegram.trim()}`,
  ].filter(Boolean);
  return links.length === 0
    ? meem
    : { ...meem, text: [meem.text, links.join(" · ")].filter(Boolean).join("\n\n") };
}

async function launch(
  plan: Plan,
  wallet: WalletSession,
  onStep: (step: StepId) => void,
): Promise<RegisterLaunch> {
  const solana = await loadSolana();
  const { name, symbol, tier, runTier, firstBuy, creatorShareBps } = plan;
  const { file } = plan.draft;
  let { meem } = plan;
  if (file) {
    onStep("UPLOAD");
    const signed = await solana.signRequest("upload", { type: file.type, size: file.size }, wallet);
    meem = { ...meem, mediaUrl: await uploadMedia(file, signed) };
  }
  onStep("METADATA");
  const metadataUri = await createMetadata({
    name,
    symbol,
    meem,
    runTier,
    creatorShareBps,
    ...plan.links,
    ...(plan.draft.agent ? { draft: plan.draft.agent.id } : {}),
  });
  let firstBuyLamports = firstBuy.amount;
  if (firstBuy.mint !== WSOL && firstBuy.amount > 0n) {
    onStep("SWAP");
    firstBuyLamports = await solana.swapToSol({ ...firstBuy, slippageBps: 100 }, wallet);
  }
  const { mint, signature } = await solana.launchMeemsCoin(
    {
      name,
      symbol,
      metadataUri,
      tier,
      firstBuyLamports,
      expiresAt: Math.floor(Date.now() / 1000) + RUN_SECONDS[runTier],
    },
    wallet,
    onStep,
  );
  return { signature, mint, venue: "MEEMS", name, symbol, meem, tier };
}

const clock = (seconds: number): string => {
  const two = (value: number): string => String(value).padStart(2, "0");
  const days = Math.floor(seconds / 86_400);
  const time = `${two(Math.floor(seconds / 3_600) % 24)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
  return days > 0 ? `${days}d ${time}` : time;
};

/** The coin as it will look. It is the only preview, so it shows every choice that matters. */
function Ticket({
  draft,
  name,
  symbol,
  seconds,
}: {
  readonly draft: Draft;
  readonly name: string;
  readonly symbol: string;
  readonly seconds: number;
}): ReactNode {
  const { mode, meem, file } = draft;
  const origin = classifyOrigin(meem.sourceUrl);
  const { session } = useWallet();
  const owner = draft.agent?.for ?? null;
  const elsewhere = owner !== null && session !== null && session.address !== owner;
  return (
    <article
      className="ticket"
      data-mode={mode}
      data-card={draft.card ? "" : undefined}
      aria-label="Preview"
    >
      <div className="ticket-art">
        {file?.type.startsWith("video/") && meem.mediaUrl ? (
          <video
            src={meem.mediaUrl}
            autoPlay
            playsInline
            muted
            loop
          />
        ) : (
          <MeemView
            meem={meem}
            name={name || "Your meem"}
            size="stage"
            eager
          />
        )}
      </div>
      <div className="ticket-foot">
        <span className="ticket-name">
          <strong>${symbol || "TICKER"}</strong>
          <span>{name || "Name it"}</span>
        </span>
        <span className="ticket-clock num">{clock(seconds)}</span>
      </div>
      {draft.agent && (
        <p className="ticket-from">
          <AgentBadge name={draft.agent.name} />
        </p>
      )}
      {elsewhere && (
        <p
          className="ticket-from"
          role="note"
        >
          This was made with another wallet's agent key, so it launches without the agent's name.
        </p>
      )}
      {(mode === "STARTUP" || meem.sourceUrl) && (
        <p className="ticket-from">
          {mode === "STARTUP" ? (
            `Startup · ${meem.sourceUrl ? new URL(meem.sourceUrl).hostname : ""}`
          ) : (
            <>
              <OriginGlyph id={origin.id} />
              {getOriginMeta(origin.id).label}
            </>
          )}
        </p>
      )}
    </article>
  );
}

/** A practice launch ends here. It looks like the real thing and says that it is not. */
function Practice({
  draft,
  name,
  symbol,
  endsAt,
  onBack,
}: {
  readonly draft: Draft;
  readonly name: string;
  readonly symbol: string;
  readonly endsAt: number;
  readonly onBack: () => void;
}): ReactNode {
  const now = useNowSeconds();
  return (
    <div
      className="born"
      aria-live="polite"
    >
      <Ticket
        draft={draft}
        name={name}
        symbol={symbol}
        seconds={now === null ? 0 : Math.max(0, endsAt - now)}
      />
      <div className="born-copy">
        <h1>That&apos;s ${symbol}, ticking.</h1>
        <p>This was practice. Nothing was launched and nobody paid anything.</p>
        <button
          type="button"
          className="btn btn-primary btn-big"
          onClick={onBack}
        >
          Keep editing
        </button>
      </div>
    </div>
  );
}

function Finish({ draft: given, onBack }: { readonly draft: Draft; readonly onBack: () => void }) {
  /** A text post's card, drawn again in the style picked. */
  const [drawn, setDrawn] = useState<{ readonly file: File; readonly meem: Meem } | null>(null);
  const draft: Draft = drawn ? { ...given, ...drawn } : given;
  const { session } = useWallet();
  const signIn = useSignIn();
  const config = useQuery(configQuery);
  const spend = useSpend(session?.address ?? "");
  const solPrice = useSolPrice();
  const start = STARTS[draft.mode];
  const [name, setName] = useState(draft.name);
  const [symbol, setSymbol] = useState(draft.symbol);
  /** The ticker follows the name until somebody types their own. */
  const [ownSymbol, setOwnSymbol] = useState(draft.agent !== undefined);
  const [runTier, setRunTier] = useState<RunTier>(draft.agent?.runTier ?? start.runTier);
  const [creatorShareBps, setCreatorShareBps] = useState(start.creatorShareBps);
  const tier = resolveLaunchTier(config.data?.dbcConfigs, Boolean(config.data?.hook));
  const [extras, setExtras] = useState<Extras>({ website: "", twitter: "", telegram: "" });
  const [showExtras, setShowExtras] = useState(false);
  const [step, setStep] = useState<StepId | null>(null);
  const [practice, setPractice] = useState<number | null>(null);
  const [tried, setTried] = useState(false);

  // Listing the meemcoin is separate from launching it, so a launched meemcoin can be listed again.
  const listing = useMutation({
    mutationFn: async (record: RegisterLaunch) => fromApi(await registerLaunch(record)),
    retry: 2,
  });
  const run = useMutation({
    mutationFn: (input: { readonly plan: Plan; readonly wallet: WalletSession }) =>
      launch(input.plan, input.wallet, setStep),
    onSuccess: (record) => {
      track("launch_done");
      listing.mutate(record);
    },
    onSettled: () => setStep(null),
  });

  const open = config.data?.launchesOpen === true;
  const missing =
    name.trim() === ""
      ? "Give it a name."
      : symbol.length < 2
        ? "Give it a ticker of at least two letters."
        : spend.amount === null
          ? "That first buy isn't an amount."
          : open && spend.tooMuch
            ? `That first buy is more ${spend.token.symbol} than you have.`
            : null;
  const worth = spend.amount ? usdOf(spend.amount, spend.token) : null;
  const firstBuySol =
    spend.token.mint === WSOL || worth === null
      ? spend.token.mint === WSOL
        ? spend.amount
        : null
      : amountFor(worth, { price: solPrice, decimals: 9 });
  const firstBag = firstBuySol ? firstBuyTokens(firstBuySol, tier) : null;
  const unconfirmed = run.error ? signatureOf(run.error) : null;

  if (practice !== null) {
    return (
      <Practice
        draft={draft}
        name={name.trim()}
        symbol={symbol}
        endsAt={practice}
        onBack={() => setPractice(null)}
      />
    );
  }
  if (run.isSuccess) {
    const launched = run.data;
    const solscan = `https://solscan.io/token/${encodeURIComponent(launched.mint)}${config.data?.cluster === "devnet" ? "?cluster=devnet" : ""}`;
    return (
      <>
        <LaunchConfetti />
        <div
          className="born"
          aria-live="polite"
        >
          <Ticket
            draft={draft}
            name={launched.name}
            symbol={launched.symbol}
            seconds={RUN_SECONDS[runTier]}
          />
          <div className="born-copy">
            <p className="born-live">
              <span
                className="born-live-dot"
                aria-hidden="true"
              />
              Live on Solana
            </p>
            <h1>${launched.symbol} is alive.</h1>
            {listing.isPending && <p>Hanging it on the wall.</p>}
            {listing.isError && (
              <>
                <p>
                  Solana confirmed the launch, so the meemcoin exists. MEEMS has not listed it yet:{" "}
                  {listing.error.message} Do not launch it twice.
                </p>
                <button
                  type="button"
                  className="btn btn-light"
                  onClick={() => listing.mutate(launched)}
                >
                  List it again
                </button>
              </>
            )}
            <div className="row born-actions">
              {listing.data ? (
                <Link
                  href={coinHref(launched.mint)}
                  className="btn btn-primary btn-big"
                >
                  Open ${launched.symbol}
                </Link>
              ) : (
                <a
                  href={solscan}
                  className="btn btn-primary btn-big"
                  target="_blank"
                  rel="noreferrer"
                >
                  View ${launched.symbol} on Solscan
                </a>
              )}
              {listing.data && (
                <ShareButton
                  subject={{ type: "launch", coin: listing.data }}
                  label="Tell people"
                  className="btn btn-light btn-big"
                />
              )}
            </div>
          </div>
        </div>
      </>
    );
  }

  const submit = (): void => {
    if (run.isPending) {
      return;
    }
    setTried(true);
    if (missing !== null || spend.amount === null) {
      return;
    }
    if (!open) {
      setPractice(Math.floor(Date.now() / 1_000) + RUN_SECONDS[runTier]);
    } else if (session) {
      run.mutate({
        plan: {
          draft,
          meem: withLinks(draft.meem, extras),
          name: name.trim(),
          symbol,
          tier,
          runTier,
          firstBuy: { mint: spend.token.mint, amount: spend.amount },
          creatorShareBps,
          links: extras,
        },
        wallet: session,
      });
    } else {
      signIn();
    }
  };

  return (
    <>
      <form
        className="finish"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Ticket
          draft={draft}
          name={name.trim()}
          symbol={symbol}
          seconds={RUN_SECONDS[runTier]}
        />
        <div className="finish-form">
          <h1 className="sr-only">Finish your launch</h1>
          {given.card && (
            // Kept mounted while shut, so a picked style is not lost.
            <details className="card-more">
              <summary className="extras-row">
                <span>Card style</span>
                <span className="quiet">Optional</span>
              </summary>
              <CardStyler
                card={given.card}
                disabled={run.isPending}
                onDrawn={(file) =>
                  setDrawn({
                    file,
                    meem: { ...draft.meem, kind: "IMAGE", mediaUrl: URL.createObjectURL(file) },
                  })
                }
              />
            </details>
          )}
          <div className="naming">
            <input
              className="naming-name"
              aria-label="Name"
              placeholder="Name it"
              maxLength={32}
              autoComplete="off"
              value={name}
              disabled={run.isPending}
              onChange={(event) => {
                setName(event.target.value);
                if (!ownSymbol) {
                  setSymbol(guessSymbol(event.target.value));
                }
              }}
            />
            <div className="naming-ticker">
              <span aria-hidden="true">$</span>
              <input
                aria-label="Ticker"
                placeholder="TICKER"
                maxLength={10}
                autoComplete="off"
                value={symbol}
                disabled={run.isPending}
                onChange={(event) => {
                  setOwnSymbol(true);
                  setSymbol(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""));
                }}
              />
            </div>
          </div>

          <ClockDial
            value={runTier}
            onChange={setRunTier}
            disabled={run.isPending}
          />
          <SpendField
            spend={spend}
            label="Your first buy"
            disabled={run.isPending}
          />
          {firstBag !== null && (
            <p className="first-bag num">
              <span>You get about</span>
              <span>
                <strong>
                  {formatTokenAmount(firstBag, 6)} ${symbol || "TICKER"}
                </strong>{" "}
                {formatUnits(firstBag * 100n, 15, 2)}% of supply
              </span>
            </p>
          )}
          <button
            type="button"
            className="extras-row"
            aria-expanded={showExtras}
            disabled={run.isPending}
            onClick={() => setShowExtras(!showExtras)}
          >
            <span>Fees and links</span>
            <span className="quiet">
              You keep {creatorPercent(creatorShareBps)}% of fees {showExtras ? "−" : "+"}
            </span>
          </button>
          {showExtras && (
            <>
              <FeeSplitter
                value={creatorShareBps}
                onChange={setCreatorShareBps}
                disabled={run.isPending}
              />
              <PairPicker symbol={symbol} />
              <ExtrasPanel
                extras={extras}
                onExtras={setExtras}
              />
            </>
          )}

          <div className="launch-bar">
            <button
              type="submit"
              className="btn btn-primary btn-big"
              disabled={config.isPending || run.isPending}
            >
              {run.isPending
                ? step === "SIGN"
                  ? "Approve in wallet"
                  : step === "SWAP"
                    ? "Approve swap"
                    : "Launching"
                : !open
                  ? "Practise the launch"
                  : session
                    ? `Launch $${symbol || "TICKER"}`
                    : "Sign in to launch"}
            </button>
            <button
              type="button"
              className="btn btn-big"
              disabled={run.isPending}
              onClick={onBack}
            >
              Back
            </button>
          </div>
          <div
            className="finish-status"
            aria-live="polite"
          >
            {run.isPending && step && <p>{STEPS.find((s) => s.id === step)?.label}</p>}
            {run.isError && (
              <p data-bad="true">
                {run.error.message}{" "}
                {unconfirmed && (
                  <a
                    href={`https://solscan.io/tx/${unconfirmed}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-link"
                  >
                    Check it before you launch again
                  </a>
                )}
              </p>
            )}
            {tried && missing && <p data-bad="true">{missing}</p>}
            <p className="quiet">
              {!open && !config.isPending && "Launches open soon. "}
              By launching you say it&apos;s yours to use and isn&apos;t aimed at a private person.
              The clock and the split can&apos;t be changed later. Hit $100K Escape Velocity before
              zero to go Undead. Otherwise trading closes at zero and holders split the survival
              pot.{" "}
              {config.data?.hook &&
                "At zero the coin stops moving everywhere, for good: nobody can sell it after that, so the SOL in its curve stays there. "}
              <Link
                href="/trust"
                className="inline-link"
              >
                How fees work
              </Link>
            </p>
          </div>
        </div>
      </form>
    </>
  );
}

/** Paste it, then set the clock and buy. Dropping a file anywhere does the pasting. */
export function LaunchStudio(): ReactNode {
  const [mode, setMode] = useState<Mode>("MEEM");
  const [draft, setDraft] = useState<Draft | null>(null);
  const draftId = useSearchParams().get("draft") ?? "";
  const prepared = useQuery(draftQuery(draftId));
  // An agent's draft that is only words gets the same drawn card a pasted text post gets.
  const words = prepared.data && !prepared.data.meem.mediaUrl ? prepared.data.meem : null;
  const drawnCard = useQuery({
    queryKey: ["draft-card", draftId],
    // The picture's address is made once here, not on every render.
    queryFn: async () => {
      if (!words) {
        return null;
      }
      const file = await drawPost(words, DEFAULT_CARD, null);
      return { file, url: URL.createObjectURL(file) };
    },
    enabled: words !== null && Boolean(words.text),
    staleTime: Number.POSITIVE_INFINITY,
  });
  /** Kept when they go back, so nothing they typed is lost. */
  const [finishing, setFinishing] = useState(false);
  const [over, setOver] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const finish = (next: Draft): void => {
    track("launch_start");
    setProblem(null);
    setDraft(next);
    setFinishing(true);
  };
  const takeFile = (file: File | undefined): void => {
    if (!file) {
      return;
    }
    setMode("MEEM");
    try {
      const meem = meemFromFile(file);
      finish({ mode: "MEEM", meem, file, name: "", symbol: "" });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "That file did not open.");
    }
  };

  if (prepared.isLoading || drawnCard.isLoading) {
    return <PageLoader label="Opening what your agent made" />;
  }
  if (prepared.data && !draft) {
    const { agent, runTier, for: owner = null, ...rest } = prepared.data;
    const card = drawnCard.data ?? null;
    return (
      <Finish
        draft={{
          ...rest,
          ...(card
            ? {
                meem: {
                  ...rest.meem,
                  kind: "IMAGE",
                  mediaUrl: card.url,
                  text: null,
                },
                card: { meem: rest.meem, author: null },
              }
            : {}),
          mode: "MEEM",
          file: card?.file ?? null,
          agent: { id: draftId, name: agent, runTier, for: owner },
        }}
        onBack={() => setDraft({ ...rest, mode: "MEEM", file: null })}
      />
    );
  }
  if (draft && finishing) {
    return (
      <Finish
        draft={draft}
        onBack={() => setFinishing(false)}
      />
    );
  }
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping is a shortcut for the file button inside
    <div
      className="launch"
      data-over={over && mode !== "STARTUP"}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        if (mode !== "STARTUP") {
          takeFile(event.dataTransfer.files[0]);
        }
      }}
    >
      {prepared.isError && (
        <p
          role="alert"
          data-bad="true"
        >
          {prepared.error.message}
        </p>
      )}
      {mode === "MEEM" && (
        <MeemOrigin
          from={draft}
          onDone={finish}
          onFile={takeFile}
        />
      )}
      {mode === "STARTUP" && (
        <StartupOrigin
          from={draft}
          onDone={finish}
        />
      )}
      {problem && (
        <p
          role="alert"
          data-bad="true"
        >
          {problem}
        </p>
      )}
      <button
        type="button"
        className="text-link launch-back"
        onClick={() => {
          setMode(mode === "MEEM" ? "STARTUP" : "MEEM");
          setDraft(null);
          setProblem(null);
        }}
      >
        {mode === "MEEM" ? "Launching a startup instead?" : "Back to meems"}
      </button>
      {mode === "MEEM" && <AgentDoor />}
    </div>
  );
}
