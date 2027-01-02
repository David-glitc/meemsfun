/** Turns wallet, simulation and program errors into one short sentence for a person. */

export class NotConfirmedError extends Error {
  readonly signature: string;

  constructor(signature: string) {
    super(
      `Not confirmed yet. It may still go through, so check it before you try again: ${signature}`,
    );
    this.name = "NotConfirmedError";
    this.signature = signature;
  }
}

const RULES: readonly (readonly [RegExp, string])[] = [
  [
    /slippage|TooMuchSolRequired|TooLittleSolReceived|0x1771\b/i,
    "The price moved past your slippage limit. Get a new quote.",
  ],
  [
    /insufficient (lamports|funds)|InsufficientFundsForRent|InsufficientFundsForFee|custom program error: 0x1\b/i,
    "Not enough balance in this wallet for the amount plus network fees.",
  ],
  [
    /AccountNotFound|no record of a prior credit/i,
    "This wallet has no SOL yet. Add some for the amount and network fees.",
  ],
  [/blockhash ?not ?found|block height exceeded/i, "This took too long to sign. Try again."],
  [
    /PoolIsCompleted|PoolIsIncompleted|BondingCurveComplete/i,
    "This curve is full and is moving to its pool.",
  ],
];

/** `err` and `logs` come from a simulation, so nothing has been sent yet. */
export function explainFailure(err: unknown, logs: readonly string[] = []): string {
  const text = `${typeof err === "string" ? err : JSON.stringify(err)}\n${logs.join("\n")}`;
  const known = RULES.find(([pattern]) => pattern.test(text));
  if (known) {
    return known[1];
  }
  const program = /Error Message: ([^\n]+)/.exec(text)?.[1];
  if (program) {
    return `Solana rejected this: ${program.replace(/\.$/, "")}.`;
  }
  // Never swallow the cause: without it a failed launch cannot be diagnosed.
  const reason = shortReason(err);
  return reason
    ? `Solana rejected this transaction: ${reason}. Nothing was sent.`
    : "Solana rejected this transaction. Nothing was sent.";
}

/** The network's own words on one line, without the log dump a send error carries. */
function shortReason(err: unknown): string {
  const raw = typeof err === "string" ? err : (JSON.stringify(err) ?? "");
  const message = /Message: ([\s\S]*?)(?:\s*Logs:|\s*Catch the|$)/.exec(raw)?.[1] ?? raw;
  return message
    .replace(/^Transaction simulation failed: /, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.+$/, "")
    .slice(0, 160);
}

export function explainWalletError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  return /reject|denied|declin|cancel|exited/i.test(message)
    ? new Error("You declined in your wallet. Nothing was sent.")
    : new Error(`Your wallet could not sign: ${message}`);
}

export function explainLandedFailure(err: unknown, signature: string): string {
  const known = RULES.find(([pattern]) => pattern.test(JSON.stringify(err)));
  return `${known ? known[1] : "Solana rejected this transaction."} Only the network fee was spent: ${signature}`;
}
