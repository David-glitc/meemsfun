import { main } from "../apps/web/src/lib/solana/go-live.ts";

await main(process.argv[2]).catch((error: unknown) => {
  process.stderr.write(`Stopped: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
