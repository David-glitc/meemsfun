/** The Squads v4 treasury: addresses, creation, and spending through approved vault transactions. */

import { DynamicBondingCurveClient } from "@meteora-ag/dynamic-bonding-curve-sdk";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import type { Connection, TransactionInstruction } from "@solana/web3.js";
import { PublicKey, SystemProgram, TransactionMessage } from "@solana/web3.js";
import * as multisig from "@sqds/multisig";
import BN from "bn.js";

const { Permission, Permissions } = multisig.types;
export const THRESHOLD = 2;
/** An empty vault cannot open the account its first fees arrive in, so it starts with this. */
export const VAULT_SEED_LAMPORTS = 20_000_000;

export function treasuryAddresses(createKey: PublicKey): {
  readonly multisigPda: PublicKey;
  readonly vault: PublicKey;
} {
  const [multisigPda] = multisig.getMultisigPda({ createKey });
  const [vault] = multisig.getVaultPda({ multisigPda, index: 0 });
  return { multisigPda, vault };
}

/** Two of three must sign. Members can only be changed by the members themselves. */
export async function createTreasury(
  connection: Connection,
  input: {
    readonly createKey: PublicKey;
    readonly payer: PublicKey;
    readonly members: readonly PublicKey[];
  },
): Promise<readonly TransactionInstruction[]> {
  const { multisigPda, vault } = treasuryAddresses(input.createKey);
  const [programConfigPda] = multisig.getProgramConfigPda({});
  const config = await multisig.accounts.ProgramConfig.fromAccountAddress(
    connection,
    programConfigPda,
  );
  const create = multisig.instructions.multisigCreateV2({
    createKey: input.createKey,
    creator: input.payer,
    multisigPda,
    configAuthority: null,
    threshold: THRESHOLD,
    members: input.members.map((key) => ({ key, permissions: Permissions.all() })),
    timeLock: 0,
    treasury: config.treasury,
    rentCollector: null,
  });
  const seed = SystemProgram.transfer({
    fromPubkey: input.payer,
    toPubkey: vault,
    lamports: VAULT_SEED_LAMPORTS,
  });
  return [create, seed];
}

export async function readTreasury(connection: Connection, multisigPda: PublicKey) {
  const state = await multisig.accounts.Multisig.fromAccountAddress(connection, multisigPda);
  return {
    threshold: state.threshold,
    members: state.members.map(({ key }) => key.toBase58()),
    fixedAuthority: !state.configAuthority.equals(PublicKey.default),
    lastTransaction: BigInt(state.transactionIndex.toString()),
    canVote: state.members.filter(({ permissions }) =>
      Permissions.has(permissions, Permission.Vote),
    ).length,
  };
}

/** Wraps instructions the vault signs: propose and approve, second approval, then execute. */
export async function vaultSpend(
  connection: Connection,
  input: {
    readonly multisigPda: PublicKey;
    readonly vault: PublicKey;
    readonly first: PublicKey;
    readonly second: PublicKey;
    readonly instructions: readonly TransactionInstruction[];
  },
): Promise<{
  readonly propose: readonly TransactionInstruction[];
  readonly approve: TransactionInstruction;
  readonly execute: () => Promise<TransactionInstruction>;
}> {
  const { multisigPda, first, second } = input;
  const transactionIndex = (await readTreasury(connection, multisigPda)).lastTransaction + 1n;
  const { blockhash } = await connection.getLatestBlockhash();
  return {
    propose: [
      multisig.instructions.vaultTransactionCreate({
        multisigPda,
        transactionIndex,
        creator: first,
        vaultIndex: 0,
        ephemeralSigners: 0,
        transactionMessage: new TransactionMessage({
          payerKey: input.vault,
          recentBlockhash: blockhash,
          instructions: [...input.instructions],
        }),
      }),
      multisig.instructions.proposalCreate({ multisigPda, transactionIndex, creator: first }),
      multisig.instructions.proposalApprove({ multisigPda, transactionIndex, member: first }),
    ],
    approve: multisig.instructions.proposalApprove({
      multisigPda,
      transactionIndex,
      member: second,
    }),
    execute: async () =>
      (
        await multisig.instructions.vaultTransactionExecute({
          connection,
          multisigPda,
          transactionIndex,
          member: second,
        })
      ).instruction,
  };
}

/** Pulls the fees one coin's curve has set aside for MEEMS into the vault, as SOL. */
export async function claimCurveFees(
  connection: Connection,
  pool: PublicKey,
  vault: PublicKey,
): Promise<{ readonly owed: bigint; readonly instructions: readonly TransactionInstruction[] }> {
  const client = new DynamicBondingCurveClient(connection, "confirmed");
  const found = await client.state.getPool(pool);
  if (!found) {
    throw new Error(`No curve at ${pool.toBase58()}`);
  }
  // A coin launched under an earlier treasury pays that key, not this one, so there is nothing to claim.
  const settings = await client.state.getPoolConfig(found.poolState.config);
  if (!settings?.feeClaimer.equals(vault)) {
    return { owed: 0n, instructions: [] };
  }
  const { partnerQuoteFee } = found.poolState;
  const params = {
    feeClaimer: vault,
    payer: vault,
    pool,
    maxBaseAmount: new BN(0),
    maxQuoteAmount: partnerQuoteFee,
  };
  // Hooked coins (D21) are Token-2022 and have their own claim call.
  const mint = await connection.getAccountInfo(found.poolState.baseMint);
  const claim = mint?.owner.equals(TOKEN_2022_PROGRAM_ID)
    ? await client.partner.claimPartnerTradingFee2({ ...params, receiver: vault })
    : await client.partner.claimPartnerTradingFee(params);
  return { owed: BigInt(partnerQuoteFee.toString()), instructions: claim.instructions };
}
