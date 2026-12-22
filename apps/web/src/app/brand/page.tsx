import type { Metadata } from "next";
import type { ReactNode } from "react";
import { MeemAddressFact, MeemAddressNote } from "@/components/meem-token";

export const metadata: Metadata = {
  title: "Brand",
  description: "MEEMS logos, colours, posts and banners to download, and the facts about $MEEMS.",
};

type File = {
  readonly name: string;
  readonly use: string;
  readonly show: string;
  readonly on: "dark" | "light";
  readonly files: readonly { readonly label: string; readonly href: string }[];
};

const LOGOS: readonly File[] = [
  {
    name: "Logo, for dark",
    use: "The first choice. Leave the height of one letter around it.",
    show: "/assets/art/logo.svg",
    on: "dark",
    files: [
      { label: "SVG", href: "/assets/art/logo.svg" },
      { label: "PNG", href: "/brand/meems-logo-dark.png" },
    ],
  },
  {
    name: "Logo, for light",
    use: "On paper, white slides and light websites.",
    show: "/assets/art/logo-on-light.svg",
    on: "light",
    files: [
      { label: "SVG", href: "/assets/art/logo-on-light.svg" },
      { label: "PNG", href: "/brand/meems-logo-light.png" },
    ],
  },
  {
    name: "Mark",
    use: "Profile pictures, favicons and anywhere under 100 pixels wide.",
    show: "/assets/art/emblem.svg",
    on: "dark",
    files: [
      { label: "SVG", href: "/assets/art/emblem.svg" },
      { label: "PNG", href: "/brand/meems-profile.png" },
    ],
  },
];

const POSTS = [
  { name: "X banner", size: "1500 x 500", href: "/brand/meems-banner.png" },
  { name: "Post", size: "1600 x 900", href: "/brand/meems-post.png" },
  { name: "Square", size: "1080 x 1080", href: "/brand/meems-square.png" },
  { name: "Story", size: "1080 x 1920", href: "/brand/meems-story.png" },
] as const;

const COLOURS = [
  { name: "Electric", hex: "#B6FF00", use: "The main action, and buys" },
  { name: "Night", hex: "#060607", use: "The background" },
  { name: "Paper", hex: "#F4F4F0", use: "Words on night" },
  { name: "Red", hex: "#FF4D5E", use: "Sells and falling prices" },
  { name: "Ember", hex: "#FF5A36", use: "Time is nearly up" },
] as const;

const FACTS = [
  ["Ticker", "$MEEMS"],
  ["Network", "Solana"],
  ["What it is for", "Use inside MEEMS. Staking is planned, with no rewards set."],
] as const;

export default function Page(): ReactNode {
  return (
    <div className="page brand-page">
      <header>
        <h1>Use these.</h1>
        <p>Logos, colours and ready-made posts. Free to use when you talk about MEEMS.</p>
      </header>

      <section aria-labelledby="logos-title">
        <h2 id="logos-title">Logo</h2>
        <ul className="brand-logos">
          {LOGOS.map(({ name, use, show, on, files }) => (
            <li key={name}>
              <div data-on={on}>
                {/* biome-ignore lint/performance/noImgElement: a static export serves files as they are */}
                <img
                  src={show}
                  alt={`MEEMS ${name.toLowerCase()}`}
                />
              </div>
              <h3>{name}</h3>
              <p className="quiet">{use}</p>
              <p className="brand-files">
                {files.map(({ label, href }) => (
                  <a
                    key={href}
                    href={href}
                    download
                    className="btn btn-small"
                  >
                    {label}
                  </a>
                ))}
              </p>
            </li>
          ))}
        </ul>
        <p className="quiet">
          Don&apos;t recolour it, stretch it, tilt it, outline it or add a glow. Write the name as
          MEEMS and the coins as meemcoins.
        </p>
      </section>

      <section aria-labelledby="posts-title">
        <h2 id="posts-title">Ready to post</h2>
        <ul className="brand-posts">
          {POSTS.map(({ name, size, href }) => (
            <li key={name}>
              {/* biome-ignore lint/performance/noImgElement: a static export serves files as they are */}
              <img
                src={href}
                alt={`MEEMS ${name.toLowerCase()}: hold to zero, split the pot`}
                loading="lazy"
              />
              <div>
                <span>
                  <strong>{name}</strong>
                  <span className="quiet num">{size}</span>
                </span>
                <a
                  href={href}
                  download
                  className="btn btn-small"
                  aria-label={`Download the ${name.toLowerCase()}`}
                >
                  PNG
                </a>
              </div>
            </li>
          ))}
        </ul>
        <p className="quiet">
          Every coin also makes its own share card, with its logo and price. Open a coin and press
          Share. Your profit and loss cards are on your page.
        </p>
      </section>

      <section aria-labelledby="colours-title">
        <h2 id="colours-title">Colour and type</h2>
        <ul className="brand-colours">
          {COLOURS.map(({ name, hex, use }) => (
            <li key={hex}>
              <span style={{ background: hex }} />
              <strong>{name}</strong>
              <code>{hex}</code>
              <span className="quiet">{use}</span>
            </li>
          ))}
        </ul>
        <p>
          Everything is set in{" "}
          <a
            href="https://fonts.google.com/specimen/Onest"
            target="_blank"
            rel="noreferrer"
            className="inline-link"
          >
            Onest
          </a>
          . Headlines are extra bold and set tight.
        </p>
      </section>

      <section aria-labelledby="token-title">
        <h2 id="token-title">$MEEMS</h2>
        <dl className="brand-facts">
          {FACTS.map(([what, is]) => (
            <div key={what}>
              <dt>{what}</dt>
              <dd>{is}</dd>
            </div>
          ))}
          <MeemAddressFact />
        </dl>
        <MeemAddressNote />
      </section>
    </div>
  );
}
