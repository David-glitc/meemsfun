import type { ReactNode } from "react";
import { Toy, type ToyName } from "@/components/landing/toy";

const LINES = [
  {
    id: "start",
    title: "Set the deadline.",
    text: "15 minutes or a year. Everyone sees it before they buy.",
  },
  {
    id: "pot",
    title: "Every buy feeds the pot.",
    text: "Sell early and you're out of it. Your share stays behind.",
  },
  { id: "zero", title: "Zero.", text: "Trading stops. No slow bleed, no waiting for a rug." },
  {
    id: "split",
    title: "Survivors split it.",
    text: "Hold more, hold longer, take more. The longest wears the crown.",
  },
] as const;

const HOLDERS: readonly {
  readonly name: ToyName;
  readonly end: string;
  readonly stays: boolean;
}[] = [
  { name: "cat", end: "+$18", stays: true },
  { name: "skull", end: "Sold", stays: false },
  { name: "frog", end: "+$36", stays: true },
  { name: "dog", end: "+$18", stays: true },
  { name: "ghost", end: "Sold", stays: false },
];

/** Scrolling runs a four-hour coin down to zero. The numbers are an example and say so. */
export function ClockScene(): ReactNode {
  return (
    <section
      className="clock-scene"
      data-scene="pin"
      data-phase="3"
      aria-label="How a run works"
    >
      <div className="clock-stage">
        <ol className="clock-lines">
          {LINES.map(({ id, title, text }) => (
            <li key={id}>
              <h2>{title}</h2>
              <p>{text}</p>
            </li>
          ))}
        </ol>

        <div
          className="clock-ring"
          aria-hidden="true"
        >
          <div className="clock-face">
            <Toy
              name="dial"
              className="clock-dial"
              sizes="(min-width: 900px) 40vw, 80vw"
            />
            <svg
              className="clock-hands"
              viewBox="-100 -100 200 200"
              aria-hidden="true"
            >
              <g className="hand-hour">
                <rect
                  x={-3.6}
                  y={-27}
                  width={7.2}
                  height={30}
                  rx={3.6}
                  fill="#0b0b0d"
                />
              </g>
              <g className="hand-minute">
                <rect
                  x={-2.4}
                  y={-40}
                  width={4.8}
                  height={46}
                  rx={2.4}
                  fill="#ff5a36"
                />
              </g>
              <circle
                r={4.8}
                fill="#0b0b0d"
              />
            </svg>
          </div>
          {HOLDERS.map(({ name, end, stays }) => (
            <div
              key={name}
              className="holder"
              data-name={name}
              data-stays={stays}
            >
              <Toy
                name={name}
                sizes="(min-width: 900px) 18vw, 32vw"
              />
              {name === "frog" && (
                <Toy
                  name="crown"
                  className="holder-crown"
                  sizes="12vw"
                />
              )}
              <span className="holder-end num">{end}</span>
            </div>
          ))}
        </div>

        <div
          className="clock-read num"
          aria-hidden="true"
        >
          <span
            className="clock-left"
            data-countdown
          >
            00:00:00
          </span>
          <span className="clock-pot">
            <span>
              Pot $<b data-pot>72</b>
            </span>
            <small>Example run</small>
          </span>
        </div>
      </div>
    </section>
  );
}
