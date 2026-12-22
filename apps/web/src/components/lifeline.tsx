"use client";

import type { ReactNode } from "react";
import { lifeAt, useNowSeconds } from "@/lib/clock";
import { formatRemaining, formatUtc, toSeconds } from "@/lib/format";
import type { Run } from "@/lib/launchpad/types";

type LifelineProps = {
  readonly run: Run;
  readonly alive: boolean;
  /** "line" is the drawing alone, "clock" adds the time left, "full" adds the exact end. */
  readonly detail?: "line" | "clock" | "full";
};

/**
 * The one ornament in the product: how much of a run is left. The lit part is the life that
 * remains and it burns towards the tick at zero. The drawing is decorative; the text carries it.
 */
export function Lifeline({ run, alive, detail = "clock" }: LifelineProps): ReactNode {
  const now = useNowSeconds();
  const startsAt = toSeconds(run.startedAt);
  const endsAt = toSeconds(run.endsAt);
  const { elapsed, remaining, phase } = lifeAt(startsAt, endsAt, alive, now);
  const iso = new Date(endsAt * 1_000).toISOString();

  return (
    <div
      className="life"
      data-phase={phase}
      data-detail={detail}
    >
      <span
        className="life-line"
        aria-hidden="true"
      >
        <span
          className="life-left"
          style={{ transform: `scaleX(${(1 - elapsed).toFixed(4)})` }}
        />
      </span>
      {detail !== "line" && (
        <span className="life-text">
          {phase === "ended" ? (
            <time dateTime={iso}>Run {run.number} ended</time>
          ) : (
            <span className="life-clock">
              {remaining === null ? formatUtc(endsAt) : `${formatRemaining(remaining)} left`}
            </span>
          )}
          {detail === "full" && (
            <time
              dateTime={iso}
              className="quiet"
            >
              {phase === "ended"
                ? formatUtc(endsAt)
                : `Run ${run.number} ends ${formatUtc(endsAt)}`}
            </time>
          )}
        </span>
      )}
    </div>
  );
}
