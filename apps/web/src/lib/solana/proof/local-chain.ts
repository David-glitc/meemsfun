/**
 * An in-process Solana that answers JSON-RPC, for proving flows without funds.
 * Programs and accounts are copied, read-only, from a live cluster the first time they are used,
 * so the bytecode that runs is what is deployed there. Development only.
 */
import { address, getBase58Encoder, getTransactionDecoder, lamports } from "@solana/kit";
import { type AccountInfo, Connection, PublicKey, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { FailedTransactionMetadata, LiteSVM } from "litesvm";

const UPGRADEABLE_LOADER = "BPFLoaderUpgradeab1e11111111111111111111111";
const PROGRAM_DATA_HEADER = 45;
const TOKEN_PROGRAMS = [
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
];

type RpcRequest = { readonly id: string; readonly method: string; readonly params: unknown[] };

export class LocalChain {
  readonly svm = new LiteSVM().withTransactionHistory(10_000n);
  readonly methods = new Set<string>();
  readonly #known = new Set<string>();
  readonly #landed = new Map<string, { readonly err: unknown }>();
  readonly #source: Connection;
  readonly connection: Connection;

  constructor(sourceUrl: string) {
    this.#source = new Connection(sourceUrl, "confirmed");
    const clock = this.svm.getClock();
    clock.unixTimestamp = BigInt(Math.floor(Date.now() / 1_000));
    this.svm.setClock(clock);
    const answer = async (_url: unknown, init?: { readonly body?: unknown }) => {
      const request: RpcRequest = JSON.parse(String(init?.body));
      this.methods.add(request.method);
      const reply = await this.#handle(request).then(
        (result) => ({ result }),
        (error: unknown) => ({ error: { code: -32_002, message: String(error) } }),
      );
      return Response.json({ jsonrpc: "2.0", id: request.id, ...reply });
    };
    this.connection = new Connection("http://local-chain", {
      commitment: "confirmed",
      fetch: Object.assign(answer, { preconnect: () => undefined }),
    });
  }

  fund(to: PublicKey, sol: number): void {
    this.#known.add(to.toBase58());
    this.svm.airdrop(address(to.toBase58()), lamports(BigInt(Math.round(sol * 1e9))));
  }

  /** Moves the clock and retires the old blockhash, so equal transactions stay distinct. */
  #tick(): void {
    this.svm.expireBlockhash();
    const clock = this.svm.getClock();
    clock.slot += 1n;
    clock.unixTimestamp += 1n;
    this.svm.setClock(clock);
  }

  async #load(keys: readonly string[]): Promise<void> {
    const missing = [...new Set(keys)].filter(
      (key) => !this.#known.has(key) && !this.svm.getAccount(address(key)).exists,
    );
    for (const key of missing) {
      const found = await this.#source.getAccountInfo(new PublicKey(key));
      if (found) {
        await this.#copy(key, found);
      }
      // Only now: a request that failed has to be asked again next time.
      this.#known.add(key);
    }
  }

  async #copy(key: string, found: AccountInfo<Uint8Array>): Promise<void> {
    if (found.executable && found.owner.toBase58() === UPGRADEABLE_LOADER) {
      const data = await this.#source.getAccountInfo(new PublicKey(found.data.slice(4, 36)));
      if (!data) {
        throw new Error(`No bytecode for ${key}`);
      }
      this.svm.addProgram(address(key), data.data.subarray(PROGRAM_DATA_HEADER));
      return;
    }
    this.svm.setAccount({
      address: address(key),
      data: new Uint8Array(found.data),
      executable: found.executable,
      lamports: lamports(BigInt(found.lamports)),
      programAddress: address(found.owner.toBase58()),
      space: BigInt(found.data.length),
    });
  }

  #read(key: string): unknown {
    const account = this.svm.getAccount(address(key));
    return account.exists
      ? {
          data: [Buffer.from(account.data).toString("base64"), "base64"],
          executable: account.executable,
          lamports: Number(account.lamports),
          owner: account.programAddress,
          rentEpoch: 0,
        }
      : null;
  }

  async #handle({ method, params }: RpcRequest): Promise<unknown> {
    const context = { slot: Number(this.svm.getClock().slot) };
    const [first, second] = params;
    switch (method) {
      case "getAccountInfo":
        await this.#load([String(first)]);
        return { context, value: this.#read(String(first)) };
      case "getBalance":
        return { context, value: Number(this.svm.getBalance(address(String(first))) ?? 0n) };
      case "getMultipleAccounts": {
        const keys = Array.isArray(first) ? first.map(String) : [];
        await this.#load(keys);
        return { context, value: keys.map((key) => this.#read(key)) };
      }
      case "getLatestBlockhash":
        return {
          context,
          value: { blockhash: this.svm.latestBlockhash(), lastValidBlockHeight: 1_000_000_000 },
        };
      case "getBlockHeight":
      case "getSlot":
        return context.slot;
      case "getBlockTime":
        return Number(this.svm.getClock().unixTimestamp);
      case "getEpochInfo":
        return { epoch: 0, slotIndex: 0, slotsInEpoch: 432_000, absoluteSlot: context.slot };
      case "getMinimumBalanceForRentExemption":
        return Number(this.svm.minimumBalanceForRentExemption(BigInt(Number(first))));
      case "getRecentPrioritizationFees":
        return [];
      case "getSignatureStatuses": {
        const signatures = Array.isArray(first) ? first.map(String) : [];
        return {
          context,
          value: signatures.map((signature) => {
            const landed = this.#landed.get(signature);
            return landed
              ? { slot: context.slot, confirmations: 1, confirmationStatus: "confirmed", ...landed }
              : null;
          }),
        };
      }
      case "getTokenAccountsByOwner":
        return { context, value: this.#tokenAccounts(String(first), JSON.stringify(second)) };
      case "simulateTransaction":
        return { context, value: await this.#run(String(first), true) };
      case "sendTransaction": {
        const { err, logs, signature } = await this.#run(String(first), false);
        if (err) {
          throw new Error(`${err}\n${logs.join("\n")}`);
        }
        return signature;
      }
      default:
        throw new Error(`The local chain does not answer ${method}`);
    }
  }

  #tokenAccounts(owner: string, filter: string): unknown[] {
    const ownerBytes = Buffer.from(getBase58Encoder().encode(owner));
    return TOKEN_PROGRAMS.filter((program) => filter.includes(program))
      .flatMap((program) => this.svm.getProgramAccounts(address(program)))
      .filter(({ data }) => data.length >= 165 && ownerBytes.equals(data.slice(32, 64)))
      .map((account) => ({ pubkey: account.address, account: this.#read(account.address) }));
  }

  async #run(
    base64: string,
    simulate: boolean,
  ): Promise<{ err: string | null; logs: string[]; unitsConsumed: number; signature: string }> {
    const bytes = new Uint8Array(Buffer.from(base64, "base64"));
    const transaction = VersionedTransaction.deserialize(bytes);
    await this.#load(transaction.message.staticAccountKeys.map((key) => key.toBase58()));
    const decoded = getTransactionDecoder().decode(bytes);
    if (simulate) {
      this.svm.withSigverify(false);
      const result = this.svm.simulateTransaction(decoded);
      this.svm.withSigverify(true);
      const failed = result instanceof FailedTransactionMetadata;
      const meta = result.meta();
      return {
        err: failed ? String(result.err()) : null,
        logs: meta.logs(),
        unitsConsumed: Number(meta.computeUnitsConsumed()),
        signature: "",
      };
    }
    const result = this.svm.sendTransaction(decoded);
    const failed = result instanceof FailedTransactionMetadata;
    const meta = failed ? result.meta() : result;
    const first = transaction.signatures[0] ?? new Uint8Array();
    const signature = bs58.encode(first);
    if (!failed) {
      this.#landed.set(signature, { err: null });
      this.#tick();
    }
    return {
      err: failed ? String(result.err()) : null,
      logs: meta.logs(),
      unitsConsumed: Number(meta.computeUnitsConsumed()),
      signature,
    };
  }
}
