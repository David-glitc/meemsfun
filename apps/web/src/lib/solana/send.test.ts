import { describe, expect, test } from "bun:test";
import { Connection, Keypair, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { signAndSend } from "./send.ts";

const reply = (body: object): Response =>
  new Response(JSON.stringify({ jsonrpc: "2.0", ...body }), {
    headers: { "content-type": "application/json" },
  });

async function attempt(simulated: unknown) {
  const payer = Keypair.generate();
  const preflights: boolean[] = [];
  const fetcher = async (_url: unknown, init?: { body?: unknown }): Promise<Response> => {
    const call: { id: string; method: string; params: [string, { skipPreflight?: boolean }] } =
      JSON.parse(String(init?.body));
    if (call.method === "sendTransaction") {
      preflights.push(!call.params[1].skipPreflight);
      return call.params[1].skipPreflight
        ? reply({ id: call.id, result: bs58.encode(new Uint8Array(64).fill(1)) })
        : reply({
            id: call.id,
            error: {
              code: -32002,
              message: "Transaction simulation failed",
              data: { err: "BlockhashNotFound", logs: [] },
            },
          });
    }
    if (call.method === "simulateTransaction") {
      return reply({
        id: call.id,
        result: { context: { slot: 1 }, value: { err: simulated, logs: [] } },
      });
    }
    return reply({
      id: call.id,
      result: {
        context: { slot: 1 },
        value: [{ slot: 1, confirmations: 1, confirmationStatus: "confirmed", err: null }],
      },
    });
  };
  const transaction = new VersionedTransaction(
    new TransactionMessage({
      payerKey: payer.publicKey,
      recentBlockhash: bs58.encode(new Uint8Array(32).fill(2)),
      instructions: [],
    }).compileToV0Message(),
  );
  const sent = signAndSend(
    new Connection("http://rpc.test", {
      fetch: Object.assign(fetcher, { preconnect: fetch.preconnect }),
    }),
    {
      transaction,
      lastValidBlockHeight: 100,
      cluster: "mainnet-beta",
      wallet: {
        address: payer.publicKey.toBase58(),
        signTransaction: async (bytes) => {
          const signed = VersionedTransaction.deserialize(bytes);
          signed.sign([payer]);
          return signed.serialize();
        },
      },
    },
  );
  return { sent, preflights };
}

describe("signAndSend", () => {
  test("sends a sound transaction that a lagging node refused without a reason", async () => {
    const { sent, preflights } = await attempt(null);
    expect((await sent).signature.length).toBeGreaterThan(60);
    expect(preflights).toEqual([true, false]);
  });

  test("gives the reason, and sends nothing more, when the transaction is at fault", async () => {
    const { sent, preflights } = await attempt({ InstructionError: [1, { Custom: 6004 }] });
    await expect(sent).rejects.toThrow("6004");
    expect(preflights).toEqual([true]);
  });
});
