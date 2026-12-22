"use client";

import type { ReactNode } from "react";
import { NotLiveError } from "@/lib/api";
import { useWait } from "@/lib/waiting";

/** An empty place that says what will be here. Large type, no box, one way forward. */
export function Empty({
  title,
  children,
  action,
}: {
  readonly title: string;
  readonly children?: ReactNode;
  readonly action?: ReactNode;
}): ReactNode {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      {children && <div className="empty-text">{children}</div>}
      {action}
    </div>
  );
}

/** Says what happened and offers to try again. A route that is not deployed is not an error. */
export function Trouble({
  error,
  onRetry,
  notLive,
}: {
  readonly error: Error;
  readonly onRetry?: () => void;
  readonly notLive?: string;
}): ReactNode {
  if (error instanceof NotLiveError) {
    return <Empty title={notLive ?? "Not switched on yet."} />;
  }
  return (
    <div
      className="empty"
      role="alert"
    >
      <p className="empty-title">That did not load.</p>
      <p className="empty-text">{error.message}</p>
      {onRetry && (
        <button
          type="button"
          className="btn btn-quiet"
          onClick={onRetry}
        >
          Try again
        </button>
      )}
    </div>
  );
}

export function MeemsLoader({
  label = "Loading…",
  compact = false,
  nested = false,
}: {
  readonly label?: string;
  readonly compact?: boolean;
  readonly nested?: boolean;
}): ReactNode {
  return (
    <div
      className="meems-loader"
      data-compact={compact ? "true" : undefined}
      role={nested ? undefined : "status"}
      aria-live={nested ? undefined : "polite"}
    >
      <span
        className="meems-loader-mark"
        aria-hidden="true"
      >
        <svg
          className="meems-loader-svg"
          viewBox="0 0 64 64"
          width={compact ? 38 : 56}
          height={compact ? 38 : 56}
          fill="none"
          aria-hidden="true"
        >
          <path
            className="meems-loader-m"
            d="M11.5 31.2C10.1 26.8 13.8 14.5 21.6 14.5C26.4 14.5 29.1 19.6 32 22.1C34.9 19.6 37.6 14.5 42.4 14.5C50.2 14.5 53.9 26.8 52.5 31.2C51.6 34.1 47.4 33.9 44.7 31.2C42.9 29.4 41.3 26.5 39.3 26.5C37.1 26.5 35.4 31.6 32 31.6C28.6 31.6 26.9 26.5 24.7 26.5C22.7 26.5 21.1 29.4 19.3 31.2C16.6 33.9 12.4 34.1 11.5 31.2Z"
            fill="#F4F4F0"
          />
          <path
            className="meems-loader-eye meems-loader-eye-left"
            d="M12.2 40.8C13.6 36.1 20.6 34.8 26.4 37.6C29.4 39.1 31.1 41.6 30.8 43.2C30.5 44.4 28.6 44.1 26.4 43.1C22.7 41.4 18.8 41.2 17.5 42.3C18.9 44.4 23.8 45.7 28.1 46.2C30.1 46.4 31.2 47.6 30.4 49.4C28.8 52.8 21.4 53.6 15.8 50.4C12.3 48.4 11.1 44.3 12.2 40.8Z"
            fill="#B6FF00"
          />
          <path
            className="meems-loader-eye meems-loader-eye-right"
            d="M51.8 40.8C50.4 36.1 43.4 34.8 37.6 37.6C34.6 39.1 32.9 41.6 33.2 43.2C33.5 44.4 35.4 44.1 37.6 43.1C41.3 41.4 45.2 41.2 46.5 42.3C45.1 44.4 40.2 45.7 35.9 46.2C33.9 46.4 32.8 47.6 33.6 49.4C35.2 52.8 42.6 53.6 48.2 50.4C51.7 48.4 52.9 44.3 51.8 40.8Z"
            fill="#B6FF00"
          />
        </svg>
      </span>
      {label && <span className="meems-loader-label">{label}</span>}
    </div>
  );
}

/** Fills the page while it opens: the mark, with a clock hand going round it. */
export function PageLoader({ label = "" }: { readonly label?: string }): ReactNode {
  return (
    <div className="page-loader">
      <svg
        className="page-loader-ring"
        viewBox="0 0 120 120"
        aria-hidden="true"
      >
        <circle
          cx="60"
          cy="60"
          r="56"
        />
        <circle
          cx="60"
          cy="60"
          r="56"
          pathLength="100"
        />
      </svg>
      <MeemsLoader label={label} />
      {label === "" && <span className="sr-only">Loading</span>}
    </div>
  );
}

export function Loading({
  label,
  lines = 3,
}: {
  readonly label: string;
  readonly lines?: number;
}): ReactNode {
  return (
    <div
      className="loading"
      role="status"
      aria-live="polite"
    >
      <MeemsLoader
        label={label}
        compact
        nested
      />
      <div
        className="loading-bars"
        aria-hidden="true"
      >
        {["a", "b", "c", "d", "e", "f"].slice(0, lines).map((key) => (
          <span
            key={key}
            className="loading-line"
          />
        ))}
      </div>
    </div>
  );
}

/**
 * A small status pill while a signature or a save is under way. It never covers the page or the
 * wallet approval window. The waiting state still tells open sheets to step aside.
 */
export function WaitNotice(): ReactNode {
  const label = useWait();
  return label === null ? null : (
    <div
      className="wait-notice"
      role="status"
      aria-live="polite"
    >
      <span
        className="wait-notice-dot"
        aria-hidden="true"
      />
      <span>{label}</span>
    </div>
  );
}
