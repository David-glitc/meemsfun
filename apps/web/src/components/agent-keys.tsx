"use client";

import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { useSignIn } from "@/components/privy-wallet";
import { agentKeys } from "@/lib/api";
import { useNowSeconds } from "@/lib/clock";
import { loadSolana } from "@/lib/execute";
import { formatAgo, formatUtc } from "@/lib/format";
import type { AgentKey } from "@/lib/launchpad/types";
import { useWallet } from "@/lib/wallet";

export const MCP_URL = "https://meems.fun/api/mcp";
const DAYS = [1, 7, 30, 90] as const;
const KEY_HERE = "YOUR_KEY";

/** The ways to connect, each with the key filled in once there is one. */
export function setups(key: string): readonly { readonly name: string; readonly code: string }[] {
  return [
    {
      name: "Claude Code",
      code: `claude mcp add --transport http meems ${MCP_URL} --header "Authorization: Bearer ${key}"`,
    },
    {
      name: "Cursor and other JSON configs",
      code: JSON.stringify(
        { mcpServers: { meems: { url: MCP_URL, headers: { Authorization: `Bearer ${key}` } } } },
        null,
        2,
      ),
    },
    {
      name: "Claude Desktop",
      code: JSON.stringify(
        {
          mcpServers: {
            meems: {
              command: "npx",
              args: ["-y", "mcp-remote", MCP_URL, "--header", "Authorization:Bearer ${MEEMS_KEY}"],
              env: { MEEMS_KEY: key },
            },
          },
        },
        null,
        2,
      ),
    },
  ];
}

function Copy({ text, label }: { readonly text: string; readonly label: string }): ReactNode {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-small btn-light"
      onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
    >
      {copied ? "Copied" : label}
    </button>
  );
}

export function Setups({ keyText = KEY_HERE }: { readonly keyText?: string }): ReactNode {
  const all = setups(keyText);
  const [at, setAt] = useState(0);
  const chosen = all[at] ?? all[0];
  return (
    <div className="setups">
      <div
        className="setup-tabs"
        role="tablist"
        aria-label="Where your agent runs"
      >
        {all.map(({ name }, index) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={index === at}
            onClick={() => setAt(index)}
          >
            {name}
          </button>
        ))}
      </div>
      {chosen && (
        <div className="setup-code">
          <pre>
            <code>{chosen.code}</code>
          </pre>
          <Copy
            text={chosen.code}
            label="Copy"
          />
        </div>
      )}
    </div>
  );
}

/** Make, see and revoke keys. Each step is signed by the wallet, so nobody else can do it. */
export function AgentKeys(): ReactNode {
  const { session } = useWallet();
  const signIn = useSignIn();
  const now = useNowSeconds();
  const [label, setLabel] = useState("Claude");
  const [days, setDays] = useState<number>(30);
  const [fresh, setFresh] = useState<string | null>(null);
  const [keys, setKeys] = useState<readonly AgentKey[] | null>(null);

  const call = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      if (!session) {
        throw new Error("Sign in first.");
      }
      const { signRequest } = await loadSolana();
      return agentKeys(await signRequest("agent-key", payload, session));
    },
    onSuccess: ({ key, keys: live }) => {
      setKeys(live);
      if (key) {
        setFresh(key);
      }
    },
  });

  if (!session) {
    return (
      <div className="agent-keys">
        <p className="quiet">Keys belong to a wallet. Sign in to make one.</p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={signIn}
        >
          Sign in
        </button>
      </div>
    );
  }

  return (
    <div className="agent-keys">
      {fresh ? (
        <div className="fresh-key">
          <p>
            <strong>Your key. This is the only time it is shown.</strong>
          </p>
          <code className="num">{fresh}</code>
          <div className="row">
            <Copy
              text={fresh}
              label="Copy the key"
            />
            <button
              type="button"
              className="btn btn-small btn-quiet"
              onClick={() => setFresh(null)}
            >
              I've saved it
            </button>
          </div>
          <p className="quiet">Paste it into your agent's settings:</p>
          <Setups keyText={fresh} />
        </div>
      ) : (
        <form
          className="key-form"
          onSubmit={(event) => {
            event.preventDefault();
            call.mutate({ do: "create", label: label.trim(), days });
          }}
        >
          <label>
            <span>Name it</span>
            <input
              required
              maxLength={24}
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />
          </label>
          <label>
            <span>Lasts</span>
            <select
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
            >
              {DAYS.map((day) => (
                <option
                  key={day}
                  value={day}
                >
                  {day === 1 ? "1 day" : `${day} days`}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={call.isPending}
          >
            {call.isPending ? "Sign it" : "Make a key"}
          </button>
        </form>
      )}
      {call.isError && <p role="alert">{call.error.message}</p>}
      {keys === null ? (
        <button
          type="button"
          className="btn btn-small btn-quiet"
          disabled={call.isPending}
          onClick={() => call.mutate({ do: "list" })}
        >
          Show my keys
        </button>
      ) : keys.length === 0 ? (
        <p className="quiet">No live keys.</p>
      ) : (
        <ul className="key-list">
          {keys.map((key) => (
            <li key={key.id}>
              <span>
                <strong>{key.label}</strong>
                <span className="quiet num">
                  {key.lastUsed ? `Used ${formatAgo(key.lastUsed, now)}` : "Not used yet"} · ends{" "}
                  {formatUtc(key.expiresAt)}
                </span>
              </span>
              <button
                type="button"
                className="btn btn-small btn-sell"
                disabled={call.isPending}
                onClick={() => call.mutate({ do: "revoke", id: key.id })}
              >
                Revoke
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
