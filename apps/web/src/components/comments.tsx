"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { Face, GoldCheck } from "@/components/marks";
import { useSignIn } from "@/components/privy-wallet";
import { Loading, Trouble } from "@/components/states";
import { commentsQuery, postComment, profileQuery } from "@/lib/api";
import { useNowSeconds } from "@/lib/clock";
import { personHref } from "@/lib/coins";
import { loadSolana } from "@/lib/execute";
import { formatAgo, personName } from "@/lib/format";
import type { Comment } from "@/lib/launchpad/types";
import { findReaction, REACTIONS, type Reaction, type ReactionId } from "@/lib/reactions";
import { useWallet } from "@/lib/wallet";

const LIMIT = 280;

export function ReactionArt({ reaction }: { readonly reaction: Reaction }): ReactNode {
  return (
    <span
      className="reaction"
      data-motion={reaction.motion}
    >
      {/* biome-ignore lint/performance/noImgElement: our own static drawings */}
      <img
        src={`/assets/art/${reaction.art}.svg`}
        alt=""
        width={56}
        height={56}
      />
      <b>{reaction.word}</b>
    </span>
  );
}

/** Coin chat: a thesis, a reaction, or both. Names open a card so people can find each other. */
export function Comments({ mint }: { readonly mint: string }): ReactNode {
  const client = useQueryClient();
  const { session } = useWallet();
  const signIn = useSignIn();
  const now = useNowSeconds();
  const comments = useQuery(commentsQuery(mint));
  const [text, setText] = useState("");
  const [reaction, setReaction] = useState<ReactionId | null>(null);
  const [picking, setPicking] = useState(false);
  const [card, setCard] = useState<number | null>(null);
  const chosen = findReaction(reaction);
  const empty = text.trim() === "" && chosen === null;

  const send = useMutation({
    mutationFn: async () => {
      if (!session) {
        throw new Error("Sign in to say something.");
      }
      const { signRequest } = await loadSolana();
      return postComment(
        mint,
        await signRequest("comment", { mint, text: text.trim(), reaction }, session),
      );
    },
    onSuccess: () => {
      setText("");
      setReaction(null);
      setPicking(false);
      void client.invalidateQueries({ queryKey: ["coin", mint, "comments"] });
    },
  });

  return (
    <section
      className="talk"
      aria-labelledby="talk-title"
    >
      <h2 id="talk-title">Chat</h2>
      <form
        className="talk-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (session) {
            send.mutate();
          } else {
            signIn();
          }
        }}
      >
        <label
          htmlFor="comment"
          className="sr-only"
        >
          Your post
        </label>
        <textarea
          id="comment"
          rows={2}
          maxLength={LIMIT}
          placeholder="What's your thesis on this meem?"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        {chosen && (
          <div className="talk-chosen">
            <ReactionArt reaction={chosen} />
            <button
              type="button"
              className="btn btn-small btn-quiet"
              onClick={() => setReaction(null)}
            >
              Remove
            </button>
          </div>
        )}
        {picking && (
          <ul
            className="reaction-grid"
            aria-label="Reactions"
          >
            {REACTIONS.map((option) => (
              <li key={option.id}>
                <button
                  type="button"
                  aria-pressed={reaction === option.id}
                  aria-label={option.word}
                  onClick={() => {
                    setReaction(option.id);
                    setPicking(false);
                  }}
                >
                  <ReactionArt reaction={option} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="talk-actions">
          <button
            type="button"
            className="btn btn-small btn-quiet"
            aria-expanded={picking}
            onClick={() => setPicking(!picking)}
          >
            GIF
          </button>
          <span className="fine num">
            {send.isError ? send.error.message : `${LIMIT - text.length} left. Signing is free.`}
          </span>
          <button
            type="submit"
            className="btn btn-small btn-light"
            disabled={session !== null && (empty || send.isPending)}
          >
            {session ? (send.isPending ? "Sign it" : "Post") : "Sign in"}
          </button>
        </div>
      </form>
      {comments.isPending && <Loading label="Loading the chat" />}
      {comments.isError && (
        <Trouble
          error={comments.error}
          onRetry={() => void comments.refetch()}
          notLive="Chat is not switched on yet."
        />
      )}
      {comments.data?.length === 0 && (
        <p className="quiet">Nobody has posted yet. Say why this one makes it to zero.</p>
      )}
      {comments.data && comments.data.length > 0 && (
        <ol
          className="talk-list"
          aria-live="polite"
        >
          {comments.data.map((comment) => (
            <Post
              key={comment.id}
              comment={comment}
              now={now}
              open={card === comment.id}
              onToggle={() => setCard(card === comment.id ? null : comment.id)}
            />
          ))}
        </ol>
      )}
    </section>
  );
}

function Post({
  comment,
  now,
  open,
  onToggle,
}: {
  readonly comment: Comment;
  readonly now: number | null;
  readonly open: boolean;
  readonly onToggle: () => void;
}): ReactNode {
  const reaction = findReaction(comment.reaction);
  return (
    <li>
      <Face
        wallet={comment.wallet}
        avatarUrl={comment.avatarUrl}
      />
      <div className="talk-body">
        <p className="talk-who">
          <button
            type="button"
            className="name-link"
            aria-expanded={open}
            onClick={onToggle}
          >
            {comment.name ?? personName(comment)}
          </button>
          {comment.xHandle && <GoldCheck handle={comment.xHandle} />}
          {comment.name && comment.handle && <span className="quiet">@{comment.handle}</span>}
          {comment.holds && <span className="talk-holds">Holds</span>}
          <span className="quiet">{formatAgo(comment.at, now)}</span>
        </p>
        {open && <PersonCard comment={comment} />}
        {comment.text && <p className="talk-text">{comment.text}</p>}
        {reaction && <ReactionArt reaction={reaction} />}
      </div>
    </li>
  );
}

function PersonCard({ comment }: { readonly comment: Comment }): ReactNode {
  const profile = useQuery(profileQuery(comment.handle ?? comment.wallet));
  const person = profile.data;
  return (
    <div className="person-card">
      <Face
        wallet={comment.wallet}
        avatarUrl={person?.avatarUrl ?? comment.avatarUrl}
        size="medium"
      />
      <div>
        <p className="person-card-name">
          <strong>{person?.name ?? comment.name ?? personName(comment)}</strong>
          {comment.xHandle && <GoldCheck handle={comment.xHandle} />}
        </p>
        {person?.bio && <p className="quiet">{person.bio}</p>}
        {person && (
          <p className="fine num">
            {person.coinsCreated} launched · {person.followers} followers
          </p>
        )}
        {profile.isPending && <p className="fine">Loading</p>}
      </div>
      <Link
        href={personHref(comment)}
        className="btn btn-small btn-light"
      >
        Profile
      </Link>
    </div>
  );
}
