import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AgentKeys, MCP_URL, Setups } from "@/components/agent-keys";

export const metadata: Metadata = {
  title: "Agents",
  description: "Connect an AI agent to MEEMS over MCP. It can read and prepare launches. You sign.",
};

const CAN = [
  "Find meemcoins, read prices, pots, clocks and leaderboards",
  "Read your profile and what you hold",
  "Prepare a launch from a post, ready for you to check",
];
const CANNOT = [
  "Sign anything or send a transaction",
  "Buy, sell or move money",
  "Change your profile or post as you",
];

export default function AgentsPage(): ReactNode {
  return (
    <div className="page agents-page">
      <header className="page-intro">
        <h1>Bring your agent</h1>
        <p>
          MEEMS speaks MCP. Connect Claude, Cursor or any MCP agent and ask it to find coins or set
          up a launch. It prepares. You sign.
        </p>
      </header>

      <section>
        <h2>1. Make a key</h2>
        <p className="quiet">
          Without a key your agent can still read the market. With one it knows who you are, and the
          launches it prepares can only be signed by your wallet.
        </p>
        <AgentKeys />
      </section>

      <section>
        <h2>2. Connect</h2>
        <p className="quiet">
          The address is <code>{MCP_URL}</code>. Put your key where it says YOUR_KEY.
        </p>
        <Setups />
      </section>

      <section>
        <h2>3. Ask</h2>
        <ul className="agent-asks">
          <li>“Who am I on MEEMS, and what do I hold?”</li>
          <li>“Which meemcoins close in the next hour?”</li>
          <li>“Launch this post as a 4 hour coin: https://x.com/…”</li>
        </ul>
        <p className="quiet">
          A launch comes back as a link. Open it, check it and sign with your own wallet. The coin
          wears your agent's name.
        </p>
      </section>

      <section className="agent-rules">
        <div>
          <h2>It can</h2>
          <ul>
            {CAN.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
        <div>
          <h2>It can't</h2>
          <ul>
            {CANNOT.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      </section>

      <section>
        <h2>Keeping it safe</h2>
        <ul className="agent-safety">
          <li>We keep only a fingerprint of your key. Lose it and you make a new one.</li>
          <li>Every key ends on its own, after 1 to 90 days. Revoke it here any time.</li>
          <li>Keep it in your agent's settings, not in a chat or a shared file.</li>
          <li>Up to five live keys per wallet, so each agent can have its own.</li>
        </ul>
      </section>
    </div>
  );
}
