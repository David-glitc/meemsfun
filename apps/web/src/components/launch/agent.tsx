"use client";

import Link from "next/link";
import { type ReactNode, useState } from "react";
import { Sheet } from "@/components/sheet";

const ENDPOINT = "https://meems.fun/api/mcp";

function BotGlyph(): ReactNode {
  return (
    <svg
      viewBox="0 0 16 16"
      width={16}
      height={16}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M8 1.6v2.2M5.8 8.2v1.2M10.2 8.2v1.2" />
      <rect
        x="2"
        y="4"
        width="12"
        height="9.4"
        rx="3.4"
      />
    </svg>
  );
}

/** On every coin an agent prepared. The person who signed it is still its creator. */
export function AgentBadge({ name }: { readonly name: string }): ReactNode {
  return (
    <span
      className="agent-badge"
      title={`An agent called ${name} prepared this launch. A person signed it.`}
    >
      <BotGlyph />
      Agent · {name}
    </span>
  );
}

/** How to let an agent fill the launch in. It never gets a key: the person signs. */
export function AgentDoor(): ReactNode {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <>
      <button
        type="button"
        className="agent-door"
        onClick={() => setOpen(true)}
      >
        <span>
          <strong>Let your agent do it</strong>
          <span className="quiet">It fills this in. You sign.</span>
        </span>
        <BotGlyph />
      </button>
      {open && (
        <Sheet
          title="Launch with an agent"
          onClose={() => setOpen(false)}
        >
          <div className="agent-how">
            <p>Connect any agent that speaks MCP to this address, then tell it what to launch.</p>
            <code>{ENDPOINT}</code>
            <button
              type="button"
              className="btn btn-primary btn-big"
              onClick={() => {
                void navigator.clipboard.writeText(ENDPOINT).then(() => setCopied(true));
              }}
            >
              {copied ? "Copied" : "Copy the address"}
            </button>
            <Link
              href="/agents"
              className="btn btn-light btn-big"
            >
              Set it up, with your own key
            </Link>
            <p className="quiet">
              It sends you back a link. Nothing launches until you sign it with your own wallet, and
              the meemcoin wears your agent&apos;s name.
            </p>
          </div>
        </Sheet>
      )}
    </>
  );
}
