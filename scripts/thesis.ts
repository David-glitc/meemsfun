/**
 * Brute-force test of the MEEMS thesis: does an ending with a pot beat an endless coin?
 * bun scripts/thesis.ts [markets per case]
 *
 * Nobody here is assumed to hold because we would like them to. Near the end everybody who is
 * paying attention compares what selling pays now with what staying should pay, and takes the
 * bigger one. Results and their limits are in docs/13-thesis-test.md.
 */
import {
  BUY_FEE_BPS,
  buyFeeSplit,
  CURVE_FEE_BPS,
  splitBuyFee,
} from "../packages/protocol/src/launchpad.ts";
import { allocateSurvivalReserve } from "../packages/protocol/src/reward-math.ts";

const say = (line: string): void => void process.stdout.write(`${line}\n`);
const MARKETS = Number(process.argv[2] ?? 2_000);
const STEPS = 60;
const SOL = 1e9;
const CURVE_FEE = Number(CURVE_FEE_BPS) / 10_000;
const BUY_FEE = Number(BUY_FEE_BPS) / 10_000;

function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

type Case = {
  readonly name: string;
  /** No clock and no pot: the ordinary meemcoin, measured at the same moment. */
  readonly clock: boolean;
  readonly creatorShareBps: number;
  /** What a token is still worth after zero, where MEEMS no longer trades it. 1 is "full price". */
  readonly residual: number;
  /** Share of MEEMS' own cut that goes back into living pots. */
  readonly carry: number;
  /** How many times the money in a coin turns over. */
  readonly churn: number;
  /** Part of a sale in the last quarter that goes to the pot. */
  readonly lateFee: number;
  /** At zero the SOL behind the coin is shared out with the pot, instead of staying locked. */
  readonly release: boolean;
  /** Share of people who are here to flip, and share who watch the clock. */
  readonly flippers: number;
  readonly watching: number;
};

type Person = {
  tokens: number;
  spent: number;
  got: number;
  held: number;
  flips: boolean;
  target: number;
  awake: boolean;
};

type Outcome = {
  readonly potSol: number;
  readonly exitSol: number;
  readonly stayedShare: number;
  readonly winners: number;
  readonly people: number;
  readonly stayers: number;
  readonly stayersGlad: number;
  readonly meemsSol: number;
  readonly volumeSol: number;
  readonly leak: boolean;
};

function market(c: Case, rand: () => number, seedPot: number): Outcome {
  const normal = (): number =>
    Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  // A constant-product curve that starts as if 30 SOL were in it, like the launches we build.
  let sol = 30;
  let tokens = 1_073_000_000;
  const k = sol * tokens;
  const sale = (n: number): number => (sol - k / (tokens + n)) * (1 - CURVE_FEE);
  let pot = seedPot;
  let potLamports = BigInt(Math.round(seedPot * SOL));
  let meems = 0;
  let volume = 0;
  const people: Person[] = [];
  const split = buyFeeSplit(c.creatorShareBps);

  const buy = (p: Person, spend: number): void => {
    const gross = spend / (1 + BUY_FEE);
    const fee = splitBuyFee(BigInt(Math.round(spend * SOL)), c.creatorShareBps);
    if (c.clock) {
      potLamports += (fee.fee * split.survivalBps) / 10_000n;
      pot = Number(potLamports) / SOL;
      meems +=
        (Number(fee.fee) / SOL) * (1 - Number(split.survivalBps + split.creatorBps) / 10_000);
    }
    const into = (c.clock ? gross : spend) * (1 - CURVE_FEE);
    const got = tokens - k / (sol + into);
    sol += into;
    tokens -= got;
    p.tokens += got;
    p.spent += spend;
    volume += spend;
  };
  const sell = (p: Person, late: boolean): void => {
    const gross = sale(p.tokens);
    const toPot = late ? gross * c.lateFee : 0;
    const out = gross - toPot;
    potLamports += BigInt(Math.round(toPot * SOL));
    pot = Number(potLamports) / SOL;
    sol = k / (tokens + p.tokens);
    tokens += p.tokens;
    p.tokens = 0;
    p.got += out;
    p.held = 0;
    volume += out;
  };

  const crowd = Math.min(1_200, Math.max(6, Math.round(Math.exp(3.4 + 1.3 * normal()))));
  const fade = 0.08 + 0.5 * rand();
  const arrivals = Array.from({ length: STEPS }, (_, s) => Math.exp(-s / (STEPS * fade)));
  const total = arrivals.reduce((a, b) => a + b, 0);

  for (let s = 0; s < STEPS; s += 1) {
    const left = 1 - s / STEPS;
    const expected = (crowd * (arrivals[s] ?? 0)) / total;
    const newcomers = Math.floor(expected) + (rand() < expected % 1 ? 1 : 0);
    for (let n = 0; n < newcomers; n += 1) {
      const p: Person = {
        tokens: 0,
        spent: 0,
        got: 0,
        held: 0,
        flips: rand() < c.flippers,
        target: 1.15 + Math.exp(normal() * 0.8),
        awake: rand() < c.watching,
      };
      people.push(p);
      buy(p, Math.min(8, Math.exp(-1.9 + normal())));
    }
    // The same money going round again: people who sold come back while there is time.
    for (const p of people) {
      if (p.tokens === 0 && left > 0.1 && rand() < c.churn / STEPS) {
        buy(p, Math.max(0.02, p.got * 0.5));
      }
    }
    // Sellers act in a random order, as they would.
    const order = people.filter((p) => p.tokens > 0).sort(() => rand() - 0.5);
    let weight = order.reduce((sum, p) => sum + p.tokens * (p.held + (STEPS - s)), 0);
    for (const p of order) {
      const now = sale(p.tokens);
      const basis = p.spent - p.got;
      const bored = rand() < (p.flips ? 0.05 : 0.008);
      const took = p.flips && (now > basis * p.target || now < basis * 0.45);
      let leaves = took || bored;
      if (c.clock && left < 0.25 && p.awake) {
        // Their guess is noisy, but it is a guess about money, not loyalty.
        const mine = p.tokens * (p.held + (STEPS - s));
        const shared = pot + (c.release ? sale(order.reduce((sum, o) => sum + o.tokens, 0)) : 0);
        const stay = (shared * mine) / Math.max(weight, mine) + c.residual * now;
        leaves = stay * Math.exp(normal() * 0.35) < now * (1 - c.lateFee);
      }
      if (leaves) {
        weight -= p.tokens * (p.held + (STEPS - s));
        sell(p, c.clock && left < 0.25);
      } else {
        p.held += 1;
      }
    }
  }

  const stayers = people.filter((p) => p.tokens > 0);
  const held = stayers.reduce((sum, p) => sum + p.tokens, 0);
  const exit = held > 0 ? sale(held) : 0;
  if (c.release) {
    potLamports += BigInt(Math.round(exit * SOL));
    pot = Number(potLamports) / SOL;
  }
  const paid = allocateSurvivalReserve(
    potLamports,
    new Map(
      stayers.map((p, i) => [
        String(i),
        BigInt(Math.floor(p.tokens)) * BigInt(Math.max(1, p.held)),
      ]),
    ),
    "nobody",
  );
  const sum = [...paid.owedByWallet.values()].reduce((a, b) => a + b, 0n);
  let glad = 0;
  stayers.forEach((p, i) => {
    const share = held > 0 ? (exit * p.tokens) / held : 0;
    const reward = c.clock ? Number(paid.owedByWallet.get(String(i)) ?? 0n) / SOL : 0;
    const kept = c.clock ? c.residual * share : share;
    p.got += reward + kept;
    glad += reward + kept > share ? 1 : 0;
  });
  return {
    potSol: pot,
    exitSol: exit,
    stayedShare: held / Math.max(1, 1_073_000_000 - tokens + 0.0001),
    winners: people.filter((p) => p.got > p.spent).length,
    people: people.length,
    stayers: stayers.length,
    stayersGlad: glad,
    meemsSol: meems,
    volumeSol: volume,
    leak: sum + paid.dustToTreasury !== potLamports || sum > potLamports,
  };
}

const median = (values: readonly number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const pct = (value: number): string => `${(value * 100).toFixed(1)}%`;

function run(c: Case): void {
  const rand = random(20_261_217);
  const out: Outcome[] = [];
  let bank = 0;
  for (let i = 0; i < MARKETS; i += 1) {
    // Each coin that ends leaves something for the next one, so this is a wheel, not a subsidy.
    const seed = c.carry > 0 ? bank : 0;
    bank = 0;
    const o = market(c, rand, seed);
    bank = o.meemsSol * c.carry + (o.stayers === 0 ? o.potSol : 0);
    out.push(o);
  }
  const sum = (f: (o: Outcome) => number): number => out.reduce((a, o) => a + f(o), 0);
  const people = sum((o) => o.people);
  say(
    [
      c.name.padEnd(50),
      pct(sum((o) => o.winners) / people).padStart(8),
      pct(sum((o) => o.stayers) / people).padStart(8),
      pct(median(out.filter((o) => o.exitSol > 0.01).map((o) => o.potSol / o.exitSol))).padStart(
        10,
      ),
      pct(
        sum((o) => o.stayersGlad) /
          Math.max(
            1,
            sum((o) => o.stayers),
          ),
      ).padStart(8),
      pct((sum((o) => o.meemsSol) * (1 - c.carry)) / sum((o) => o.volumeSol)).padStart(8),
      (sum((o) => o.volumeSol) / MARKETS).toFixed(0).padStart(8),
      out.some((o) => o.leak) ? "  LEAK" : "  ok",
    ].join(""),
  );
}

say(`${MARKETS.toLocaleString("en-US")} coins per row\n`);
say(
  `${"".padEnd(50)}${"made $".padStart(8)}${"stayed".padStart(8)}${"pot/exit".padStart(10)}${"glad".padStart(8)}${"MEEMS".padStart(8)}${"vol SOL".padStart(8)}  books`,
);
const base: Case = {
  name: "",
  clock: true,
  creatorShareBps: 2_000,
  residual: 0,
  carry: 0,
  churn: 2,
  lateFee: 0,
  release: false,
  flippers: 0.65,
  watching: 0.8,
};
const cases: readonly Case[] = [
  { ...base, name: "Endless coin, no pot (control)", clock: false },
  { ...base, name: "Today: 50/50 split, worthless after zero" },
  { ...base, name: "Today, keeps 30% of its value after zero", residual: 0.3 },
  { ...base, name: "Today, keeps 80% of its value after zero", residual: 0.8 },
  { ...base, name: "All 40% to the pot", creatorShareBps: 0 },
  { ...base, name: "All to the pot, keeps 80%", creatorShareBps: 0, residual: 0.8 },
  { ...base, name: "Graves feed the next pot: 25% of our cut", carry: 0.25 },
  { ...base, name: "Graves feed the next pot: 50% of our cut", carry: 0.5 },
  { ...base, name: "Graves 25%, keeps 80%", carry: 0.25, residual: 0.8 },
  { ...base, name: "Selling in the last quarter pays 10% to the pot", lateFee: 0.1 },
  { ...base, name: "Selling late pays 25% to the pot", lateFee: 0.25 },
  {
    ...base,
    name: "Late 10%, all to pot, graves 25%",
    lateFee: 0.1,
    creatorShareBps: 0,
    carry: 0.25,
  },
  { ...base, name: "The SOL behind it is shared out at zero", release: true },
  { ...base, name: "Busy coin, money turns 10x", churn: 10 },
  {
    ...base,
    name: "Busy coin, all to pot, graves 25%",
    churn: 10,
    creatorShareBps: 0,
    carry: 0.25,
  },
];
for (const c of cases) {
  run(c);
}

say("\nDoes the answer depend on the crowd we made up?");
for (const flippers of [0.3, 0.85]) {
  for (const watching of [0.4, 1]) {
    const who = `${flippers * 100}% flippers, ${watching * 100}% watching`;
    run({ ...base, name: `  Today: ${who}`, flippers, watching });
    run({ ...base, name: `  Late 10%: ${who}`, flippers, watching, lateFee: 0.1 });
  }
}

say("\nCan somebody cheat the pot? Buy with their own money, be the only survivor, take it all:");
for (const creatorShareBps of [0, 2_000, 4_000]) {
  const spend = 100n * 1_000_000_000n;
  const fee = splitBuyFee(spend, creatorShareBps);
  // Worst case for us: they are the creator and the only survivor, so they get both parts back.
  const back = (fee.fee * 4_000n) / 10_000n;
  const lost = fee.fee - back;
  say(
    `  creator takes ${creatorShareBps / 40}%: 100 SOL of fake buys costs ${(Number(fee.fee) / SOL).toFixed(2)}, returns ${(Number(back) / SOL).toFixed(2)}, loses ${(Number(lost) / SOL).toFixed(2)} SOL plus exchange fees`,
  );
}
