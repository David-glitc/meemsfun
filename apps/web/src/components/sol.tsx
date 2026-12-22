import { type ReactNode, useId } from "react";

/** Solana's mark, drawn inline so it costs no request and takes the text size. */
export function SolLogo(): ReactNode {
  // Each copy needs its own gradient: a shared id breaks once the first copy is hidden.
  const id = useId();
  return (
    <svg
      className="sol-logo"
      viewBox="0 0 24 20"
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={id}
          x1="2"
          y1="20"
          x2="22"
          y2="0"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#9945FF" />
          <stop
            offset="1"
            stopColor="#14F195"
          />
        </linearGradient>
      </defs>
      <path
        fill={`url(#${id})`}
        d="M4.4 14.6a.8.8 0 0 1 .6-.2h18.4c.3 0 .5.4.3.6l-3.7 3.8a.8.8 0 0 1-.6.2H1c-.3 0-.5-.4-.3-.6l3.7-3.8Zm0-14.4a.8.8 0 0 1 .6-.2h18.4c.3 0 .5.4.3.6L20 4.4a.8.8 0 0 1-.6.2H1c-.3 0-.5-.4-.3-.6L4.4.2Zm15.2 7.1a.8.8 0 0 0-.6-.2H.6c-.3 0-.5.4-.3.6L4 11.5c.2.1.4.2.6.2H23c.3 0 .5-.4.3-.6l-3.7-3.8Z"
      />
    </svg>
  );
}

/** "SOL" with its mark in front, for any amount shown in SOL. */
export function Sol(): ReactNode {
  return (
    <span className="sol-unit">
      <SolLogo />
      SOL
    </span>
  );
}
