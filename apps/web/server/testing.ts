/** Test harness: the real API on an in-memory SQLite, with a scripted Solana and clock. */
import { Database } from "bun:sqlite";
import { type AuthAction, authMessage, type SignedRequest } from "../src/lib/launchpad/types.ts";
import { Launchpad } from "./api.ts";
import { type Db, type Row, SCHEMA } from "./db.ts";
import { type Env, readConfig } from "./env.ts";
import { isRecord, type Json } from "./http.ts";
import { base58Encode } from "./keys.ts";
import { OPS_SCHEMA, Ops } from "./ops.ts";
import { migratePush, PUSH_SCHEMA, Push } from "./push.ts";
import type { Fetch } from "./rpc.ts";
import { Store } from "./store.ts";

export const ORIGIN = "https://meems.test";
export const VAULT = "HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC";
export const CONFIG = "DbCRBj8McvPYHJG1ukj8RE15h2dCNUdTAESG49XpQ44u";

export function memoryDb(): Db {
  const sqlite = new Database(":memory:");
  const db: Db = {
    all: (query, ...params) =>
      sqlite
        .query<Row, (string | number | null | Uint8Array)[]>(query)
        .all(...params.map((p) => (p instanceof ArrayBuffer ? new Uint8Array(p) : p))),
    transaction: (work) => sqlite.transaction(work)(),
  };
  for (const statement of [...SCHEMA, ...OPS_SCHEMA, ...PUSH_SCHEMA]) {
    db.all(statement);
  }
  migratePush(db);
  return db;
}

export type Harness = ReturnType<typeof harness>;

export function harness(env: Omit<Env, "ASSETS" | "LAUNCHPAD"> = {}, fetcher?: Fetch) {
  const clock = { now: 1_800_000_000 };
  const transactions = new Map<string, unknown>();
  /** Answers for every other RPC method. */
  const chain = { answer: (_method: string, _params: readonly unknown[]): unknown => null };
  const wakes: number[] = [];
  const config = readConfig({
    MEEMS_TREASURY_VAULT: VAULT,
    MEEMS_DBC_QUICK: CONFIG,
    MEEMS_DBC_STANDARD: "Hv8Lmzmnju6m7kcokVKvwqz7QPmdX9XfKjJsXz8RXcjp",
    MEEMS_DBC_HIGH: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
    ...env,
  });
  const db = memoryDb();
  const store = new Store(db, config.cluster);
  const push = new Push(db, fetcher ?? (() => Promise.reject(new Error("offline"))));
  const api = new Launchpad({
    store,
    ops: new Ops(db),
    push,
    config,
    rpc: async (method, params) =>
      method === "getTransaction"
        ? (transactions.get(String(params[0])) ?? null)
        : chain.answer(method, params),
    fetcher: fetcher ?? (() => Promise.reject(new Error("offline"))),
    jupiterKey: undefined,
    adminToken: env.ADMIN_TOKEN,
    now: () => clock.now,
    wakeAt: (seconds) => wakes.push(seconds),
  });
  const send = async (
    path: string,
    init?: RequestInit,
  ): Promise<{ status: number; body: Json }> => {
    const reply = await api.handle(new Request(`${ORIGIN}${path}`, init));
    const body: unknown = await reply.json();
    return { status: reply.status, body: isRecord(body) ? body : {} };
  };
  const post = (path: string, body: unknown) =>
    send(path, { method: "POST", headers: { origin: ORIGIN }, body: JSON.stringify(body) });
  return { api, store, push, db, clock, transactions, chain, wakes, send, post };
}

export type Wallet = {
  readonly address: string;
  sign<T>(action: AuthAction, payload: T, issuedAt: number): Promise<SignedRequest<T>>;
};

export async function newWallet(): Promise<Wallet> {
  const pair = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  if (!("privateKey" in pair)) {
    throw new Error("No key pair");
  }
  const address = base58Encode(
    new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
  );
  return {
    address,
    sign: async (action, payload, issuedAt) => {
      const nonce = crypto.randomUUID();
      const message = authMessage(action, address, issuedAt, nonce, JSON.stringify(payload));
      const raw = await crypto.subtle.sign(
        "Ed25519",
        pair.privateKey,
        new TextEncoder().encode(message),
      );
      return {
        wallet: address,
        issuedAt,
        nonce,
        signature: base58Encode(new Uint8Array(raw)),
        payload,
      };
    },
  };
}

let counter = 0;
/** A well-formed, made-up signature or address. */
export function unique(length: 32 | 64): string {
  counter += 1;
  const bytes = new Uint8Array(length).fill(7);
  new DataView(bytes.buffer).setUint32(1, counter);
  return base58Encode(bytes);
}
