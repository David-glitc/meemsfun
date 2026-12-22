/**
 * Editorial narrative library. Coins listed here are story concepts, not deployed tokens, so they
 * carry no price, volume or holder figures.
 */
export type ConceptCoin = {
  readonly ticker: string;
  readonly name: string;
  readonly pitch: string;
  readonly art: string;
};

export type Narrative = {
  readonly slug: string;
  readonly title: string;
  readonly hook: string;
  readonly art: string;
  readonly lifespan: string;
  readonly lore: readonly string[];
  readonly acts: readonly { readonly name: string; readonly text: string }[];
  readonly breaks: string;
  readonly coins: readonly ConceptCoin[];
};

export const NARRATIVES: readonly Narrative[] = [
  {
    slug: "night-shift",
    title: "The Night Shift",
    hook: "Frogs who should have gone to bed four candles ago.",
    art: "frog",
    lifespan: "4 hours, after midnight",
    lore: [
      "It is 3:42 AM. The coffee is cold and the frog has not blinked since the last green candle. He told everyone he was just checking one thing.",
      "Night Shift coins belong to whoever is still awake. They open when one half of the world logs off and close before the other half finds its slippers.",
    ],
    acts: [
      {
        name: "Can't sleep",
        text: "A quiet chart and eleven people in the chat, all pretending this is normal.",
      },
      {
        name: "Second wind",
        text: "Another time zone wakes up, sees the frog, and feels understood.",
      },
      {
        name: "Sunrise",
        text: "The sky goes grey. The night crew starts selling to the breakfast crew.",
      },
      {
        name: "Bedtime",
        text: "The clock hits zero. The frog finally lies down, and he is not getting up.",
      },
    ],
    breaks:
      "It stops being funny in daylight. A Night Shift coin that outlives breakfast is just a frog.",
    coins: [
      { ticker: "342AM", name: "3:42 AM", pitch: "One frog, one candle, no plan.", art: "frog" },
      {
        ticker: "SNOOZE",
        name: "Nine More Minutes",
        pitch: "The moon that keeps hitting snooze.",
        art: "moon",
      },
      {
        ticker: "TOAST",
        name: "Accidental Breakfast",
        pitch: "Put in at 2. Remembered at 6.",
        art: "toast",
      },
    ],
  },
  {
    slug: "last-wick",
    title: "Last Wick Standing",
    hook: "A cat, a candle, and a very short amount of wax.",
    art: "cat",
    lifespan: "15 minutes",
    lore: [
      "The cat has sat beside this candle since it was lit. It is not worried. It has, by its own count, several lives left. The candle has one.",
      "Everyone can see exactly how much wax remains, which is what makes it unbearable. Nobody is guessing when it ends. They are guessing who blinks.",
    ],
    acts: [
      { name: "Lit", text: "A tall candle and a smug cat. Plenty of time, everyone agrees." },
      { name: "Dripping", text: "Halfway down. People stop joking and start doing sums." },
      { name: "Stub", text: "The flame leans. Every message in the chat is a number." },
      { name: "Smoke", text: "It goes out. The cat stretches and walks to the next candle." },
    ],
    breaks: "Thin liquidity. In a fifteen-minute run, the exit can be narrower than the cat.",
    coins: [
      { ticker: "WICK", name: "Last Wick", pitch: "She is watching the wax. Are you?", art: "cat" },
      {
        ticker: "WAX",
        name: "Structural Wax",
        pitch: "The candle's side of the story.",
        art: "candle",
      },
      {
        ticker: "SAND",
        name: "Other Timer",
        pitch: "An hourglass with professional jealousy.",
        art: "hourglass",
      },
    ],
  },
  {
    slug: "save-to-a-drive",
    title: "Save to A:",
    hook: "Everything you loved fits on 1.44 megabytes.",
    art: "floppy",
    lifespan: "7 days",
    lore: [
      "Before the cloud there was a drawer. In it lived forty floppy disks, one of them important and none of them labelled.",
      "These coins are for anyone who blew into a cartridge, waited out a dial tone, or kept a pet alive on a keychain through an entire maths lesson. They were always going to stop working. That is why they are precious.",
    ],
    acts: [
      {
        name: "Found it",
        text: "Someone posts a photo of the drawer. Forty people had the same drawer.",
      },
      {
        name: "It still works",
        text: "The disk spins up. The whole timeline is eleven years old again.",
      },
      { name: "Read error", text: "Grinding noises. Everyone wants one more look." },
      {
        name: "Abort, retry, fail",
        text: "The week ends. It goes back in the drawer, labelled this time.",
      },
    ],
    breaks: "Nostalgia is generational. If nobody in the chat had the drawer, there is no bid.",
    coins: [
      {
        ticker: "DISK1",
        name: "Disk 1 of 14",
        pitch: "The other thirteen are at your cousin's.",
        art: "floppy",
      },
      {
        ticker: "CRT",
        name: "Warm Static",
        pitch: "Put your hand on the screen. You remember.",
        art: "crt",
      },
      {
        ticker: "EGG",
        name: "Pocket Egg",
        pitch: "Please feed it. It has been beeping.",
        art: "egg",
      },
    ],
  },
  {
    slug: "desk-bears",
    title: "Desk Bears",
    hook: "Office animals with opinions about the opening bell.",
    art: "bear",
    lifespan: "24 hours, bell to bell",
    lore: [
      "The bear bought the tie for an interview in 2008 and has worn it every day since. He does not work here. Nobody has asked.",
      "Desk Bears are memes about the stock market for people who find the stock market funnier than it finds itself. Each one lives for a single session and dies at the bell.",
    ],
    acts: [
      {
        name: "Pre-market",
        text: "The bear arrives early, sits down, and says nothing ominous yet.",
      },
      { name: "Opening bell", text: "A headline lands. The bear already has a chart for it." },
      { name: "Long lunch", text: "Volume wanders off. The bear eats somebody else's yoghurt." },
      { name: "Closing bell", text: "Badge in, badge out. Trading ends and so does the bear." },
    ],
    breaks: "The news moves on by lunch. These are jokes about equity, and they are not equity.",
    coins: [
      {
        ticker: "TIE",
        name: "Interview Tie",
        pitch: "Dress for the bear market you want.",
        art: "bear",
      },
      {
        ticker: "CROWN",
        name: "Paper Crown Bull",
        pitch: "King of a very small chart.",
        art: "bull",
      },
      { ticker: "PETTY", name: "Petty Cash", pitch: "One coin. Three signatures.", art: "coin" },
    ],
  },
  {
    slug: "haunted-pools",
    title: "Haunted Pools",
    hook: "The coin is dead. The group chat is not.",
    art: "ghost",
    lifespan: "24 hours, always a sequel",
    lore: [
      "Every graveyard has regulars. Someone leaves flowers, someone leaves a chart, and someone insists they heard it move.",
      "A Haunted coin is launched in memory of one that died. New coin, same group chat, a new clock. Everyone acts surprised.",
    ],
    acts: [
      { name: "Creak", text: "A new post in a chat that has been silent for a month." },
      { name: "Seance", text: "Old holders return to see who else came back." },
      { name: "Boo", text: "People who missed the first coin buy into the second one loudly." },
      { name: "Rest", text: "Zero again. Same plot, slightly nicer headstone." },
    ],
    breaks: "Nobody visits. A grave with no visitors is just a grave.",
    coins: [
      {
        ticker: "BOO2",
        name: "Boo, Again",
        pitch: "Contractually obliged to haunt.",
        art: "ghost",
      },
      { ticker: "PLOT", name: "Family Plot", pitch: "Room for one more.", art: "grave" },
    ],
  },
  {
    slug: "tired-space",
    title: "Space, but Tired",
    hook: "Everyone went to the moon. The moon would like a nap.",
    art: "moon",
    lifespan: "24 hours, one full orbit",
    lore: [
      "The moon has been a price target for over a decade and has never once been asked how it feels about that. It feels tired.",
      "Space, but Tired is what is left of the rocket era once the rockets go home: slower jokes, longer orbits, better pyjamas.",
    ],
    acts: [
      { name: "Moonrise", text: "It comes up slowly, wearing the hat." },
      { name: "Full", text: "For a few hours the whole chat is bathed in a flattering light." },
      { name: "Waning", text: "A slice goes missing, then another. Nobody mentions it." },
      { name: "New moon", text: "Dark. It was never going to stay up there all day." },
    ],
    breaks: "Slow burns need patient people. One impatient wallet can end the mood.",
    coins: [
      { ticker: "NAP", name: "Orbital Nap", pitch: "Do not disturb until perigee.", art: "moon" },
      {
        ticker: "GLOW",
        name: "Night Light",
        pitch: "For coins that are scared of the dark.",
        art: "candle",
      },
    ],
  },
];

export function getNarrative(slug: string): Narrative | undefined {
  return NARRATIVES.find((n) => n.slug === slug);
}

export type SampleGrave = {
  readonly ticker: string;
  readonly art: string;
  readonly epitaph: string;
  readonly cause: string;
};

/** Illustrative headstones. Rendered under an explicit "sample" label, never as real markets. */
export const SAMPLE_GRAVES: readonly SampleGrave[] = [
  {
    ticker: "TOAST",
    art: "toast",
    epitaph: "He was only in there for a minute.",
    cause: "Left in",
  },
  {
    ticker: "DISK1",
    art: "floppy",
    epitaph: "Survived by disks 2 through 14.",
    cause: "Read error",
  },
  { ticker: "SNOOZE", art: "moon", epitaph: "Nine more minutes, forever.", cause: "Overslept" },
  { ticker: "WICK", art: "cat", epitaph: "Eight lives remaining.", cause: "Ran out of wax" },
  { ticker: "TIE", art: "bear", epitaph: "He never did work here.", cause: "Closing bell" },
];
