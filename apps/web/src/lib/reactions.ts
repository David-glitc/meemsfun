/**
 * The moving reactions people can post under a coin. They are our own drawings, animated in CSS, so
 * there is nothing to license and nothing loads from another site. The server accepts only these ids.
 */
export const REACTIONS = [
  { id: "gm", art: "frog", word: "gm", motion: "bob" },
  { id: "lfg", art: "bull", word: "LFG", motion: "bounce" },
  { id: "ngmi", art: "bear", word: "ngmi", motion: "shake" },
  { id: "wen", art: "cat", word: "wen", motion: "tilt" },
  { id: "green", art: "candle", word: "green candle", motion: "pulse" },
  { id: "bag", art: "coin", word: "bag secured", motion: "spin" },
  { id: "moon", art: "moon", word: "moon", motion: "float" },
  { id: "early", art: "egg", word: "early", motion: "wobble" },
  { id: "ticking", art: "hourglass", word: "tick tock", motion: "flip" },
  { id: "rugged", art: "ghost", word: "rugged?", motion: "float" },
  { id: "rip", art: "grave", word: "RIP", motion: "sink" },
  { id: "toast", art: "toast", word: "toast", motion: "wobble" },
] as const;

export type Reaction = (typeof REACTIONS)[number];
export type ReactionId = Reaction["id"];

export function findReaction(id: string | null | undefined): Reaction | null {
  return REACTIONS.find((reaction) => reaction.id === id) ?? null;
}
