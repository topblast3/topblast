import identityRegistryAbi from "@topblast/contracts/abi/TopBlastIdentityRegistry.json" with { type: "json" };
import type pg from "pg";
import type { Address, Hex } from "viem";

import { recordEvent, tryDecode, type RpcLog, type WorkerContext } from "./worker-events.js";

const zeroId = `0x${"0".repeat(64)}`;

interface AttestationArgs {
  account: Address;
  attestationId: Hex;
  expiresAt: bigint;
}

/**
 * Keeps the `identities` table in step with TopBlastIdentityRegistry. A zero
 * attestation ID is a revocation, as emitted by revokeAttestation.
 */
export async function indexIdentityLog(
  client: pg.PoolClient,
  log: RpcLog,
  context: WorkerContext,
): Promise<void> {
  const decoded = tryDecode(identityRegistryAbi, log);
  if (!decoded || decoded.eventName !== "AttestationUpdated") return;
  const args = decoded.args as unknown as AttestationArgs;
  const revoked = args.attestationId.toLowerCase() === zeroId;
  const expiresAt =
    revoked || args.expiresAt === 0n ? null : new Date(Number(args.expiresAt) * 1_000);

  await client.query(
    `insert into identities
       (chain_id, account_address, attestation_id, expires_at, revoked,
        last_transaction_hash, last_block_number, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, now())
     on conflict (chain_id, account_address) do update set
       attestation_id = excluded.attestation_id,
       expires_at = excluded.expires_at,
       revoked = excluded.revoked,
       last_transaction_hash = excluded.last_transaction_hash,
       last_block_number = excluded.last_block_number,
       updated_at = now()
     where identities.last_block_number <= excluded.last_block_number`,
    [
      context.chainId,
      args.account,
      revoked ? null : args.attestationId,
      expiresAt,
      revoked,
      log.transactionHash,
      log.blockNumber.toString(),
    ],
  );
  await recordEvent({
    client,
    log,
    name: decoded.eventName,
    payload: decoded.args,
    chainId: context.chainId,
  });
}
