/**
 * The real app on sample data, for recording demos: `bun apps/web/demo/server.ts`, then localhost:8877.
 * Launches and trades run the programs deployed on mainnet inside an in-process copy of Solana.
 * Every key is made in memory. Nothing is sent to a real network.
 */

import { createHash } from "node:crypto";
import type { CurveTier } from "@meems/protocol/launchpad";
import { deriveDbcPoolAddress } from "@meteora-ag/dynamic-bonding-curve-sdk";
import {
  Keypair,
  PublicKey,
  type TransactionInstruction,
  VersionedTransaction,
} from "@solana/web3.js";
import { KNOWN_TOKENS } from "../src/lib/known-tokens.ts";
import { WSOL_MINT } from "../src/lib/solana/curve.ts";
import { createConfigInstructions, launchInstructions } from "../src/lib/solana/launch.ts";
import { LocalChain } from "../src/lib/solana/proof/local-chain.ts";
import { sendInstructions } from "../src/lib/solana/send.ts";
import { createTreasury, treasuryAddresses } from "../src/lib/solana/treasury.ts";
import { FEED, HOME, TARGET_POST } from "./scenes.ts";

const WEB = new URL("../", import.meta.url).pathname;
const PORT = Number(process.env["PORT"] ?? 8877);
const SOL_USD = 200;
const now = (): number => Math.floor(Date.now() / 1_000);
const say = (words: string): void => void process.stdout.write(`${words}\n`);
const sol = (usd: number): string => String(Math.round((usd / SOL_USD) * 1e9));

/* ---------- Pictures ---------- */
const media = new Map<string, Blob>();
function keep(blob: Blob, seed: string): string {
  const id = createHash("sha256").update(seed).digest("hex");
  media.set(id, blob);
  return `/api/media/${id}`;
}
const art = (file: string): string => keep(Bun.file(`${WEB}public/assets/${file}`), file);

/* ---------- The pretend chain ---------- */
const chain = new LocalChain("https://api.mainnet-beta.solana.com");
const signer = (key: Keypair) => ({
  address: key.publicKey.toBase58(),
  signTransaction: async (bytes: Uint8Array) => {
    const transaction = VersionedTransaction.deserialize(bytes);
    transaction.sign([key]);
    return transaction.serialize();
  },
});
async function again<T>(what: string, work: () => Promise<T>): Promise<T> {
  for (let go = 1; ; go += 1) {
    try {
      const result = await work();
      say(`ok ${what}`);
      return result;
    } catch (error) {
      say(`retry ${what}: ${String(error).slice(0, 160)}`);
      if (go === 12) {
        throw error;
      }
      await Bun.sleep(2_500);
    }
  }
}
const me = Keypair.generate();
const operator = Keypair.generate();
const friend = Keypair.generate();
chain.fund(me.publicKey, 4.2);
chain.fund(operator.publicKey, 500);
chain.fund(friend.publicKey, 500);
const send = (
  who: Keypair,
  instructions: readonly TransactionInstruction[],
  cosigners: readonly Keypair[] = [],
) =>
  sendInstructions(chain.connection, {
    instructions,
    wallet: signer(who),
    cluster: "mainnet-beta",
    cosigners,
  });

const treasuryKey = Keypair.generate();
const { vault } = treasuryAddresses(treasuryKey.publicKey);
await again("treasury", async () =>
  send(
    operator,
    await createTreasury(chain.connection, {
      createKey: treasuryKey.publicKey,
      payer: operator.publicKey,
      members: [Keypair.generate(), Keypair.generate(), Keypair.generate()].map(
        ({ publicKey }) => publicKey,
      ) as [PublicKey, PublicKey, PublicKey],
    }),
    [treasuryKey],
  ),
);
const configs: Record<CurveTier, Keypair> = {
  QUICK: Keypair.generate(),
  STANDARD: Keypair.generate(),
  HIGH: Keypair.generate(),
};
for (const tier of ["QUICK", "STANDARD", "HIGH"] as const) {
  await again(`${tier} config`, async () =>
    send(
      operator,
      await createConfigInstructions(chain.connection, {
        tier,
        vault,
        config: configs[tier].publicKey,
        payer: operator.publicKey,
      }),
      [configs[tier]],
    ),
  );
}
const poolOf = (mint: string, tier: CurveTier): string =>
  deriveDbcPoolAddress(
    new PublicKey(WSOL_MINT),
    new PublicKey(mint),
    configs[tier].publicKey,
  ).toBase58();

/* ---------- Sample coins ---------- */
type Coin = Record<string, unknown> & {
  mint: string;
  symbol: string;
  name: string;
  run: { number: number; startedAt: number; endsAt: number; potLamports: string };
  alive: boolean;
};
const PEOPLE = ["mira", "dex_dad", "pondlord", "kofi", "lateagain", "junebug", "tofu", "nan"].map(
  (handle) => ({ handle, wallet: Keypair.generate().publicKey.toBase58() }),
);
const person = (i: number) => PEOPLE[i % PEOPLE.length] ?? { handle: "mira", wallet: "" };

function sample(input: {
  symbol: string;
  name: string;
  picture?: string;
  text?: string;
  hours: number;
  left: number;
  pot: number;
  cap: number;
  change: number;
  mint?: string;
  creator?: string;
}): Coin {
  const mint = input.mint ?? Keypair.generate().publicKey.toBase58();
  return {
    mint,
    cluster: "mainnet-beta",
    venue: "MEEMS",
    name: input.name,
    symbol: input.symbol,
    meem: {
      kind: input.picture ? "IMAGE" : "POST",
      mediaUrl: input.picture ?? null,
      sourceUrl: null,
      authorName: input.picture ? null : "Mira",
      authorHandle: input.picture ? null : "mira",
      text: input.text ?? null,
    },
    creator: input.creator ?? person(2).wallet,
    createdAt: now() - input.hours * 3_600 + input.left,
    run: {
      number: 1,
      startedAt: now() - input.hours * 3_600 + input.left,
      endsAt: now() + input.left,
      potLamports: sol(input.pot),
    },
    alive: true,
    king: {
      wallet: person(1).wallet,
      handle: person(1).handle,
      heldSeconds: 7_800,
      shareBps: 1_900,
    },
    tier: "QUICK",
    creatorShareBps: 2_000,
    poolAddress: poolOf(mint, "QUICK"),
    graduated: false,
    curveProgressBps: 3_850,
    priceUsd: (input.cap / 1e9).toFixed(10),
    marketCapUsd: input.cap,
    volume24hUsd: Math.round(input.cap * 1.7),
    change24hPct: input.change,
    stats: null,
    agent: null,
  };
}

const catMint = Keypair.generate();
await again("the cat coin", async () =>
  send(
    friend,
    await launchInstructions(
      chain.connection,
      {
        name: "Last Wick",
        symbol: "WICK",
        metadataUri: `https://meems.fun/api/metadata/${"a".repeat(64)}`,
        tier: "QUICK",
        firstBuyLamports: 1_000_000_000n,
      },
      { config: configs.QUICK.publicKey.toBase58(), treasuryVault: vault.toBase58() },
      catMint.publicKey,
      friend.publicKey,
    ),
    [catMint],
  ),
);
const FROG = art("market-frog-342am.jpg");
const coins: Coin[] = [
  sample({
    symbol: "WICK",
    name: "Last Wick",
    picture: art("market-cat-last-wick.jpg"),
    hours: 4,
    left: 1_460,
    pot: 412,
    cap: 38_400,
    change: 64.2,
    mint: catMint.publicKey.toBase58(),
    creator: friend.publicKey.toBase58(),
  }),
  sample({
    symbol: "MOTION",
    name: "I have a motion",
    text: "my portfolio and my sleep schedule are the same chart",
    hours: 24,
    left: 31_000,
    pot: 268,
    cap: 21_900,
    change: 18.4,
  }),
  sample({
    symbol: "BUST",
    name: "Marble Bull",
    picture: art("market-bull-archive.jpg"),
    hours: 24,
    left: 52_300,
    pot: 903,
    cap: 71_200,
    change: 141,
  }),
  sample({
    symbol: "SOUP",
    name: "Emotional support soup",
    text: "told my therapist about the candles. she bought some",
    hours: 6,
    left: 9_900,
    pot: 57,
    cap: 8_700,
    change: -12.6,
  }),
];
const trades = new Map<string, Record<string, unknown>[]>();
const SIZES = [42, 8, 130, 21, 64, 12, 260, 33, 18, 90, 7, 55, 24, 310, 15, 47, 28, 71];
for (const coin of coins) {
  trades.set(
    coin.mint,
    SIZES.map((usd, i) => ({
      signature: createHash("sha512").update(`${coin.mint}${i}`).digest("hex").slice(0, 88),
      mint: coin.mint,
      symbol: coin.symbol,
      wallet: person(i).wallet,
      handle: person(i).handle,
      side: i % 4 === 1 ? "SELL" : "BUY",
      // Newest first, so the price climbs towards today's with a wobble.
      tokens: String(
        Math.round(
          ((usd * 1e9) /
            (Number(coin["marketCapUsd"]) * (1 - i * 0.034 + Math.sin(i * 2.1) * 0.05))) *
            1e6,
        ),
      ),
      lamports: sol(usd),
      at: now() - i * i * 9 - 14,
      copiedFrom: null,
    })),
  );
}
let pots: Record<string, unknown>[] = [];
const profile = (wallet: string, name: string, handle: string | null, avatar: string | null) => ({
  wallet,
  name,
  handle,
  bio: null,
  avatarUrl: avatar,
  xHandle: null,
  joinedAt: now() - 86_400 * 9,
  followers: 12,
  following: 8,
  coinsCreated: 1,
  runsSurvived: 3,
  longestHoldSeconds: 14_400,
  crowns: 1,
});

/* ---------- The API the pages call ---------- */
const tokenRow = (mint: string, symbol: string, decimals: number, price: string) => ({
  attributes: {
    address: mint,
    symbol,
    name: symbol,
    decimals,
    image_url: KNOWN_TOKENS.find((token) => token.mint === mint)?.icon ?? null,
    price_usd: price,
  },
});
async function api(request: Request, url: URL): Promise<Response> {
  const [, , kind, id, part] = url.pathname.split("/");
  const write = request.method === "POST";
  const body: Record<string, unknown> =
    write && kind !== "media" ? await request.json().catch(() => ({})) : {};
  const coin = coins.find(({ mint }) => mint === id);
  switch (kind) {
    case "config":
      return Response.json({
        cluster: "mainnet-beta",
        treasuryVault: vault.toBase58(),
        dbcConfigs: {
          QUICK: configs.QUICK.publicKey.toBase58(),
          STANDARD: configs.STANDARD.publicKey.toBase58(),
          HIGH: configs.HIGH.publicKey.toBase58(),
        },
        launchesOpen: true,
        externalTradingOpen: false,
        meemMint: null,
      });
    case "rpc": {
      const { id: call, method, params } = body;
      const reply = await (
        chain.connection as unknown as {
          _rpcRequest(method: unknown, params: unknown): Promise<object>;
        }
      )._rpcRequest(method, params);
      return Response.json({ ...reply, id: call });
    }
    case "media": {
      if (write) {
        const blob = await request.blob();
        return Response.json({ url: keep(blob, String(Math.random())) }, { status: 201 });
      }
      const file = id ? media.get(id) : undefined;
      return file ? new Response(file) : new Response(null, { status: 404 });
    }
    case "metadata":
      return Response.json({
        uri: `https://meems.fun/api/metadata/${"b".repeat(64)}`,
      });
    case "meem":
      await Bun.sleep(700);
      if (String(body["url"]) === TARGET_POST) {
        return Response.json({
          meem: {
            kind: "POST",
            mediaUrl: null,
            sourceUrl: TARGET_POST,
            authorName: "Vic the Validator",
            authorHandle: "vicvalidates",
            text: "my validator has better uptime than my sleep schedule",
          },
          author: { avatarUrl: "/assets/avatars/crt.svg", verified: true },
        });
      }
      return Response.json({
        meem: {
          kind: "IMAGE",
          mediaUrl: FROG,
          sourceUrl: body["url"],
          authorName: "Pondlord",
          authorHandle: "pondlord",
          text: "One green candle",
        },
      });
    case "trades": {
      const [mint, side, usd] = last;
      const about = coins.find((c) => c.mint === mint) ?? coins[0];
      if (about) {
        const trade = {
          signature: body["signature"],
          mint: about.mint,
          symbol: about.symbol,
          wallet: me.publicKey.toBase58(),
          handle: "you",
          side,
          tokens: String(Math.round(((usd * 1e9) / Number(about["marketCapUsd"])) * 1e6)),
          lamports: sol(usd),
          at: now(),
          copiedFrom: null,
        };
        trades.get(about.mint)?.unshift(trade);
        about.run.potLamports = String(BigInt(about.run.potLamports) + BigInt(sol(usd * 0.014)));
        return Response.json({ trade });
      }
      return Response.json({}, { status: 404 });
    }
    case "coins": {
      if (write) {
        const made = sample({
          symbol: String(body["symbol"]),
          name: String(body["name"]),
          // The picture the launch uploaded (the drawn card for a text post), or the frog.
          picture:
            typeof body["meem"] === "object" &&
            body["meem"] !== null &&
            typeof (body["meem"] as { mediaUrl?: unknown }).mediaUrl === "string"
              ? String((body["meem"] as { mediaUrl: string }).mediaUrl)
              : FROG,
          hours: 4,
          left: 4 * 3_600,
          pot: 0.6,
          cap: 6_100,
          change: 0,
          mint: String(body["mint"]),
          creator: me.publicKey.toBase58(),
        });
        coins.unshift(made);
        trades.set(made.mint, []);
        return Response.json({ coin: made }, { status: 201 });
      }
      if (!id) {
        return Response.json({ coins: url.searchParams.get("feed") === "DEAD" ? [] : coins });
      }
      if (part === "trades") {
        return Response.json({ trades: trades.get(id) ?? [] });
      }
      if (part === "holders") {
        const holders = PEOPLE.slice(0, 6).map(({ wallet, handle }, i) => ({
          wallet,
          handle,
          heldSeconds: 9_000 - i * 900,
          shareBps: 1_900 - i * 210,
        }));
        return Response.json({ king: holders[0], holders });
      }
      if (part === "comments") {
        return Response.json({
          comments: ["not selling. not sleeping.", "the candle is the roadmap"].map((text, i) => ({
            id: i + 1,
            mint: id,
            wallet: person(i).wallet,
            handle: person(i).handle,
            text,
            at: now() - 300 - i * 500,
          })),
        });
      }
      return coin ? Response.json({ coin }) : Response.json({ error: "No" }, { status: 404 });
    }
    case "profiles": {
      const mine = id === me.publicKey.toBase58();
      if (part === "earnings") {
        return Response.json({ earnings: { coins: [], pots } });
      }
      if (part) {
        const list = part === "holdings" ? "holdings" : part === "trades" ? "trades" : "coins";
        return Response.json({ [list]: [], joined: true });
      }
      const who = PEOPLE.find(({ wallet }) => wallet === id);
      return Response.json({
        profile: mine
          ? profile(id ?? "", "You", "you", "/assets/avatars/frog.svg")
          : profile(id ?? "", who?.handle ?? "friend", who?.handle ?? null, null),
      });
    }
    case "whitelist":
      return Response.json({ count: 0 });
    case "activity":
      return Response.json({ trades: [...trades.values()].flat().slice(0, 20) });
    case "leaderboard":
      return Response.json({ standings: [] });
    default:
      if (kind !== "events") {
        say(`unanswered ${request.method} ${url.pathname}`);
      }
      return Response.json({});
  }
}
let last: [string, "BUY" | "SELL", number] = ["", "BUY", 25];
/** The coin a control names with ?mint=, or the cat. */
const chosen = (url: URL): Coin | undefined => {
  const wanted = url.searchParams.get("mint") ?? catMint.publicKey.toBase58();
  return coins.find(({ mint }) => mint === wanted);
};

Bun.serve({
  port: PORT,
  idleTimeout: 120,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/demo/scene/feed" || url.pathname === "/demo/scene/home") {
      const page = url.pathname.endsWith("feed") ? FEED : HOME;
      return new Response(page, { headers: { "content-type": "text/html" } });
    }
    if (url.pathname === "/demo/me") {
      return Response.json({
        address: me.publicKey.toBase58(),
        key: [...me.publicKey.toBytes()],
        wick: catMint.publicKey.toBase58(),
      });
    }
    if (url.pathname === "/demo/sign") {
      const bytes = new Uint8Array(await request.arrayBuffer());
      return new Response(new Uint8Array(await signer(me).signTransaction(bytes)));
    }
    if (url.pathname === "/demo/next-trade") {
      last = await request.json();
      return Response.json({});
    }
    if (url.pathname === "/demo/reset") {
      const wick = coins.find(({ mint }) => mint === catMint.publicKey.toBase58());
      if (wick) {
        wick.alive = true;
        wick.run.endsAt = now() + 1_460;
      }
      pots = [];
      return Response.json({});
    }
    if (url.pathname === "/demo/pump") {
      // Someone buys: the price climbs by this factor and the pot takes its share.
      const coin = chosen(url);
      if (coin) {
        const usd = Number(url.searchParams.get("usd") ?? "80");
        coin.marketCapUsd = Math.round(
          coin.marketCapUsd * Number(url.searchParams.get("x") ?? "1.1"),
        );
        coin.priceUsd = (coin.marketCapUsd / 1e9).toFixed(10);
        coin.run.potLamports = String(BigInt(coin.run.potLamports) + BigInt(sol(usd * 0.004)));
        const who = person(Math.floor(Math.random() * 8));
        trades.get(coin.mint)?.unshift({
          signature: createHash("sha512")
            .update(`${coin.mint}${Math.random()}`)
            .digest("hex")
            .slice(0, 88),
          mint: coin.mint,
          symbol: coin.symbol,
          wallet: who.wallet,
          handle: who.handle,
          side: "BUY",
          tokens: String(Math.round(((usd * 1e9) / coin.marketCapUsd) * 1e6)),
          lamports: sol(usd),
          at: now(),
          copiedFrom: null,
        });
      }
      return Response.json({});
    }
    if (url.pathname === "/demo/ends-in") {
      const wick = chosen(url);
      if (wick) {
        wick.run.endsAt = now() + Number(url.searchParams.get("s"));
      }
      return Response.json({});
    }
    if (url.pathname === "/demo/end") {
      const wick = chosen(url);
      if (wick) {
        wick.alive = false;
        pots = [
          {
            mint: wick.mint,
            run: 1,
            symbol: wick.symbol,
            mediaUrl: (wick["meem"] as { mediaUrl: string }).mediaUrl,
            king: false,
            lamports: sol(31.4),
            paidSignature: "5".repeat(88),
          },
        ];
      }
      return Response.json({});
    }
    if (url.pathname === "/demo/tokens") {
      return Response.json({
        data: [
          tokenRow(WSOL_MINT, "SOL", 9, String(SOL_USD)),
          tokenRow("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "USDC", 6, "1"),
        ],
      });
    }
    if (url.pathname.startsWith("/api/")) {
      return api(request, url);
    }
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    for (const file of [path, `${path}.html`, `${path}/index.html`]) {
      const found = Bun.file(`${WEB}out${file}`);
      if (await found.exists()) {
        return new Response(found);
      }
    }
    return new Response(Bun.file(`${WEB}out/404.html`), { status: 404 });
  },
});
say(`READY http://localhost:${PORT}`);
