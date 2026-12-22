import Link from "next/link";
import type { ReactNode } from "react";
import { Toy } from "@/components/landing/toy";

/** Made-up posts that fly together and come out as a coin. */
export function Remix(): ReactNode {
  return (
    <section
      className="remix"
      data-scene="pin"
      aria-labelledby="remix-title"
    >
      <div className="remix-stage">
        <h2
          id="remix-title"
          className="remix-title"
        >
          If it made you laugh, <em>it&apos;s a coin.</em>
        </h2>
        <div
          className="remix-pile"
          aria-hidden="true"
        >
          <figure
            className="scrap"
            data-n="1"
          >
            <figcaption>my cat watching me buy the top</figcaption>
            <Toy
              name="cat"
              sizes="300px"
            />
          </figure>
          <blockquote
            className="scrap"
            data-n="2"
          >
            me: one trade then bed
            <br />
            also me, 4:52am:
          </blockquote>
          <figure
            className="scrap"
            data-n="3"
          >
            <Toy
              name="dog"
              sizes="300px"
            />
            <b>GIF</b>
          </figure>
          <blockquote
            className="scrap"
            data-n="4"
          >
            gm
          </blockquote>
          <figure
            className="scrap"
            data-n="5"
          >
            <Toy
              name="ghost"
              sizes="300px"
            />
            <figcaption>my savings after one tweet</figcaption>
          </figure>
        </div>
        <div className="remix-coin">
          <Toy
            name="coin"
            sizes="(min-width: 900px) 34vw, 70vw"
          />
          <div className="remix-tag num">
            <strong>$ONETRADE</strong>
            <span>04:00:00</span>
          </div>
        </div>
        <div className="remix-do">
          <p>Paste the post. Name it. Set the deadline. It&apos;s live in a minute.</p>
          <Link
            href="/launch"
            className="btn btn-primary btn-big"
          >
            Launch yours
          </Link>
        </div>
      </div>
    </section>
  );
}
