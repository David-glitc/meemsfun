import type { ReactNode } from "react";

type Tone = "acid" | "bright" | "deep" | "pale";

type Piece = {
  readonly left: number;
  readonly delay: number;
  readonly duration: number;
  readonly width: number;
  readonly height: number;
  readonly tone: Tone;
};

const TONES: readonly Tone[] = ["acid", "bright", "deep", "pale"];

/** A fixed, deterministic scatter so every launch gets the same crisp one-shot burst. */
const PIECES: readonly Piece[] = Array.from({ length: 32 }, (_, index) => ({
  left: (index * 37 + 5) % 100,
  delay: (index * 53) % 280,
  duration: 1_450 + ((index * 83) % 700),
  width: 6 + ((index * 11) % 5),
  height: 12 + ((index * 17) % 12),
  tone: TONES[index % TONES.length] ?? "acid",
}));

/** One acid-green confetti fall when a launch is confirmed. Decorative and gone after a couple seconds. */
export function LaunchConfetti(): ReactNode {
  return (
    <div
      className="launch-confetti"
      aria-hidden="true"
    >
      {PIECES.map((piece) => (
        <span
          key={piece.left}
          className="launch-confetti-piece"
          data-tone={piece.tone}
          style={{
            left: `${piece.left}%`,
            width: piece.width,
            height: piece.height,
            animationDelay: `${piece.delay}ms`,
            animationDuration: `${piece.duration}ms`,
          }}
        />
      ))}
    </div>
  );
}
