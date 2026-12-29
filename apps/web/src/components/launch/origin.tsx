"use client";

import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import {
  ACCEPTED_MEDIA,
  BLANK_MEEM,
  type Draft,
  guessName,
  guessSymbol,
  meemFromFile,
  webAddress,
} from "@/components/launch/types";
import { resolvePost } from "@/lib/api";
import type { Meem } from "@/lib/launchpad/types";
import { classifyOrigin, getOriginMeta, type OriginId } from "@/lib/origin";
import { DEFAULT_CARD, drawPost, drawTweetImage } from "@/lib/post-card";

const PLACES: readonly OriginId[] = ["x", "tiktok", "instagram", "reddit", "youtube", "farcaster"];

export function OriginGlyph({
  id,
  size = 14,
}: {
  readonly id: OriginId;
  readonly size?: number;
}): ReactNode {
  const { icon } = getOriginMeta(id);
  return (
    <svg
      className="origin-icon"
      viewBox={icon.viewBox}
      width={size}
      height={size}
      aria-hidden="true"
      fill={icon.stroke ? "none" : "currentColor"}
      stroke={icon.stroke ? "currentColor" : "none"}
      strokeWidth={icon.stroke ? 1.5 : undefined}
      strokeLinecap={icon.stroke ? "round" : undefined}
      strokeLinejoin={icon.stroke ? "round" : undefined}
    >
      {icon.paths.map((d) => (
        <path
          key={d}
          d={d}
        />
      ))}
    </svg>
  );
}

function FileButton({
  label,
  className,
  onFile,
}: {
  readonly label: string;
  readonly className: string;
  readonly onFile: (file: File) => void;
}): ReactNode {
  return (
    <label className={`${className} file-button`}>
      {label}
      <input
        type="file"
        className="sr-only"
        accept={ACCEPTED_MEDIA.join(",")}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) {
            onFile(file);
          }
        }}
      />
    </label>
  );
}

async function draftFromWords(input: string): Promise<Draft> {
  const words = input.trim();
  const { url } = classifyOrigin(words);
  const { meem, author } = url
    ? await resolvePost(url)
    : { meem: { ...BLANK_MEEM, text: words }, author: null };
  const name = guessName(meem.text?.replace(PHOTO_LINK, "") ?? "");
  // An X photo gets the author's picture and handle marked on it, at the photo's full size.
  const marked =
    url &&
    meem.mediaUrl &&
    meem.authorHandle &&
    meem.kind !== "GIF" &&
    meem.sourceUrl !== null &&
    X_POST.test(meem.sourceUrl)
      ? await drawTweetImage(meem, author).catch(() => null)
      : null;
  // A post that is only words still gets a picture, so wallets and other sites have one to show.
  const cardFile =
    // Typed jokes included: every coin should have a picture to show.
    !marked && !meem.mediaUrl && meem.text && !PHOTO_LINK.test(meem.text)
      ? await drawPost(meem, DEFAULT_CARD, author)
      : null;
  const file = marked ?? cardFile;
  return {
    mode: "MEEM",
    // The card already says the words and who wrote them.
    meem: file
      ? marked
        ? { ...meem, kind: "IMAGE", mediaUrl: URL.createObjectURL(file) }
        : { ...meem, kind: "IMAGE", mediaUrl: URL.createObjectURL(file), text: null }
      : meem,
    file,
    ...(cardFile ? { card: { meem, author } } : {}),
    name,
    symbol: guessSymbol(name),
  };
}

/** A post's own link to its photo. Still there only when the photo did not come through. */
const PHOTO_LINK = /\s*pic\.(?:twitter|x)\.com\/\w+\s*$/;

const X_POST = /^https:\/\/x\.com\/[A-Za-z0-9_]{1,15}\/status\/\d+/;

/** The site gave us nothing, or words that point at a picture we could not get. */
const isEmpty = ({ meem }: Draft): boolean =>
  !meem.mediaUrl && (!meem.text || PHOTO_LINK.test(meem.text));

/** Some sites show us nothing. Then the person adds the picture, and the link stays with it. */
function NeedsPicture({
  draft,
  onDone,
  onBack,
}: {
  readonly draft: Draft;
  readonly onDone: (draft: Draft) => void;
  readonly onBack: () => void;
}): ReactNode {
  const [problem, setProblem] = useState<string | null>(null);
  const { label } = classifyOrigin(draft.meem.sourceUrl);
  return (
    <div className="step">
      <h1 className="step-title">Got a screenshot?</h1>
      <p>
        {label} didn&apos;t give us the picture. Add it or a screenshot, and we&apos;ll keep your
        link on it.
      </p>
      <div className="step-do">
        <FileButton
          label="Add the picture"
          className="btn btn-primary btn-big"
          onFile={(file) => {
            try {
              const { sourceUrl } = draft.meem;
              onDone({ ...draft, file, meem: { ...meemFromFile(file), sourceUrl } });
            } catch (error) {
              setProblem(error instanceof Error ? error.message : "That file did not open.");
            }
          }}
        />
        <button
          type="button"
          className="text-link"
          onClick={onBack}
        >
          Try another link
        </button>
      </div>
      {problem && (
        <p
          role="alert"
          data-bad="true"
        >
          {problem}
        </p>
      )}
    </div>
  );
}

/** One box that takes anything: a link, a line, or a file. */
export function MeemOrigin({
  from,
  onDone,
  onFile,
}: {
  readonly from: Draft | null;
  readonly onDone: (draft: Draft) => void;
  readonly onFile: (file: File) => void;
}): ReactNode {
  const [words, setWords] = useState(from?.meem.sourceUrl ?? from?.meem.text ?? "");
  const read = useMutation({
    mutationFn: draftFromWords,
    onSuccess: (draft) => {
      if (!isEmpty(draft)) {
        onDone(draft);
      }
    },
  });
  const found = classifyOrigin(words);
  if (read.data && isEmpty(read.data)) {
    return (
      <NeedsPicture
        draft={read.data}
        onDone={onDone}
        onBack={read.reset}
      />
    );
  }
  return (
    <form
      className="step"
      onSubmit={(event) => {
        event.preventDefault();
        read.mutate(words);
      }}
    >
      <h1 className="step-title">Drop the meem.</h1>
      <div className="composer">
        <label
          htmlFor="meem-words"
          className="sr-only"
        >
          Paste a link or type the joke
        </label>
        <textarea
          id="meem-words"
          rows={3}
          maxLength={500}
          placeholder="Paste a post, or type the joke"
          value={words}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData("text").trim();
            // A link pasted into an empty box needs no second tap.
            if (words === "" && classifyOrigin(pasted).url) {
              event.preventDefault();
              setWords(pasted);
              read.mutate(pasted);
            }
          }}
          onChange={(event) => {
            setWords(event.target.value);
            read.reset();
          }}
        />
        <div className="composer-bar">
          <FileButton
            label="Add a picture"
            className="btn"
            onFile={onFile}
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={words.trim() === "" || read.isPending}
          >
            {read.isPending ? "Getting the picture" : "Make it a coin"}
          </button>
        </div>
      </div>
      <ul
        className="places"
        aria-label="Links we can read"
      >
        {PLACES.map((id) => (
          <li
            key={id}
            data-on={found.id === id}
          >
            <OriginGlyph
              id={id}
              size={18}
            />
            <span>{getOriginMeta(id).shortLabel}</span>
          </li>
        ))}
      </ul>
      {read.isError && (
        <p
          role="alert"
          data-bad="true"
        >
          {read.error.message}
        </p>
      )}
    </form>
  );
}

/** The few things a stranger needs to know about something you're building. */
export function StartupOrigin({
  from,
  onDone,
}: {
  readonly from: Draft | null;
  readonly onDone: (draft: Draft) => void;
}): ReactNode {
  const [name, setName] = useState(from?.name ?? "");
  const [line, setLine] = useState(from?.meem.text ?? "");
  const [site, setSite] = useState(from?.meem.sourceUrl ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const [logo, setLogo] = useState<{ readonly file: File; readonly meem: Meem } | null>(
    from?.file ? { file: from.file, meem: from.meem } : null,
  );
  const picked = logo?.meem.mediaUrl;
  return (
    <form
      className="step"
      onSubmit={(event) => {
        event.preventDefault();
        const website = webAddress(site);
        if (!website) {
          setProblem("That website doesn't look right. Try something like yourthing.com");
          return;
        }
        onDone({
          mode: "STARTUP",
          meem: { ...(logo?.meem ?? BLANK_MEEM), text: line.trim(), sourceUrl: website },
          file: logo?.file ?? null,
          name: name.trim(),
          symbol: guessSymbol(name),
        });
      }}
    >
      <h1 className="step-title">Give your startup a coin.</h1>
      <div className="startup">
        <div className="startup-logo">
          {picked ? (
            // biome-ignore lint/performance/noImgElement: a local preview of their own file
            <img
              src={picked}
              alt="Your logo"
            />
          ) : (
            <Placeholder letter={name.trim().charAt(0)} />
          )}
          <FileButton
            label={picked ? "Change logo" : "Add a logo"}
            className="btn btn-small"
            onFile={(next) => {
              try {
                setLogo({ file: next, meem: meemFromFile(next) });
                setProblem(null);
              } catch (error) {
                setProblem(error instanceof Error ? error.message : "That file did not open.");
              }
            }}
          />
        </div>
        <div className="startup-fields">
          <label>
            <span>Startup name</span>
            <input
              required
              maxLength={32}
              autoComplete="organization"
              placeholder="Acme"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label>
            <span>One-line pitch</span>
            <input
              required
              maxLength={140}
              autoComplete="off"
              placeholder="We put rockets where airports should be"
              value={line}
              onChange={(event) => setLine(event.target.value)}
            />
          </label>
          <label>
            <span>Website people can check</span>
            <input
              required
              inputMode="url"
              autoCapitalize="none"
              autoComplete="url"
              placeholder="acme.com"
              value={site}
              onChange={(event) => {
                setSite(event.target.value);
                setProblem(null);
              }}
            />
          </label>
        </div>
      </div>
      {problem && (
        <p
          role="alert"
          data-bad="true"
        >
          {problem}
        </p>
      )}
      <div className="step-do">
        <button
          type="submit"
          className="btn btn-primary btn-big"
        >
          Set the clock and fees
        </button>
        <p className="quiet">
          A meemcoin about your startup. Not shares, not equity, no claim on the company.
        </p>
      </div>
    </form>
  );
}

function Placeholder({ letter }: { readonly letter: string }): ReactNode {
  return <span aria-hidden="true">{letter || "?"}</span>;
}
