import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Sticker } from "@/components/sticker";
import { getNarrative, NARRATIVES } from "@/lib/narratives";

export function generateStaticParams(): { slug: string }[] {
  return NARRATIVES.map((n) => ({ slug: n.slug }));
}

type NarrativePageProps = {
  readonly params: Promise<{ readonly slug: string }>;
};

export async function generateMetadata({ params }: NarrativePageProps): Promise<Metadata> {
  const story = getNarrative((await params).slug);
  return story ? { title: `${story.title}`, description: story.hook } : {};
}

export default async function NarrativePage({ params }: NarrativePageProps): Promise<ReactNode> {
  const { slug } = await params;
  const story = getNarrative(slug);
  if (!story) {
    notFound();
  }

  return (
    <article className="page tale">
      <header className="tale-head">
        <Sticker
          name={story.art}
          size={280}
        />
        <div className="lead">
          <h1>{story.title}</h1>
          <p>{story.hook}</p>
        </div>
      </header>

      <div className="tale-lore">
        {story.lore.map((p) => (
          <p key={p}>{p}</p>
        ))}
        <p className="quiet">Lives {story.lifespan}.</p>
      </div>

      <section>
        <h2>How the plot goes</h2>
        <ol className="acts">
          {story.acts.map((act) => (
            <li key={act.name}>
              <h3>{act.name}</h3>
              <p>{act.text}</p>
            </li>
          ))}
        </ol>
        <p className="tale-end">
          <strong>What kills it.</strong> {story.breaks}
        </p>
      </section>

      <section>
        <h2>The cast</h2>
        <p className="quiet">Ideas, not coins. None of these are live, so none have a price.</p>
        <ul className="cast">
          {story.coins.map((coin) => (
            <li key={coin.ticker}>
              <Sticker
                name={coin.art}
                size={96}
              />
              <p>
                <strong>{coin.name}</strong> <span className="quiet">${coin.ticker}</span>
                <br />
                {coin.pitch}
              </p>
            </li>
          ))}
        </ul>
        <div className="row">
          <Link
            href="/launch"
            className="btn btn-primary"
          >
            Launch your own
          </Link>
          <Link
            href="/narratives"
            className="btn btn-quiet"
          >
            All stories
          </Link>
        </div>
      </section>
    </article>
  );
}
