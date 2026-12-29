/**
 * Balance-time accounting (docs/10-launchpad.md sections 3 and 9). Pure and replayable: a wallet's
 * standing in a run is a function of its verified trades, so late or repeated reports cannot skew it.
 */
import {
  applyFill,
  EMPTY_POSITION,
  type Fill,
  type Position,
  QUALIFYING_LAMPORTS,
} from "@meems/protocol/launchpad";

export type HoldEvent =
  | ({ readonly kind: "FILL"; readonly at: number } & Fill)
  /** On-chain balance read by MEEMS that did not cover the tracked position. */
  | { readonly kind: "SHORTFALL"; readonly at: number; readonly balance: bigint };

export type RunWindow = { readonly startedAt: number; readonly endsAt: number };

export type HoldState = {
  readonly position: Position;
  /** Token base units times seconds held inside the run while qualifying. */
  readonly exposure: bigint;
  /**
   * The part of the exposure earned by tokens still held in the same unbroken hold (D25). A sale
   * takes its share of it away, so only this can be paid.
   */
  readonly kept: bigint;
  readonly heldSeconds: number;
  /** Start of the current unbroken qualifying hold. */
  readonly spanFrom: number | null;
  /** Longest hold that has already ended. */
  readonly longestClosed: number;
  /** Start of the hold that was still unbroken when the run hit zero. */
  readonly heldThroughEndFrom: number | null;
  /** Sold more than MEEMS saw bought, so the realised profit has an unknown cost. */
  readonly soldUntracked: boolean;
};

const overlap = (from: number, to: number, run: RunWindow): number =>
  Math.max(0, Math.min(to, run.endsAt) - Math.max(from, run.startedAt));

/** Replays one wallet's events, oldest first, up to `now`. Excluded wallets never qualify. */
export function replayHold(
  events: readonly HoldEvent[],
  run: RunWindow,
  now: number,
  excluded = false,
): HoldState {
  let position = EMPTY_POSITION;
  let exposure = 0n;
  let kept = 0n;
  let heldSeconds = 0;
  let spanFrom: number | null = null;
  let longestClosed = 0;
  let heldThroughEndFrom: number | null = null;
  let soldUntracked = false;
  let last = 0;

  const settleTo = (to: number): void => {
    if (spanFrom !== null) {
      const seconds = overlap(last, to, run);
      exposure += position.tokens * BigInt(seconds);
      kept += position.tokens * BigInt(seconds);
      heldSeconds += seconds;
      if (last < run.endsAt && to >= run.endsAt) {
        heldThroughEndFrom = spanFrom;
      }
    }
    last = to;
  };

  for (const event of events) {
    settleTo(event.at);
    if (event.kind === "FILL") {
      soldUntracked ||= event.side === "SELL" && event.tokens > position.tokens;
      const before = position.tokens;
      position = applyFill(position, event);
      if (position.tokens < before) {
        kept = (kept * position.tokens) / before;
      }
    } else if (event.balance < position.tokens) {
      // When it was sold is unknown, so none of this hold counts.
      position = {
        ...position,
        tokens: event.balance,
        costLamports: (position.costLamports * event.balance) / position.tokens,
      };
      exposure = 0n;
      kept = 0n;
      heldSeconds = 0;
      spanFrom = null;
      heldThroughEndFrom = null;
    }
    const qualifies =
      !excluded && position.tokens > 0n && position.costLamports >= QUALIFYING_LAMPORTS;
    if (qualifies) {
      spanFrom ??= event.at;
    } else if (spanFrom !== null) {
      longestClosed = Math.max(longestClosed, event.at - spanFrom);
      spanFrom = null;
      kept = 0n;
    }
  }
  settleTo(Math.max(now, last));
  return {
    position,
    exposure,
    kept,
    heldSeconds,
    spanFrom,
    longestClosed,
    heldThroughEndFrom,
    soldUntracked,
  };
}

export type Share = {
  readonly wallet: string;
  readonly exposure: bigint;
  readonly heldSeconds: number;
};

/** Most balance-time first. Ties go to the longer hold, then the address, so order is stable. */
export function rankHolders<T extends Share>(shares: readonly T[]): T[] {
  return shares
    .filter((s) => s.exposure > 0n)
    .sort((a, b) => {
      if (a.exposure !== b.exposure) {
        return a.exposure > b.exposure ? -1 : 1;
      }
      return b.heldSeconds - a.heldSeconds || (a.wallet < b.wallet ? -1 : 1);
    });
}

export function shareBps(exposure: bigint, total: bigint): number {
  return total > 0n ? Number((exposure * 10_000n) / total) : 0;
}

/**
 * Splits a pot by balance-time. Identity: sum(payouts) + remainder = pot.
 * The remainder is rounding dust, or the whole pot when nobody qualified.
 */
export function allocatePot(
  pot: bigint,
  exposures: readonly bigint[],
): { readonly payouts: readonly bigint[]; readonly remainder: bigint } {
  const total = exposures.reduce((sum, e) => sum + e, 0n);
  const payouts = exposures.map((e) => (total > 0n ? (pot * e) / total : 0n));
  return { payouts, remainder: pot - payouts.reduce((sum, p) => sum + p, 0n) };
}
