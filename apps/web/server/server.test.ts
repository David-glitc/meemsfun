import { describe, expect, test } from "bun:test";
import {
  QUALIFYING_LAMPORTS,
  RUN_SECONDS,
  restreamMemo,
  restreamPrice,
  splitBuyFee,
  splitCurveTrade,
  splitRestream,
  splitTrade,
} from "@meems/protocol/launchpad";
import { Launchpad } from "./api.ts";
import { parseTransaction, readLaunch, readTrade, usdPrice, valueAt } from "./chain.ts";
import { readConfig } from "./env.ts";
import { burnTx, launchTx, restreamTx, tradeTx } from "./fixtures/build.ts";
import launch from "./fixtures/dbc-launch.json";
import sell from "./fixtures/dbc-sell.json";
import pumpCreate from "./fixtures/pump-create.json";
import { allocatePot, type HoldEvent, replayHold } from "./holds.ts";
import { isRecord } from "./http.ts";
import {
  associatedTokenAddress,
  base58Decode,
  base58Encode,
  programAddress,
  WSOL,
} from "./keys.ts";
import { detectMediaMime, MAX_UPLOAD_BYTES, MEDIA_CHUNK_BYTES, SqlMediaStore } from "./media.ts";
import { postText, xPostUrl } from "./meem.ts";
import { Push } from "./push.ts";
import { checkRpcCall, proxyRpc, solanaRpc } from "./rpc.ts";
import { assertPublicUrl, fetchImage, imageType, MAX_MEDIA_BYTES } from "./safe-fetch.ts";
import { Store } from "./store.ts";
import { swapBuild, swapQuote } from "./swap.ts";
import {
  CONFIG,
  type Harness,
  harness,
  memoryDb,
  newWallet,
  ORIGIN,
  unique,
  VAULT,
} from "./testing.ts";

const SOL = 1_000_000_000n;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

type Launched = {
  readonly mint: string;
  readonly creator: string;
  readonly baseVault: string;
  readonly quoteVault: string;
  readonly launchSignature: string;
};

/** Launches a 15-minute coin through the real routes. */
async function launched(
  h: Harness,
  creatorShareBps?: number,
  firstBuy?: { readonly tokens: bigint; readonly lamports: bigint },
): Promise<Launched> {
  const coin = {
    mint: unique(32),
    creator: unique(32),
    baseVault: unique(32),
    quoteVault: unique(32),
  };
  const meem = { kind: "POST", text: "just setting up my twttr" };
  const made = await h.post("/api/metadata", {
    name: "Test",
    symbol: "TST",
    meem,
    runTier: "FLASH",
    ...(creatorShareBps === undefined ? {} : { creatorShareBps }),
  });
  const signature = unique(64);
  h.transactions.set(
    signature,
    launchTx({
      ...coin,
      config: CONFIG,
      pool: unique(32),
      name: "Test",
      symbol: "TST",
      uri: String(made.body["uri"]),
      at: h.clock.now,
      ...(firstBuy ? { firstBuy } : {}),
    }),
  );
  const reply = await h.post("/api/coins", { signature, mint: coin.mint, venue: "MEEMS" });
  expect(reply.status).toBe(201);
  return { ...coin, launchSignature: signature };
}

async function trade(
  h: Harness,
  coin: Launched,
  wallet: string,
  tokens: bigint,
  lamports: bigint,
): Promise<{ status: number; signature: string }> {
  const signature = unique(64);
  h.transactions.set(signature, tradeTx({ ...coin, wallet, tokens, lamports, at: h.clock.now }));
  const { status } = await h.post("/api/trades", { signature });
  return { status, signature };
}

/** Solana answers that every account holds `amount`. */
function everyoneHolds(h: Harness, amount: (index: number) => bigint): void {
  const account = (i: number) => ({
    data: { parsed: { info: { tokenAmount: { amount: amount(i).toString() } } } },
  });
  h.chain.answer = (method, params) => {
    const list = params[0];
    if (method === "getMultipleAccounts" && Array.isArray(list)) {
      return { value: list.map((_, i) => account(i)) };
    }
    return method === "getTokenAccountsByOwner" ? { value: [{ account: account(0) }] } : null;
  };
}

function restream(h: Harness, coin: Launched, run: number, override: { short?: bigint } = {}) {
  const split = splitRestream(restreamPrice(run));
  const signature = unique(64);
  h.transactions.set(
    signature,
    restreamTx({
      payer: unique(32),
      at: h.clock.now,
      memo: restreamMemo(coin.mint, run, 900),
      transfers: [
        { to: coin.creator, lamports: split.creatorPart },
        { to: VAULT, lamports: split.vaultTransfer - (override.short ?? 0n) },
      ],
    }),
  );
  return { signature, send: () => h.post("/api/restreams", { signature }) };
}

describe("keys", () => {
  test("base58 round-trips and derives known program addresses", async () => {
    expect(base58Encode(base58Decode(WSOL) ?? new Uint8Array())).toBe(WSOL);
    expect(base58Decode("0OIl")).toBeNull();
    const seed = new TextEncoder().encode("pool_authority");
    const dbc = "dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN";
    expect(await programAddress([seed], dbc)).toBe("FhVo3mqL8PW5pH5U2CN4XE33DokiyZnUwuGpH2hmHLuM");
  });
});

describe("wallet signatures", () => {
  test("accepts a signed profile once, and refuses the replay", async () => {
    const h = harness();
    const wallet = await newWallet();
    const body = await wallet.sign("profile", { handle: "Frog_1", bio: "hi" }, h.clock.now);
    const first = await h.post("/api/profiles", body);
    expect(first.status).toBe(200);
    expect(first.body["profile"]).toMatchObject({ wallet: wallet.address, handle: "frog_1" });
    expect((await h.post("/api/profiles", body)).status).toBe(409);
  });

  test("refuses expired, altered, cross-action and foreign-wallet signatures", async () => {
    const h = harness();
    const wallet = await newWallet();
    const payload = { handle: "frog" };
    const old = await wallet.sign("profile", payload, h.clock.now - 301);
    expect((await h.post("/api/profiles", old)).status).toBe(401);
    const good = await wallet.sign("profile", payload, h.clock.now);
    const altered = { ...good, payload: { handle: "toad" } };
    expect((await h.post("/api/profiles", altered)).status).toBe(401);
    const stolen = { ...good, wallet: (await newWallet()).address };
    expect((await h.post("/api/profiles", stolen)).status).toBe(401);
    const follow = await wallet.sign("follow", { target: unique(32) }, h.clock.now);
    expect((await h.post("/api/follows?action=unfollow", follow)).status).toBe(401);
    expect((await h.post("/api/profiles", good)).status).toBe(200);
  });

  test("chat takes a thesis, one of our reactions, or both, and nothing else", async () => {
    const h = harness();
    const coin = await launched(h);
    const wallet = await newWallet();
    const url = `/api/coins/${coin.mint}/comments`;
    const post = async (payload: Record<string, unknown>) =>
      h.post(url, await wallet.sign("comment", { mint: coin.mint, ...payload }, h.clock.now));
    expect((await post({ text: "", reaction: "lfg" })).status).toBe(201);
    expect((await post({ text: "to zero", reaction: null })).status).toBe(201);
    expect((await post({ text: "hi", reaction: "https://evil.example/x.gif" })).status).toBe(400);
    expect((await post({ text: "", reaction: null })).status).toBe(400);
    const { body } = await h.send(url);
    expect(body["comments"]).toMatchObject([
      { text: "to zero", reaction: null, holds: false, xHandle: null },
      { text: "", reaction: "lfg" },
    ]);
  });

  test("only a wallet's owner can whitelist it, and once is enough", async () => {
    const h = harness();
    const wallet = await newWallet();
    const path = `/api/profiles/${wallet.address}/whitelist`;
    expect((await h.send(path)).body["joined"]).toBe(false);
    const signed = await wallet.sign("whitelist", {}, h.clock.now);
    const stolen = { ...signed, wallet: (await newWallet()).address };
    expect((await h.post("/api/whitelist", stolen)).status).toBe(401);
    expect((await h.post("/api/whitelist", signed)).status).toBe(201);
    const again = await wallet.sign("whitelist", {}, h.clock.now + 1);
    expect((await h.post("/api/whitelist", again)).status).toBe(201);
    expect((await h.send(path)).body["joined"]).toBe(true);
    expect(h.store.whitelist()).toEqual([{ wallet: wallet.address, at: h.clock.now }]);
  });

  test("an ambassador application is signed by its wallet, checked, and replaced on reapply", async () => {
    const h = harness();
    const wallet = await newWallet();
    const form = {
      x: "@meemer_1",
      telegram: "",
      region: "Lagos",
      audience: "Two group chats of traders",
      plan: "Weekly spaces and a launch night",
    };
    const bad = await wallet.sign("ambassador", { ...form, x: "not a handle!" }, h.clock.now);
    expect((await h.post("/api/ambassadors", bad)).status).toBe(400);
    const signed = await wallet.sign("ambassador", form, h.clock.now + 1);
    const stolen = { ...signed, wallet: (await newWallet()).address };
    expect((await h.post("/api/ambassadors", stolen)).status).toBe(401);
    expect((await h.post("/api/ambassadors", signed)).status).toBe(201);
    const again = await wallet.sign("ambassador", { ...form, region: "Accra" }, h.clock.now + 2);
    expect((await h.post("/api/ambassadors", again)).status).toBe(201);
    expect(h.store.ambassadors()).toEqual([
      {
        ...form,
        x: "meemer_1",
        telegram: null,
        region: "Accra",
        wallet: wallet.address,
        at: h.clock.now,
      },
    ]);
  });

  test("protects reserved and taken handles, and other origins", async () => {
    const h = harness();
    const [a, b] = [await newWallet(), await newWallet()];
    const claim = async (w: typeof a, handle: string) =>
      (await h.post("/api/profiles", await w.sign("profile", { handle }, h.clock.now))).status;
    expect(await claim(a, "meems")).toBe(409);
    expect(await claim(a, "no spaces")).toBe(400);
    expect(await claim(a, "frog")).toBe(200);
    expect(await claim(b, "frog")).toBe(409);
    const foreign = await h.send("/api/trades", {
      method: "POST",
      headers: { origin: "https://evil.example" },
      body: "{}",
    });
    expect(foreign.status).toBe(403);
  });

  test("uploads need a signature over the file hash and real image bytes", async () => {
    const h = harness();
    const wallet = await newWallet();
    const hash = new Bun.CryptoHasher("sha256").update(PNG).digest("hex");
    const signed = await wallet.sign("upload", { sha256: hash }, h.clock.now);
    const headers = {
      origin: ORIGIN,
      "x-meems-wallet": signed.wallet,
      "x-meems-issued-at": String(signed.issuedAt),
      "x-meems-nonce": signed.nonce,
      "x-meems-signature": signed.signature,
    };
    const svg = await h.send("/api/media", { method: "POST", headers, body: "<svg/>" });
    expect(svg.status).toBe(415);
    const ok = await h.send("/api/media", { method: "POST", headers, body: PNG });
    expect(ok).toEqual({ status: 201, body: { url: `/api/media/${hash}` } });
    const image = await h.api.handle(new Request(`${ORIGIN}/api/media/${hash}`));
    expect(image.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(PNG);
  });
});

describe("reading transactions", () => {
  test("a real mainnet DBC sale, seen through the pool's own vaults", () => {
    const tx = parseTransaction("s", sell);
    const vault = (mint: string) => {
      const found = tx.postTokens.find((b) => b.mint === mint && b.owner.startsWith("FhVo3mqL"));
      return tx.keys[found?.index ?? -1] ?? "";
    };
    const mint = "6w4VJsQQkUQM2A5QsBgNhp2LVGbVvn8fTBWEoiRrBAGS";
    const facts = readTrade(tx, mint, [{ base: vault(mint), quote: vault(WSOL) }]);
    expect(facts).toMatchObject({
      wallet: "2agbfoB2aAKX5LoCHwYPBvNjw8EKDGxX98da7LwmsqMP",
      side: "SELL",
      tokens: 618_016_700_207_022n,
      // The pool paid 19,560,726; the trading app kept a cut before it reached the wallet.
      lamports: 19_150_154n,
    });
    expect(() => readTrade(tx, mint, [{ base: "other", quote: "other" }])).toThrow("pool");
  });

  test("a real pump.fun creation", () => {
    expect(readLaunch(parseTransaction("s", pumpCreate), "PUMP")).toMatchObject({
      mint: "BWD2AX7QV9fjCCMaChp2rXJoNooFeGoHqaSTKviopump",
      creator: "6N9aKVWWpoaSus4KfkGw6nrLShMAamuapfpQCD51PsFy",
      symbol: "WEIRDCAT",
    });
  });

  test("a real DBC creation against another quote coin is refused", () => {
    expect(() => readLaunch(parseTransaction("s", launch), "MEEMS")).toThrow("against SOL");
    expect(() => readLaunch(parseTransaction("s", sell), "MEEMS")).toThrow("exactly one coin");
  });

  test("refuses missing and failed transactions", () => {
    expect(() => parseTransaction("s", null)).toThrow("not confirmed");
    const failed = { ...sell, meta: { ...sell.meta, err: { InstructionError: [0, "x"] } } };
    expect(() => parseTransaction("s", failed)).toThrow("failed");
  });

  test("prices from a square-root price", () => {
    const sqrt = 1n << 62n; // 0.25 squared, so 1/16 lamport per base unit
    expect(valueAt(sqrt, 1_600n)).toBe(100n);
    expect(usdPrice(sqrt, 100_000_000n)).toBe("0.00625");
  });
});

describe("launches and trades", () => {
  test("registers a coin once and starts its run at the block time", async () => {
    const h = harness();
    const coin = await launched(h);
    const { body } = await h.send(`/api/coins/${coin.mint}`);
    expect(body["coin"]).toMatchObject({
      creator: coin.creator,
      alive: true,
      tier: "QUICK",
      run: { number: 1, startedAt: h.clock.now, endsAt: h.clock.now + 900, potLamports: "0" },
    });
    // Five minutes before zero, for the people who asked to be told.
    expect(h.wakes.at(-1)).toBe(h.clock.now + 600);
    const list = await h.send("/api/coins?venue=MEEMS&feed=ENDING");
    expect(list.body["coins"]).toHaveLength(1);
  });

  test("records the creator's launch first buy as a verified trade and holding", async () => {
    const h = harness();
    const lamports = SOL / 2n;
    const tokens = 1_000_000_000n;
    const coin = await launched(h, undefined, { tokens, lamports });
    const trades = await h.send(`/api/coins/${coin.mint}/trades`);
    expect(trades.body["trades"]).toMatchObject([
      {
        signature: coin.launchSignature,
        wallet: coin.creator,
        side: "BUY",
        tokens: tokens.toString(),
        lamports: lamports.toString(),
      },
    ]);
    const holdings = await h.send(`/api/profiles/${coin.creator}/holdings`);
    expect(holdings.body["holdings"]).toMatchObject([
      { mint: coin.mint, tokens: tokens.toString(), costLamports: lamports.toString() },
    ]);
    expect(h.store.currentRun(coin.mint)?.potLamports).toBe(
      splitCurveTrade(lamports).survivalPart.toString(),
    );
  });

  test("a hooked launch lists only with our hook and a stop time at its run's end (D21)", async () => {
    const hookProgram = unique(32);
    const hookConfig = unique(32);
    const h = harness({ MEEMS_HOOK_PROGRAM: hookProgram, MEEMS_DBC_HOOK: hookConfig });
    const made = await h.post("/api/metadata", {
      name: "Test",
      symbol: "TST",
      meem: { kind: "POST", text: "gm" },
      runTier: "FLASH",
    });
    const attempt = async (hook: { program: string; expiresAt: number | null }) => {
      const mint = unique(32);
      const signature = unique(64);
      h.transactions.set(
        signature,
        launchTx({
          config: hookConfig,
          creator: unique(32),
          mint,
          pool: unique(32),
          baseVault: unique(32),
          quoteVault: unique(32),
          name: "Test",
          symbol: "TST",
          uri: String(made.body["uri"]),
          at: h.clock.now,
          hook,
        }),
      );
      return { mint, reply: await h.post("/api/coins", { signature, mint, venue: "MEEMS" }) };
    };
    const end = h.clock.now + RUN_SECONDS.FLASH;
    expect((await attempt({ program: hookProgram, expiresAt: null })).reply.status).toBe(422);
    expect((await attempt({ program: unique(32), expiresAt: end })).reply.status).toBe(422);
    expect((await attempt({ program: hookProgram, expiresAt: end + 3_600 })).reply.status).toBe(
      422,
    );
    const listed = await attempt({ program: hookProgram, expiresAt: end + 60 });
    expect(listed.reply.status).toBe(201);
    // The run ends exactly when the chain stops the coin.
    expect(h.store.currentRun(listed.mint)?.endsAt).toBe(end + 60);
  });

  test("a verified burn becomes a badge tiered by share of supply, counted once (D23)", async () => {
    const h = harness();
    const coin = await launched(h);
    const wallet = unique(32);
    const signature = unique(64);
    // 1,000 burned out of 100,000 that existed just before: 1% is the top tier.
    h.transactions.set(
      signature,
      burnTx({ wallet, mint: coin.mint, tokens: 1_000n, at: h.clock.now }),
    );
    h.chain.answer = (method) =>
      method === "getTokenSupply" ? { value: { amount: "99000", decimals: 6 } } : null;
    const first = await h.post("/api/burns", { signature });
    expect(first.status).toBe(201);
    expect(first.body["badge"]).toMatchObject({ mint: coin.mint, shareBps: 100, tier: "BLAZE" });
    const again = await h.post("/api/burns", { signature });
    expect(again.body["added"]).toBe(false);
    expect(h.store.profile(wallet, h.clock.now).badges).toHaveLength(1);

    const stranger = unique(64);
    h.transactions.set(
      stranger,
      burnTx({ wallet, mint: coin.mint, tokens: 5n, at: h.clock.now, authority: unique(32) }),
    );
    expect((await h.post("/api/burns", { signature: stranger })).status).toBe(422);
  });

  test("records pool swaps from Solana in the ledger: their fee's pot share and their hold-time count", async () => {
    const h = harness();
    const launchLamports = SOL / 2n;
    const coin = await launched(h, undefined, { tokens: 1_000n, lamports: launchLamports });
    const launchPot = h.store.currentRun(coin.mint)?.potLamports;
    const wallet = unique(32);
    const signature = unique(64);
    const lamports = 2n * SOL;
    h.transactions.set(
      signature,
      tradeTx({
        ...coin,
        wallet,
        tokens: 500n,
        lamports,
        at: h.clock.now + 5,
      }),
    );
    h.chain.answer = (method) =>
      method === "getSignaturesForAddress" ? [{ signature, err: null }] : null;
    const reply = await h.send(`/api/coins/${coin.mint}/trades`);
    expect(reply.body["trades"]).toMatchObject([
      {
        signature,
        wallet,
        side: "BUY",
        tokens: "500",
        lamports: lamports.toString(),
        source: "POOL",
      },
      {
        signature: coin.launchSignature,
        wallet: coin.creator,
        source: "MEEMS",
      },
    ]);
    const holdings = (await h.send(`/api/profiles/${wallet}/holdings`)).body["holdings"];
    expect(holdings).toMatchObject([{ mint: coin.mint }]);
    // The pot grows by the survival share of the exchange fee the curve collected, nothing more.
    expect(BigInt(h.store.currentRun(coin.mint)?.potLamports ?? "0")).toBe(
      BigInt(launchPot ?? "0") + splitCurveTrade(lamports).survivalPart,
    );
    // No MEEMS fee was paid on this swap, so the creator earned nothing from MEEMS for it.
    const earned = (await h.send(`/api/profiles/${coin.creator}/earnings`)).body["earnings"];
    expect(earned).toMatchObject({
      coins: [{ mint: coin.mint, lamports: "0", buys: 0 }],
      pots: [],
    });
  });

  test("backfills a launch first buy for a coin registered before launch trades were indexed", async () => {
    const h = harness();
    const mint = unique(32);
    const creator = unique(32);
    const pool = unique(32);
    const baseVault = unique(32);
    const quoteVault = unique(32);
    const signature = unique(64);
    const tokens = 2_000_000n;
    const lamports = SOL / 10n;
    const facts = {
      mint,
      creator,
      name: "Old",
      symbol: "OLD",
      uri: "https://meems.test/api/metadata/old",
      pool,
      config: CONFIG,
      baseVault,
      quoteVault,
    };
    h.transactions.set(
      signature,
      launchTx({ ...facts, at: h.clock.now, firstBuy: { tokens, lamports } }),
    );
    h.store.addCoin({
      facts,
      venue: "MEEMS",
      tier: "QUICK",
      meem: {
        kind: "POST",
        text: "old launch",
        mediaUrl: null,
        sourceUrl: null,
        authorName: null,
        authorHandle: null,
      },
      signature,
      at: h.clock.now,
      runSeconds: 900,
      creatorShareBps: 2_000,
      agent: null,
    });
    expect(h.store.hasTrades(mint)).toBe(false);
    const reply = await h.send(`/api/coins/${mint}/trades`);
    expect(reply.body["trades"]).toMatchObject([
      {
        signature,
        wallet: creator,
        side: "BUY",
        tokens: tokens.toString(),
        lamports: lamports.toString(),
      },
    ]);
    const holdings = await h.send(`/api/profiles/${creator}/holdings`);
    expect(holdings.body["holdings"]).toMatchObject([
      { mint, tokens: tokens.toString(), costLamports: lamports.toString() },
    ]);
  });

  test("refuses another config, foreign metadata and closed launches", async () => {
    const h = harness();
    const base = {
      config: CONFIG,
      creator: unique(32),
      mint: unique(32),
      pool: unique(32),
      baseVault: unique(32),
      quoteVault: unique(32),
      name: "A",
      symbol: "A",
      uri: "https://evil.example/api/metadata/x",
      at: h.clock.now,
    };
    const attempt = async (tx: unknown, on: Harness): Promise<number> => {
      const signature = unique(64);
      on.transactions.set(signature, tx);
      const body = { signature, mint: base.mint, venue: "MEEMS", runTier: "FLASH" };
      return (await on.post("/api/coins", body)).status;
    };
    expect(await attempt(launchTx(base), h)).toBe(422);
    expect(await attempt(launchTx({ ...base, config: unique(32) }), h)).toBe(422);
    const closed = harness({ SOLANA_CLUSTER: "mainnet-beta" });
    expect(await attempt(launchTx(base), closed)).toBe(503);
  });

  test("records a trade once, adds the survival share to the pot and keeps P&L", async () => {
    const h = harness();
    const coin = await launched(h);
    const wallet = unique(32);
    const buy = await trade(h, coin, wallet, 1_000_000n, SOL);
    expect(buy.status).toBe(201);
    expect((await h.post("/api/trades", { signature: buy.signature })).status).toBe(409);
    const pot = splitCurveTrade(SOL).survivalPart;
    expect(h.store.currentRun(coin.mint)?.potLamports).toBe(pot.toString());
    expect((await trade(h, coin, wallet, -500_000n, -SOL)).status).toBe(201);
    const { body } = await h.send(`/api/profiles/${wallet}/holdings`);
    expect(body["holdings"]).toMatchObject([
      { tokens: "500000", costLamports: "500000000", realisedLamports: "500000000" },
    ]);
  });

  test("the MEEMS fee on a buy feeds the pot and counts as cost", async () => {
    const h = harness();
    const coin = await launched(h);
    const wallet = unique(32);
    const rule = splitTrade("BUY", SOL);
    const buyFee = splitBuyFee(SOL);
    const signature = unique(64);
    const pays = [
      { to: coin.creator, lamports: buyFee.creatorPart },
      { to: VAULT, lamports: buyFee.fee - buyFee.creatorPart },
    ];
    const lamports = SOL - buyFee.fee;
    h.transactions.set(
      signature,
      tradeTx({ ...coin, wallet, tokens: 1_000_000n, lamports, pays, at: h.clock.now }),
    );
    expect((await h.post("/api/trades", { signature })).status).toBe(201);
    expect(h.store.currentRun(coin.mint)?.potLamports).toBe(rule.survivalPart.toString());
    const { body } = await h.send(`/api/profiles/${wallet}/holdings`);
    expect(body["holdings"]).toMatchObject([{ costLamports: SOL.toString() }]);
  });

  test("a creator's split is fixed by the launch, not by whoever registers it", async () => {
    const h = harness();
    const coin = await launched(h, 3_200);
    const { body } = await h.send(`/api/coins/${coin.mint}`);
    expect(body["coin"]).toMatchObject({ creatorShareBps: 3_200 });
    const wallet = unique(32);
    const buyFee = splitBuyFee(SOL, 3_200);
    const signature = unique(64);
    const pays = [
      { to: coin.creator, lamports: buyFee.creatorPart },
      { to: VAULT, lamports: buyFee.fee - buyFee.creatorPart },
    ];
    const lamports = SOL - buyFee.fee;
    h.transactions.set(
      signature,
      tradeTx({ ...coin, wallet, tokens: 1_000_000n, lamports, pays, at: h.clock.now }),
    );
    expect((await h.post("/api/trades", { signature })).status).toBe(201);
    expect(h.store.currentRun(coin.mint)?.potLamports).toBe(
      splitTrade("BUY", SOL, 3_200).survivalPart.toString(),
    );
    const earned = (await h.send(`/api/profiles/${coin.creator}/earnings`)).body["earnings"];
    expect(earned).toMatchObject({
      coins: [{ mint: coin.mint, lamports: buyFee.creatorPart.toString(), buys: 1 }],
      pots: [],
    });
    const bad = { name: "A", symbol: "AA", meem: { kind: "POST", text: "x" }, runTier: "FLASH" };
    const reply = await h.post("/api/metadata", { ...bad, creatorShareBps: 9_000 });
    expect(reply.status).toBe(400);
  });

  test("copies must point at an earlier trade of the same coin", async () => {
    const h = harness();
    const coin = await launched(h);
    const source = await trade(h, coin, unique(32), 100n, SOL);
    const copy = async (copiedFrom: string): Promise<number> => {
      const signature = unique(64);
      const tx = tradeTx({
        ...coin,
        wallet: unique(32),
        tokens: 5n,
        lamports: SOL,
        at: h.clock.now,
      });
      h.transactions.set(signature, tx);
      return (await h.post("/api/trades", { signature, copiedFrom })).status;
    };
    expect(await copy(unique(64))).toBe(422);
    expect(await copy(source.signature)).toBe(201);
  });

  test("ignores coins we do not track and reports RPC failure without recording", async () => {
    const h = harness();
    const signature = unique(64);
    const tx = { wallet: unique(32), mint: unique(32), baseVault: "b", quoteVault: "q" };
    h.transactions.set(signature, tradeTx({ ...tx, tokens: 1n, lamports: 1n, at: h.clock.now }));
    expect((await h.post("/api/trades", { signature })).status).toBe(422);
    expect((await h.post("/api/trades", { signature: unique(64) })).status).toBe(404);
  });
});

describe("run expiry and restreams", () => {
  test("a run ends on the clock, and only a dead coin takes a correct restream, once", async () => {
    const h = harness();
    const coin = await launched(h);
    expect((await restream(h, coin, 2).send()).status).toBe(409);
    h.clock.now += 900;
    expect((await h.send(`/api/coins/${coin.mint}`)).body["coin"]).toMatchObject({ alive: false });
    expect((await h.send("/api/coins?venue=MEEMS&feed=DEAD")).body["coins"]).toHaveLength(1);
    expect((await restream(h, coin, 2, { short: 1n }).send()).status).toBe(422);
    expect((await restream(h, coin, 3).send()).status).toBe(409);

    const paid = restream(h, coin, 2);
    const reply = await paid.send();
    expect(reply.status).toBe(201);
    const survival = splitRestream(restreamPrice(2)).survivalPart;
    expect(reply.body["coin"]).toMatchObject({
      alive: true,
      run: { number: 2, startedAt: h.clock.now, potLamports: survival.toString() },
    });
    expect((await paid.send()).status).toBe(409);
    // Payments that bought nothing are kept for refund.
    expect(h.store.operatorQueue().refunds).toHaveLength(2);
  });

  test("a restream starts balance-time from zero but keeps the hold", async () => {
    const h = harness();
    const coin = await launched(h);
    const wallet = unique(32);
    await trade(h, coin, wallet, 100n, SOL);
    h.clock.now += 1_000;
    await restream(h, coin, 2).send();
    h.clock.now += 60;
    const { body } = await h.send(`/api/coins/${coin.mint}/holders`);
    expect(body["king"]).toMatchObject({ wallet, heldSeconds: 60, shareBps: 10_000 });
    const profile = h.store.profile(wallet, h.clock.now);
    expect(profile.longestHoldSeconds).toBe(1_060);
  });
});

describe("kings and survivors", () => {
  test("the crown moves to whoever has the most balance-time; dust and the creator never count", async () => {
    const h = harness();
    const coin = await launched(h);
    const [first, second] = [unique(32), unique(32)];
    await trade(h, coin, coin.creator, 1_000_000n, 10n * SOL);
    await trade(h, coin, unique(32), 1_000_000n, QUALIFYING_LAMPORTS - 1n);
    await trade(h, coin, first, 100n, SOL);
    h.clock.now += 100;
    await trade(h, coin, second, 300n, SOL);
    const king = async () => (await h.send(`/api/coins/${coin.mint}/holders`)).body;
    expect(await king()).toMatchObject({ king: { wallet: first }, holders: [{}] });
    h.clock.now += 51; // 151 * 100 < 51 * 300
    const after = await king();
    expect(after).toMatchObject({ king: { wallet: second, heldSeconds: 51 } });
    expect(after["holders"]).toHaveLength(2);
  });

  test("settles survivors, payouts and crowns, and the pot is fully accounted for", async () => {
    const h = harness();
    const coin = await launched(h);
    const [stayed, late, left] = [unique(32), unique(32), unique(32)];
    await trade(h, coin, stayed, 100n, SOL);
    await trade(h, coin, left, 100n, SOL);
    h.clock.now += 500;
    await trade(h, coin, late, 100n, SOL);
    await trade(h, coin, left, -100n, -SOL);
    h.clock.now += 500;
    everyoneHolds(h, () => 100n);
    await h.api.settleDueRuns();

    const results = h.db.all("SELECT * FROM results ORDER BY king DESC, wallet");
    expect(results).toHaveLength(3);
    expect(results[0]).toMatchObject({ wallet: stayed, survived: 1, king: 1, held: 900 });
    expect(results.find((r) => r["wallet"] === late)).toMatchObject({ survived: 0, held: 400 });
    expect(results.find((r) => r["wallet"] === left)).toMatchObject({ survived: 0, held: 500 });
    const [run] = h.db.all("SELECT * FROM runs");
    const paid = results.reduce((sum, r) => sum + BigInt(String(r["payout"])), 0n);
    expect(paid + BigInt(String(run?.["remainder"]))).toBe(BigInt(String(run?.["pot"])));
    expect(BigInt(String(run?.["pot"]))).toBeGreaterThan(0n);

    const board = (await h.send("/api/leaderboard?board=SURVIVORS")).body["standings"];
    expect(board).toMatchObject([
      { rank: 1, runsSurvived: 1, crowns: 1, profile: { wallet: stayed } },
    ]);
    const creators = (await h.send("/api/leaderboard?board=CREATORS")).body["standings"];
    expect(creators).toMatchObject([{ runsCompleted: 1, profile: { wallet: coin.creator } }]);
  });

  test("the whole wheel turns: trade, die, pay survivors, restream, trade again", async () => {
    const h = harness({ ADMIN_TOKEN: "a-long-enough-test-token-for-the-admin" });
    const admin = async (path: string, body?: unknown) => {
      const reply = await h.api.handle(
        new Request(`${ORIGIN}/api/admin/${path}`, {
          method: body ? "POST" : "GET",
          headers: {
            origin: ORIGIN,
            authorization: "Bearer a-long-enough-test-token-for-the-admin",
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        }),
      );
      const data: unknown = await reply.json();
      return isRecord(data) ? data : {};
    };
    const coin = await launched(h);
    const wallet = unique(32);
    await trade(h, coin, wallet, 100n, 100n * SOL);
    expect(() => h.api.assertTradable([WSOL, coin.mint])).not.toThrow();

    // Zero: closed at once, before settlement has run.
    h.clock.now += 900;
    expect(() => h.api.assertTradable([WSOL, coin.mint])).toThrow("closed at zero");
    h.clock.now += 100;
    everyoneHolds(h, () => 100n);
    await h.api.settleDueRuns();

    const pot = splitCurveTrade(100n * SOL).survivalPart.toString();
    const owed = await admin("report");
    expect(owed).toMatchObject({
      owedLamports: pot,
      unpaid: [{ mint: coin.mint, run: 1, wallet, lamports: pot }],
    });
    const pots = async () => (await h.send(`/api/profiles/${wallet}/earnings`)).body["earnings"];
    expect(await pots()).toMatchObject({
      pots: [{ lamports: pot, king: true, paidSignature: null }],
    });
    const signature = unique(64);
    await admin("paid", { mint: coin.mint, run: 1, wallet, signature });
    await admin("paid", { mint: coin.mint, run: 1, wallet, signature });
    expect(await admin("report")).toMatchObject({ owedLamports: "0", unpaid: [] });

    // A stranger pays to bring it back. Half the price seeds the next pot, so the wheel restarts.
    expect((await restream(h, coin, 2).send()).status).toBe(201);
    expect(() => h.api.assertTradable([coin.mint])).not.toThrow();
    expect(await admin("report")).toMatchObject({
      owedLamports: splitRestream(restreamPrice(2)).survivalPart.toString(),
    });
  });

  test("nobody without the token can read the report or mark a payout", async () => {
    const h = harness({ ADMIN_TOKEN: "a-long-enough-test-token-for-the-admin" });
    expect((await h.send("/api/admin/report")).status).toBeGreaterThanOrEqual(400);
    expect((await h.post("/api/admin/paid", {})).status).toBeGreaterThanOrEqual(400);
  });

  test("a balance that does not cover the position voids the hold", async () => {
    const h = harness();
    const coin = await launched(h);
    const wallet = unique(32);
    await trade(h, coin, wallet, 100n, SOL);
    h.clock.now += 1_000;
    everyoneHolds(h, () => 0n);
    await h.api.settleDueRuns();
    expect(h.db.all("SELECT * FROM results")).toHaveLength(0);
    const [run] = h.db.all("SELECT * FROM runs");
    expect(run?.["remainder"]).toBe(run?.["pot"]);
    expect(h.store.profile(wallet, h.clock.now)).toMatchObject({
      runsSurvived: 0,
      longestHoldSeconds: 0,
    });
  });

  test("leaves the run open when Solana does not answer, and asks to be woken again", async () => {
    const h = harness();
    const coin = await launched(h);
    await trade(h, coin, unique(32), 100n, SOL);
    h.clock.now += 1_000;
    h.chain.answer = () => {
      throw new Error("429");
    };
    await h.api.settleDueRuns();
    expect(h.db.all("SELECT * FROM results")).toHaveLength(0);
    expect(h.store.dueRuns(h.clock.now)).toHaveLength(1);
    expect(h.wakes.at(-1)).toBe(h.clock.now + 60);
    everyoneHolds(h, () => 100n);
    await h.api.settleDueRuns();
    expect(h.db.all("SELECT * FROM results WHERE survived = 1")).toHaveLength(1);
  });

  test("profit on coins moved in from another wallet is not ranked", async () => {
    const h = harness();
    const coin = await launched(h);
    const [honest, farmer] = [unique(32), unique(32)];
    await trade(h, coin, honest, 100n, SOL);
    await trade(h, coin, honest, -100n, -2n * SOL);
    await trade(h, coin, farmer, -100n, -9n * SOL);
    const { body } = await h.send("/api/leaderboard?board=TRADERS");
    expect(body["standings"]).toMatchObject([
      { realisedLamports: SOL.toString(), profile: { wallet: honest } },
    ]);
    expect(body["standings"]).toHaveLength(1);
  });
});

describe("balance-time", () => {
  const run = { startedAt: 1_000, endsAt: 2_000 };
  const buy = (at: number, tokens: bigint, lamports = SOL): HoldEvent => ({
    kind: "FILL",
    at,
    side: "BUY",
    tokens,
    lamports,
  });
  const sold = (at: number, tokens: bigint): HoldEvent => ({
    kind: "FILL",
    at,
    side: "SELL",
    tokens,
    lamports: 1n,
  });

  test("counts only time inside the run, at each balance", () => {
    const state = replayHold([buy(900, 10n), buy(1_100, 5n)], run, 5_000);
    expect(state.exposure).toBe(10n * 100n + 15n * 900n);
    expect(state.heldSeconds).toBe(1_000);
    expect(state.heldThroughEndFrom).toBe(900);
  });

  test("a broken hold restarts, and dust never starts one", () => {
    const state = replayHold([buy(1_000, 10n), sold(1_300, 10n), buy(1_400, 10n)], run, 1_500);
    expect(state).toMatchObject({ spanFrom: 1_400, longestClosed: 300, heldSeconds: 400 });
    const dust = replayHold([buy(1_000, 10n, QUALIFYING_LAMPORTS - 1n)], run, 1_500);
    expect(dust).toMatchObject({ spanFrom: null, exposure: 0n });
  });

  test("only what is still held at zero can be paid (D25)", () => {
    const half = replayHold([buy(1_000, 10n), sold(1_500, 5n)], run, 2_000);
    expect(half.exposure).toBe(10n * 500n + 5n * 500n);
    expect(half.kept).toBe(5n * 1_000n);
    const gone = replayHold([buy(1_000, 10n), sold(1_900, 10n)], run, 2_000);
    expect(gone).toMatchObject({ kept: 0n, heldThroughEndFrom: null });
    const back = replayHold([buy(1_000, 10n), sold(1_300, 10n), buy(1_400, 10n)], run, 2_000);
    expect(back.kept).toBe(10n * 600n);
  });

  test("pot identity: payouts plus remainder equal the pot", () => {
    for (const pot of [0n, 1n, 100n, 12_345_678_901n]) {
      for (const exposures of [[], [0n], [1n, 1n, 1n], [7n, 11n, 10n ** 30n]]) {
        const { payouts, remainder } = allocatePot(pot, exposures);
        expect(payouts.reduce((a, b) => a + b, 0n) + remainder).toBe(pot);
        expect(remainder >= 0n).toBe(true);
      }
    }
  });
});

describe("links", () => {
  test("blocks private, literal and odd hosts", () => {
    for (const url of [
      "http://example.com/a.png",
      "https://localhost/a.png",
      "https://127.0.0.1/a.png",
      "https://0x7f.1/a.png",
      "https://2130706433/a.png",
      "https://[::1]/a.png",
      "https://169.254.169.254/latest",
      "https://metadata.google.internal/",
      "https://router/",
      "https://10.0.0.1.nip.io/",
      "https://user:pw@imgur.com/a.png",
      "https://imgur.com:8443/a.png",
      `${ORIGIN}/a.png`,
    ]) {
      expect(() => assertPublicUrl(url, "meems.test")).toThrow();
    }
    expect(assertPublicUrl("https://i.imgur.com/a.png", "meems.test").hostname).toBe("i.imgur.com");
  });

  test("checks every redirect and the bytes themselves", async () => {
    const seen: string[] = [];
    const bounce = async (url: string): Promise<Response> => {
      seen.push(url);
      return new Response(null, { status: 302, headers: { location: "https://127.0.0.1/x" } });
    };
    await expect(fetchImage("https://a.com/x", "meems.test", bounce)).rejects.toThrow(
      "do not fetch",
    );
    expect(seen).toEqual(["https://a.com/x"]);
    const html = async (): Promise<Response> => new Response("<script>");
    await expect(fetchImage("https://a.com/x", "meems.test", html)).rejects.toThrow("PNG");
    const huge = async (): Promise<Response> => new Response(new Uint8Array(MAX_MEDIA_BYTES + 1));
    await expect(fetchImage("https://a.com/x", "meems.test", huge)).rejects.toThrow("large");
    expect(imageType(PNG)).toBe("image/png");
    expect(imageType(new TextEncoder().encode("<svg xmlns="))).toBeNull();
  });

  test("recognises X posts and reduces their markup to text", () => {
    expect(xPostUrl("https://twitter.com/jack/status/20?s=1")).toBe("https://x.com/jack/status/20");
    expect(xPostUrl("https://x.com.evil.example/jack/status/20")).toBeNull();
    expect(xPostUrl("https://x.com/jack")).toBeNull();
    const html =
      '<blockquote><p lang="en">a &lt;b&gt;<br><a href="x">c</a> &#39;d&#39; &amp;lt;</p>';
    expect(postText(html)).toBe("a <b>\nc 'd' &lt;");
  });
});

describe("proxies", () => {
  const post = (body: unknown, origin = ORIGIN) =>
    new Request(`${ORIGIN}/api/x`, {
      method: "POST",
      headers: { origin },
      body: JSON.stringify(body),
    });

  test("RPC allows listed methods with the right params only", () => {
    const call = (method: string, params: unknown[]) => () =>
      checkRpcCall({ jsonrpc: "2.0", id: "a", method, params });
    expect(call("getBalance", [VAULT])()).toMatchObject({ id: "a", method: "getBalance" });
    expect(
      call("getAccountInfo", [VAULT, { encoding: "base64", commitment: "confirmed" }]),
    ).not.toThrow();
    expect(call("getProgramAccounts", [VAULT])).toThrow("not available");
    expect(call("toString", [])).toThrow("not available");
    expect(call("getBalance", ["nope"])).toThrow("params");
    expect(call("getAccountInfo", [VAULT, { encoding: "evil" }])).toThrow("params");
    expect(call("getAccountInfo", [VAULT, { extra: 1 }])).toThrow("params");
    expect(call("sendTransaction", ["A".repeat(6_000)])).toThrow("params");
  });

  test("RPC reads skip an endpoint that blocks us, send the same body everywhere and cap batches", async () => {
    const bodies: unknown[] = [];
    const upstream = async (url: string, init?: RequestInit): Promise<Response> => {
      bodies.push(init?.body);
      return url.includes("blocked")
        ? Response.json({ error: { code: 403, message: "blocked" } }, { status: 403 })
        : Response.json({ jsonrpc: "2.0", id: 7, result: 42 });
    };
    const call = { jsonrpc: "2.0", id: 7, method: "getSlot" };
    const reply = await proxyRpc(post(call), ["https://blocked.test", "https://ok.test"], upstream);
    expect(reply.status).toBe(200);
    expect(await reply.json()).toMatchObject({ result: 42 });
    expect(new Set(bodies).size).toBe(1);
    const nobody = async (): Promise<Response> => Response.json({ error: "busy" }, { status: 429 });
    await expect(proxyRpc(post(call), ["https://rpc.test"], nobody)).rejects.toThrow(
      "not answering",
    );
    const batch = new Array(11).fill(call);
    await expect(proxyRpc(post(batch), ["https://rpc.test"], upstream)).rejects.toThrow("batch");
  });

  test("Worker RPC races endpoints past a rate-limit error and falls back to single account reads", async () => {
    const asked: string[] = [];
    const account = { data: ["one"] };
    const results = async (url: string, init?: RequestInit): Promise<Response> => {
      asked.push(url);
      const body: unknown = JSON.parse(String(init?.body));
      if (url === "https://busy.test") {
        return Response.json({ jsonrpc: "2.0", id: 1, error: { code: -32005, message: "rate" } });
      }
      if (Array.isArray(body)) {
        return Response.json(
          body.map((item: { id: number }) => ({
            jsonrpc: "2.0",
            id: item.id,
            result: { context: { slot: 1 }, value: account },
          })),
        );
      }
      return Response.json({
        jsonrpc: "2.0",
        id: 1,
        result: { context: { slot: 1 }, value: account },
      });
    };
    const rpc = solanaRpc(["https://busy.test", "https://fast.test"], results);
    const batch = await rpc("getMultipleAccounts", [["a", "b", "c"], { encoding: "base64" }]);
    expect(batch).toEqual({
      context: { slot: 1 },
      value: [account, account, account],
    });
    expect(asked).toContain("https://busy.test");
    expect(asked).toContain("https://fast.test");

    const batchesFail = async (_url: string, init?: RequestInit): Promise<Response> => {
      const body: unknown = JSON.parse(String(init?.body));
      if (Array.isArray(body)) {
        return Response.json(
          body.map((item: { id: number }) => ({
            jsonrpc: "2.0",
            id: item.id,
            error: { code: -32005, message: "rate" },
          })),
        );
      }
      return Response.json({
        jsonrpc: "2.0",
        id: 1,
        result: { context: { slot: 2 }, value: account },
      });
    };
    const singles = solanaRpc(["https://batch-busy.test"], batchesFail);
    const fallback = await singles("getMultipleAccounts", [
      ["a", "b", "c"],
      { encoding: "base64" },
    ]);
    expect(fallback).toEqual({ context: null, value: [account, account, account] });
  });

  test("the swap fee is asked for only when an account can receive it", async () => {
    const asked: { url: string; body: unknown }[] = [];
    const jupiter = async (url: string, init?: RequestInit): Promise<Response> => {
      asked.push({ url, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
      return Response.json({ swapTransaction: "AA==" });
    };
    const deps = (fee?: string) => ({
      config: readConfig({
        SOLANA_CLUSTER: "mainnet-beta",
        ...(fee ? { SWAP_FEE_ACCOUNT: fee } : {}),
      }),
      apiKey: undefined,
      fetcher: jupiter,
    });
    const quote = { inputMint: WSOL, outputMint: VAULT, amount: "1000", slippageBps: 100 };
    await swapQuote(post(quote), deps());
    await swapQuote(post(quote), deps(VAULT));
    await swapQuote(post({ ...quote, inputMint: VAULT, outputMint: WSOL }), deps(VAULT));
    expect(asked[0]?.url).not.toContain("platformFeeBps");
    expect(asked[1]?.url).toContain("platformFeeBps=100");
    expect(asked[2]?.url).not.toContain("platformFeeBps");

    const build = (platformFee: unknown) =>
      post({ userPublicKey: VAULT, quoteResponse: { ...quote, platformFee } });
    await swapBuild(build({ feeBps: 100 }), deps(VAULT));
    const body = asked[3]?.body;
    expect(isRecord(body) && body["feeAccount"]).toBe(VAULT);
    await expect(swapBuild(build(null), deps(VAULT))).rejects.toThrow("new quote");
    const devnet = { ...deps(), config: readConfig({}) };
    await expect(swapQuote(post(quote), devnet)).rejects.toThrow("mainnet");
  });

  test("launches need the vault and every config, and an explicit switch on mainnet", () => {
    const full = {
      MEEMS_TREASURY_VAULT: VAULT,
      MEEMS_DBC_QUICK: CONFIG,
      MEEMS_DBC_STANDARD: CONFIG,
      MEEMS_DBC_HIGH: CONFIG,
    };
    expect(readConfig({}).launchesOpen).toBe(false);
    expect(readConfig(full).launchesOpen).toBe(true);
    expect(readConfig({ ...full, MEEMS_TREASURY_VAULT: "" }).launchesOpen).toBe(false);
    const mainnet = { ...full, SOLANA_CLUSTER: "mainnet-beta" };
    expect(readConfig(mainnet).launchesOpen).toBe(false);
    expect(readConfig({ ...mainnet, LAUNCHES_OPEN: "true" }).launchesOpen).toBe(true);
  });

  test("associated token addresses match the on-chain ones", async () => {
    // The seller's token account in the real sale above.
    const tx = parseTransaction("s", sell);
    const mint = "6w4VJsQQkUQM2A5QsBgNhp2LVGbVvn8fTBWEoiRrBAGS";
    const owner = tx.keys[0] ?? "";
    const held = tx.postTokens.find((b) => b.owner === owner && b.mint === mint);
    expect(await associatedTokenAddress(owner, mint)).toBe(tx.keys[held?.index ?? -1] ?? "");
  });
});

describe("operator", () => {
  test("is off without a token, and hides coins with one", async () => {
    const path = "/api/admin/hide";
    const token = "operator-token-for-tests";
    const init = (body: unknown) => ({
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    expect((await harness().send(path, init({}))).status).toBe(404);
    const h = harness({ ADMIN_TOKEN: token });
    const coin = await launched(h);
    const hide = { kind: "coin", id: coin.mint, hidden: true };
    expect((await h.send(path, init(hide))).status).toBe(200);
    expect((await h.send(`/api/coins/${coin.mint}`)).status).toBe(404);
    expect((await h.send("/api/coins?venue=MEEMS")).body["coins"]).toHaveLength(0);
  });
});

describe("chunked media uploads and range serving", () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  const GIF = new TextEncoder().encode("GIF89a\x01\x00\x01\x00");
  const WEBP = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
  ]);
  const MP4 = new Uint8Array([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00,
  ]);
  const WEBM = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]);

  function mediaHarness() {
    const db = memoryDb();
    const clock = { now: 1_800_000_000 };
    const config = readConfig({
      MEEMS_TREASURY_VAULT: VAULT,
      MEEMS_DBC_QUICK: CONFIG,
      MEEMS_DBC_STANDARD: "Hv8Lmzmnju6m7kcokVKvwqz7QPmdX9XfKjJsXz8RXcjp",
      MEEMS_DBC_HIGH: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
    });
    const media = new SqlMediaStore(db);
    const api = new Launchpad({
      push: new Push(db, () => Promise.reject(new Error("offline"))),
      store: new Store(db, config.cluster),
      media,
      config,
      rpc: async () => null,
      fetcher: () => Promise.reject(new Error("offline")),
      jupiterKey: undefined,
      adminToken: undefined,
      now: () => clock.now,
      wakeAt: () => undefined,
    });
    return { db, media, api, clock };
  }

  async function uploadHeaders(
    wallet: Awaited<ReturnType<typeof newWallet>>,
    bytes: Uint8Array,
    now: number,
    contentType?: string,
  ): Promise<Record<string, string>> {
    const hash = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
    const signed = await wallet.sign("upload", { sha256: hash }, now);
    return {
      origin: ORIGIN,
      ...(contentType ? { "content-type": contentType } : {}),
      "x-meems-wallet": signed.wallet,
      "x-meems-issued-at": String(signed.issuedAt),
      "x-meems-nonce": signed.nonce,
      "x-meems-signature": signed.signature,
    };
  }

  test("validates magic bytes for JPEG, PNG, GIF, WebP, MP4, WebM and rejects SVG/HTML", () => {
    expect(detectMediaMime(JPEG)).toBe("image/jpeg");
    expect(detectMediaMime(PNG)).toBe("image/png");
    expect(detectMediaMime(GIF)).toBe("image/gif");
    expect(detectMediaMime(WEBP)).toBe("image/webp");
    expect(detectMediaMime(MP4)).toBe("video/mp4");
    expect(detectMediaMime(WEBM)).toBe("video/webm");

    // Reject SVG and HTML both by magic/text sniff and by MIME header.
    expect(
      detectMediaMime(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')),
    ).toBeNull();
    expect(
      detectMediaMime(new TextEncoder().encode("<!DOCTYPE html><html><body>hi</body></html>")),
    ).toBeNull();
    expect(
      detectMediaMime(new TextEncoder().encode("<html><script>alert(1)</script></html>")),
    ).toBeNull();
    expect(detectMediaMime(new TextEncoder().encode("<?xml version='1.0'?><svg/>"))).toBeNull();
    expect(detectMediaMime(PNG, "image/svg+xml")).toBeNull();
    expect(detectMediaMime(PNG, "text/html")).toBeNull();
    expect(detectMediaMime(new TextEncoder().encode("plain text file"))).toBeNull();
  });

  test("rejects SVG and HTML uploads over HTTP with 415", async () => {
    const { api, clock } = mediaHarness();
    const wallet = await newWallet();

    const htmlBytes = new TextEncoder().encode("<!doctype html><html><script>1</script></html>");
    const htmlRes = await api.handle(
      new Request(`${ORIGIN}/api/media`, {
        method: "POST",
        headers: await uploadHeaders(wallet, htmlBytes, clock.now, "text/html"),
        body: htmlBytes,
      }),
    );
    expect(htmlRes.status).toBe(415);

    const svgRes = await api.handle(
      new Request(`${ORIGIN}/api/media`, {
        method: "POST",
        headers: await uploadHeaders(wallet, PNG, clock.now, "image/svg+xml"),
        body: PNG,
      }),
    );
    expect(svgRes.status).toBe(415);
  });

  test("enforces the 10 MB cap while streaming without buffering an unbounded body", async () => {
    const { api, clock } = mediaHarness();
    const wallet = await newWallet();
    const signed = await wallet.sign("upload", { sha256: "0".repeat(64) }, clock.now);
    let chunksPulled = 0;
    let cancelled = false;
    const oneMb = new Uint8Array(1_000_000);
    oneMb.set(MP4, 0);

    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        // First chunk has valid MP4 header, subsequent chunks push past 10 MB.
        controller.enqueue(chunksPulled === 1 ? oneMb : new Uint8Array(1_000_000));
        if (chunksPulled >= 20) {
          controller.close();
        }
      },
      cancel() {
        cancelled = true;
      },
    });

    const res = await api.handle(
      new Request(`${ORIGIN}/api/media`, {
        method: "POST",
        headers: {
          origin: ORIGIN,
          "content-type": "video/mp4",
          "x-meems-wallet": signed.wallet,
          "x-meems-issued-at": String(signed.issuedAt),
          "x-meems-nonce": signed.nonce,
          "x-meems-signature": signed.signature,
        },
        body: stream,
      }),
    );
    expect(res.status).toBe(413);
    expect(cancelled).toBe(true);
    expect(chunksPulled).toBeLessThanOrEqual(12);
    expect(MAX_UPLOAD_BYTES).toBe(10_000_000);
  });

  test("stores multi-chunk MP4 in SQLite <= 1.5 MB rows and serves full + HTTP Range requests", async () => {
    const { db, api, clock } = mediaHarness();
    const wallet = await newWallet();

    // Build a 3,200,000-byte (~3.2 MB) MP4 payload -> 3 SQLite chunks (1.5M + 1.5M + 200k).
    const size = 3_200_000;
    const payload = new Uint8Array(size);
    payload.set(MP4, 0);
    for (let i = MP4.byteLength; i < size; i += 4_096) {
      payload[i] = i & 0xff;
    }
    const expectedHash = new Bun.CryptoHasher("sha256").update(payload).digest("hex");

    const uploadRes = await api.handle(
      new Request(`${ORIGIN}/api/media`, {
        method: "POST",
        headers: await uploadHeaders(wallet, payload, clock.now, "video/mp4"),
        body: payload,
      }),
    );
    expect(uploadRes.status).toBe(201);
    expect(await uploadRes.json()).toEqual({ url: `/api/media/${expectedHash}` });

    // Verify SQLite media_meta and media_chunks rows stay <= 1.5 MB each.
    const metaRows = db.all("SELECT * FROM media_meta WHERE id = ?", expectedHash);
    expect(metaRows).toHaveLength(1);
    expect(metaRows[0]).toMatchObject({
      id: expectedHash,
      mime: "video/mp4",
      size,
      chunk_size: MEDIA_CHUNK_BYTES,
      chunk_count: 3,
    });
    const chunkRows = db.all(
      "SELECT idx, LENGTH(bytes) AS len FROM media_chunks WHERE id = ? ORDER BY idx ASC",
      expectedHash,
    );
    expect(chunkRows).toEqual([
      { idx: 0, len: 1_500_000 },
      { idx: 1, len: 1_500_000 },
      { idx: 2, len: 200_000 },
    ]);

    // Full GET roundtrip.
    const fullRes = await api.handle(new Request(`${ORIGIN}/api/media/${expectedHash}`));
    expect(fullRes.status).toBe(200);
    expect(fullRes.headers.get("content-type")).toBe("video/mp4");
    expect(fullRes.headers.get("accept-ranges")).toBe("bytes");
    expect(fullRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(fullRes.headers.get("content-length")).toBe(String(size));
    expect(new Uint8Array(await fullRes.arrayBuffer())).toEqual(payload);

    // Cross-chunk Range request spanning chunk 0 and chunk 1.
    const start = MEDIA_CHUNK_BYTES - 128;
    const end = MEDIA_CHUNK_BYTES + 255;
    const rangeRes = await api.handle(
      new Request(`${ORIGIN}/api/media/${expectedHash}`, {
        headers: { range: `bytes=${start}-${end}` },
      }),
    );
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get("accept-ranges")).toBe("bytes");
    expect(rangeRes.headers.get("content-range")).toBe(`bytes ${start}-${end}/${size}`);
    expect(rangeRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await rangeRes.arrayBuffer())).toEqual(payload.subarray(start, end + 1));

    // Suffix Range request (last 500 bytes in chunk 2).
    const suffixRes = await api.handle(
      new Request(`${ORIGIN}/api/media/${expectedHash}`, {
        headers: { range: "bytes=-500" },
      }),
    );
    expect(suffixRes.status).toBe(206);
    expect(suffixRes.headers.get("content-range")).toBe(`bytes ${size - 500}-${size - 1}/${size}`);
    expect(new Uint8Array(await suffixRes.arrayBuffer())).toEqual(payload.subarray(size - 500));

    // Unsatisfiable Range returns 416.
    const badRange = await api.handle(
      new Request(`${ORIGIN}/api/media/${expectedHash}`, {
        headers: { range: `bytes=${size + 10}-${size + 20}` },
      }),
    );
    expect(badRange.status).toBe(416);
    expect(badRange.headers.get("content-range")).toBe(`bytes */${size}`);
  });

  test("accepts multipart/form-data uploads and serves them back", async () => {
    const { api, clock } = mediaHarness();
    const wallet = await newWallet();
    const boundary = "----MeemsTestBoundary1234";
    const encoder = new TextEncoder();
    const head = encoder.encode(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="clip.webm"\r\nContent-Type: video/webm\r\n\r\n`,
    );
    const tail = encoder.encode(`\r\n--${boundary}--\r\n`);
    const multipartBody = new Uint8Array(head.byteLength + WEBM.byteLength + tail.byteLength);
    multipartBody.set(head, 0);
    multipartBody.set(WEBM, head.byteLength);
    multipartBody.set(tail, head.byteLength + WEBM.byteLength);

    const res = await api.handle(
      new Request(`${ORIGIN}/api/media`, {
        method: "POST",
        headers: await uploadHeaders(
          wallet,
          WEBM,
          clock.now,
          `multipart/form-data; boundary=${boundary}`,
        ),
        body: multipartBody,
      }),
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { url: string };
    const fetched = await api.handle(new Request(`${ORIGIN}${body.url}`));
    expect(fetched.status).toBe(200);
    expect(fetched.headers.get("content-type")).toBe("video/webm");
    expect(new Uint8Array(await fetched.arrayBuffer())).toEqual(WEBM);
  });
});

describe("mcp", () => {
  async function rpc(
    h: Harness,
    method: string,
    params?: Record<string, unknown>,
    id: string | number = 1,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const res = await h.api.handle(
      new Request(`${ORIGIN}/api/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id,
          method,
          ...(params === undefined ? {} : { params }),
        }),
      }),
    );
    const parsed: unknown = await res.json();
    return { status: res.status, body: isRecord(parsed) ? { ...parsed } : {} };
  }

  function parseToolPayload(body: Record<string, unknown>): {
    readonly isError: boolean;
    readonly data: Record<string, unknown>;
  } {
    const result = body["result"];
    if (!isRecord(result) || !Array.isArray(result["content"])) {
      throw new Error("Expected MCP tool result with content array");
    }
    const first = result["content"][0];
    if (!isRecord(first) || typeof first["text"] !== "string") {
      throw new Error("Expected text content block");
    }
    const parsed: unknown = JSON.parse(first["text"]);
    return {
      isError: result["isError"] === true,
      data: isRecord(parsed) ? { ...parsed } : {},
    };
  }

  test("serves discovery manifest on GET /api/mcp and CORS preflight on OPTIONS /api/mcp", async () => {
    const h = harness();
    const preflight = await h.api.handle(new Request(`${ORIGIN}/api/mcp`, { method: "OPTIONS" }));
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
    expect(preflight.headers.get("access-control-allow-methods")).toContain("POST");

    const discovery = await h.api.handle(new Request(`${ORIGIN}/api/mcp`, { method: "GET" }));
    expect(discovery.status).toBe(200);
    expect(discovery.headers.get("access-control-allow-origin")).toBe("*");
    const manifest: unknown = await discovery.json();
    expect(manifest).toMatchObject({
      name: "meems",
      version: "1.0.0",
      protocolVersion: "2024-11-05",
      endpoint: "/api/mcp",
    });
    expect(
      isRecord(manifest) && Array.isArray(manifest["tools"]) ? manifest["tools"] : [],
    ).toHaveLength(10);
  });

  test("handles initialize, ping, and tools/list for all 10 MEEMS tools", async () => {
    const h = harness();
    const init = await rpc(h, "initialize", { protocolVersion: "2024-11-05" }, 1);
    expect(init.status).toBe(200);
    expect(init.body).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: "meems", version: "1.0.0" },
      },
    });

    const ping = await rpc(h, "ping", undefined, 2);
    expect(ping.body).toEqual({ jsonrpc: "2.0", id: 2, result: {} });

    const list = await rpc(h, "tools/list", undefined, 3);
    const result = list.body["result"];
    const tools = isRecord(result) && Array.isArray(result["tools"]) ? result["tools"] : [];
    const names = tools.map((t) => (isRecord(t) ? t["name"] : null));
    expect(names).toEqual([
      "whoami",
      "list_meemcoins",
      "get_meemcoin",
      "get_leaderboard",
      "get_profile",
      "quote_trade",
      "get_restream_quote",
      "classify_origin",
      "simulate_launch",
      "prepare_launch",
    ]);
  });

  test("executes quote_trade and get_restream_quote with exact integer bigint math", async () => {
    const h = harness();
    const quoteRes = await rpc(h, "tools/call", {
      name: "quote_trade",
      arguments: { lamports: SOL.toString(), side: "BUY" },
    });
    const quote = parseToolPayload(quoteRes.body);
    const expectedTrade = splitTrade("BUY", SOL);
    expect(quote.isError).toBe(false);
    expect(quote.data).toMatchObject({
      side: "BUY",
      lamports: SOL.toString(),
      feeLamports: expectedTrade.fee.toString(),
      netLamports: (SOL - expectedTrade.fee).toString(),
      protocolPartLamports: expectedTrade.protocolPart.toString(),
      creatorPartLamports: expectedTrade.creatorPart.toString(),
      survivalPartLamports: expectedTrade.survivalPart.toString(),
      treasuryPartLamports: expectedTrade.treasuryPart.toString(),
      communityPartLamports: expectedTrade.communityPart.toString(),
    });

    const badQuote = parseToolPayload(
      (await rpc(h, "tools/call", { name: "quote_trade", arguments: { lamports: "-5" } })).body,
    );
    expect(badQuote.isError).toBe(true);

    const restreamRes = await rpc(h, "tools/call", {
      name: "get_restream_quote",
      arguments: { run: 3 },
    });
    const restreamQuote = parseToolPayload(restreamRes.body);
    const expectedPrice = restreamPrice(3);
    const expectedSplit = splitRestream(expectedPrice);
    expect(restreamQuote.isError).toBe(false);
    expect(restreamQuote.data).toMatchObject({
      run: 3,
      priceLamports: expectedPrice.toString(),
      survivalPartLamports: expectedSplit.survivalPart.toString(),
      creatorPartLamports: expectedSplit.creatorPart.toString(),
      treasuryPartLamports: expectedSplit.treasuryPart.toString(),
      vaultTransferLamports: expectedSplit.vaultTransfer.toString(),
    });

    const badRestream = parseToolPayload(
      (await rpc(h, "tools/call", { name: "get_restream_quote", arguments: { run: 1 } })).body,
    );
    expect(badRestream.isError).toBe(true);
  });

  test("executes classify_origin across all social platforms and rejects spoofed hosts", async () => {
    const h = harness();
    const cases: readonly (readonly [string, string])[] = [
      ["https://x.com/jack/status/20", "x"],
      ["https://www.tiktok.com/@user/video/123", "tiktok"],
      ["https://www.instagram.com/p/abc/", "instagram"],
      ["https://old.reddit.com/r/solana/comments/1", "reddit"],
      ["https://youtu.be/dQw4w9WgXcQ", "youtube"],
      ["https://m.facebook.com/watch/?v=1", "facebook"],
      ["https://www.threads.net/@meems/post/1", "threads"],
      ["https://bsky.app/profile/alice.bsky.social/post/1", "bluesky"],
      ["https://warpcast.com/dwr/0x123", "farcaster"],
      ["https://t.me/solana/42", "telegram"],
      ["https://example.com/meme.png", "other"],
      ["https://x.com.evil.example/jack/status/20", "other"],
      ["/api/media/abcdef", "upload"],
      ["upload", "upload"],
    ];

    for (const [url, expected] of cases) {
      const res = await rpc(h, "tools/call", { name: "classify_origin", arguments: { url } });
      const payload = parseToolPayload(res.body);
      expect(payload.isError).toBe(false);
      expect(payload.data["platform"]).toBe(expected);
    }
  });

  test("executes simulate_launch deterministically with the one published fee split", async () => {
    const h = harness();
    const args = {
      name: "Doge Annual",
      symbol: "DOGEA",
      tier: "ANNUAL",
      sourceUrl: "https://x.com/jack/status/20",
    };
    const first = parseToolPayload(
      (await rpc(h, "tools/call", { name: "simulate_launch", arguments: args })).body,
    );
    const second = parseToolPayload(
      (await rpc(h, "tools/call", { name: "simulate_launch", arguments: args })).body,
    );
    expect(first.isError).toBe(false);
    expect(first.data).toMatchObject({
      simulated: true,
      trustLevel: "SERVER_MANAGED",
      name: "Doge Annual",
      symbol: "DOGEA",
      tier: "ANNUAL",
      mode: "HIGH",
      feeSplitBps: { creatorBps: "2000", survivalBps: "2000", treasuryBps: "6000" },
      startedAt: h.clock.now,
      durationSeconds: 31_536_000,
      expiresAt: h.clock.now + 31_536_000,
      origin: { platform: "x", isXPost: true },
    });
    expect(first.data["receiptId"]).toBe(second.data["receiptId"]);
  });

  test("reads live coins, profiles, and leaderboards via tools/call", async () => {
    const h = harness();
    const coin = await launched(h);

    const listed = parseToolPayload(
      (
        await rpc(h, "tools/call", {
          name: "list_meemcoins",
          arguments: { feed: "NEW", q: "TST", limit: 10 },
        })
      ).body,
    );
    expect(listed.isError).toBe(false);
    expect(listed.data["count"]).toBe(1);

    const single = parseToolPayload(
      (await rpc(h, "tools/call", { name: "get_meemcoin", arguments: { mint: coin.mint } })).body,
    );
    expect(single.isError).toBe(false);
    expect(single.data["coin"]).toMatchObject({ mint: coin.mint, symbol: "TST" });

    const board = parseToolPayload(
      (await rpc(h, "tools/call", { name: "get_leaderboard", arguments: { kind: "kings" } })).body,
    );
    expect(board.isError).toBe(false);
    expect(board.data["board"]).toBe("KINGS");

    const prof = parseToolPayload(
      (await rpc(h, "tools/call", { name: "get_profile", arguments: { wallet: coin.creator } }))
        .body,
    );
    expect(prof.isError).toBe(false);
    expect(prof.data["profile"]).toMatchObject({ wallet: coin.creator, coinsCreated: 1 });
  });

  test("exposes meems://config and meems://rules without leaking secrets, and returns -32601 for unknown methods", async () => {
    const h = harness({
      ADMIN_TOKEN: "super-secret-admin-token",
      SOLANA_RPC_URL: "https://secret-rpc.example/key",
    });

    const listRes = await rpc(h, "resources/list");
    const listResult = listRes.body["result"];
    const resources =
      isRecord(listResult) && Array.isArray(listResult["resources"]) ? listResult["resources"] : [];
    expect(resources.map((r) => (isRecord(r) ? r["uri"] : null))).toEqual([
      "meems://config",
      "meems://rules",
    ]);

    const configRes = await rpc(h, "resources/read", { uri: "meems://config" });
    const configResult = configRes.body["result"];
    const configContent =
      isRecord(configResult) && Array.isArray(configResult["contents"])
        ? configResult["contents"][0]
        : null;
    const configText =
      isRecord(configContent) && typeof configContent["text"] === "string"
        ? configContent["text"]
        : "";
    expect(configText).not.toContain("super-secret-admin-token");
    expect(configText).not.toContain("secret-rpc.example");
    expect(JSON.parse(configText)).toMatchObject({
      cluster: "devnet",
      trustLevel: "SERVER_MANAGED",
    });

    const rulesRes = await rpc(h, "resources/read", { uri: "meems://rules" });
    const rulesResult = rulesRes.body["result"];
    const rulesContent =
      isRecord(rulesResult) && Array.isArray(rulesResult["contents"])
        ? rulesResult["contents"][0]
        : null;
    const rulesText =
      isRecord(rulesContent) && typeof rulesContent["text"] === "string"
        ? rulesContent["text"]
        : "";
    expect(JSON.parse(rulesText)).toMatchObject({
      trustLevel: "SERVER_MANAGED",
      maxDurationDays: 365,
      durationTiersSeconds: { ANNUAL: 31_536_000 },
    });

    const unknown = await rpc(h, "does/not/exist", undefined, 99);
    expect(unknown.status).toBe(200);
    expect(unknown.body).toMatchObject({
      jsonrpc: "2.0",
      id: 99,
      error: { code: -32601 },
    });
  });
});
