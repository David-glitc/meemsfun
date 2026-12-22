import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AmbassadorForm } from "@/components/ambassador-form";

export const metadata: Metadata = {
  title: "Ambassadors",
  description: "Bring meems to MEEMS. Apply to be an ambassador.",
};

const ASKS = [
  ["Bring meems", "Get people to launch the posts they already love."],
  ["Run the room", "Spaces, group chats and threads where your people already are."],
  ["Tell us straight", "What breaks, what confuses, what your crowd wants next."],
] as const;

const GETS = [
  ["Early access", "New features before everyone else."],
  ["A direct line", "A private chat with the team."],
  ["Your name on it", "Credit on the launches and events you bring."],
] as const;

export default function AmbassadorsPage(): ReactNode {
  return (
    <div className="page prose-page ambassadors">
      <header className="lead">
        <h1>Ambassadors</h1>
        <p>You know which posts should be coins. Help people launch them.</p>
      </header>
      <div className="ambassador-grid">
        <section aria-labelledby="ask-title">
          <h2 id="ask-title">What you do</h2>
          <dl>
            {ASKS.map(([title, body]) => (
              <div key={title}>
                <dt>{title}</dt>
                <dd>{body}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section aria-labelledby="get-title">
          <h2 id="get-title">What you get</h2>
          <dl>
            {GETS.map(([title, body]) => (
              <div key={title}>
                <dt>{title}</dt>
                <dd>{body}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
      <section aria-labelledby="apply-title">
        <h2 id="apply-title">Apply</h2>
        <AmbassadorForm />
      </section>
      <p className="quiet">
        Ambassadors are not paid to promote any coin, and never tell anyone a price will go up.
      </p>
    </div>
  );
}
