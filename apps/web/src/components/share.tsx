"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Sheet } from "@/components/sheet";
import { Trouble } from "@/components/states";
import { CARD_HEIGHT, CARD_WIDTH, type CardSubject, cardWords, renderCard } from "@/lib/share-card";

/** navigator.canShare exists only where files can be handed to another app. */
function canShareFile(file: File): boolean {
  return typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
}

function ShareSheet({
  subject,
  onClose,
}: {
  readonly subject: CardSubject;
  readonly onClose: () => void;
}): ReactNode {
  const words = cardWords(subject);
  const card = useQuery({
    queryKey: ["card", JSON.stringify(subject)],
    queryFn: async () => {
      const blob = await renderCard(subject);
      const file = new File([blob], `meems-${subject.type}.png`, { type: "image/png" });
      return { file, url: URL.createObjectURL(blob) };
    },
    staleTime: 30_000,
    retry: false,
    structuralSharing: false,
  });
  const copy = useMutation({
    mutationFn: async (file: File) =>
      navigator.clipboard.write([new ClipboardItem({ "image/png": file })]),
  });
  const copyLink = useMutation({
    mutationFn: async () => navigator.clipboard.writeText(words.url),
  });
  const intent = `https://x.com/intent/post?text=${encodeURIComponent(words.text)}&url=${encodeURIComponent(words.url)}`;
  const file = card.data?.file;

  return (
    <Sheet
      title="Share"
      onClose={onClose}
      wide
    >
      <div
        className="card-view"
        aria-busy={card.isPending}
      >
        {card.data && (
          // biome-ignore lint/performance/noImgElement: a PNG drawn in this browser a moment ago
          <img
            src={card.data.url}
            width={CARD_WIDTH}
            height={CARD_HEIGHT}
            alt={words.alt}
          />
        )}
        {card.isError && (
          <Trouble
            error={card.error}
            onRetry={() => void card.refetch()}
          />
        )}
      </div>
      <div className="row">
        <a
          className="btn btn-light"
          href={intent}
          target="_blank"
          rel="noreferrer"
        >
          Post to X
        </a>
        {file && canShareFile(file) && (
          <button
            type="button"
            className="btn btn-quiet"
            onClick={() => {
              // Closing the system sheet rejects; that is a choice, not a failure.
              navigator.share({ files: [file], text: words.text, url: words.url }).catch(() => {});
            }}
          >
            Send
          </button>
        )}
        <button
          type="button"
          className="btn btn-quiet"
          disabled={!file}
          onClick={() => file && copy.mutate(file)}
        >
          {copy.isSuccess ? "Copied" : "Copy image"}
        </button>
        {card.data && (
          <a
            className="btn btn-quiet"
            href={card.data.url}
            download={card.data.file.name}
          >
            Download
          </a>
        )}
        <button
          type="button"
          className="btn btn-quiet"
          onClick={() => copyLink.mutate()}
        >
          {copyLink.isSuccess ? "Link copied" : "Copy link"}
        </button>
      </div>
      <p
        className="fine"
        role="status"
      >
        {copy.isError || copyLink.isError
          ? "This browser did not allow copying. Download the image instead."
          : "X does not take the picture from the link. Copy or download it, then attach it to your post."}
      </p>
    </Sheet>
  );
}

/** The button and the sheet it opens. The card is drawn only when somebody asks for it. */
export function ShareButton({
  subject,
  label = "Share",
  className = "btn btn-quiet",
}: {
  readonly subject: CardSubject;
  readonly label?: string;
  readonly className?: string;
}): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => setOpen(true)}
      >
        {label}
      </button>
      {open && (
        <ShareSheet
          subject={subject}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
