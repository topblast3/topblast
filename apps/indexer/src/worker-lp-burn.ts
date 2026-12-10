import adapterAbi from "@topblast/contracts/abi/TopBlastV4GraduationAdapter.json" with { type: "json" };
import type pg from "pg";
import type { Address, Hex } from "viem";

import { recordEvent, tryDecode, type RpcLog, type WorkerContext } from "./worker-events.js";

/** TopBlastV4GraduationAdapter.DEAD: every graduation sends the LP position NFT here. */
const deadAddress: Address = "0x000000000000000000000000000000000000dEaD";

export interface LpBurnContext extends WorkerContext {
  /** Logs of a mined transaction's receipt. */
  readonly getReceiptLogs: (hash: Hex) => Promise<readonly RpcLog[]>;
}

interface PositionBurnedArgs {
  readonly token: Address;
  readonly positionId: bigint;
  readonly burnedTokens: bigint;
  readonly nativeRefund: bigint;
}

/**
 * Records the LP burn of graduated tokens that have none yet. The graduation adapter emits
 * PositionBurned inside the curve's graduate() transaction, so the event is read from the
 * receipt of that transaction (graduation_operations.transaction_hash) instead of watching
 * adapter addresses, which the factory owner can replace. `transactionHashes` limits the
 * scan to graduations of the current batch; null backfills every graduated token.
 */
export async function recordLpBurns(
  client: pg.PoolClient,
  context: LpBurnContext,
  transactionHashes: readonly Hex[] | null,
): Promise<number> {
  if (transactionHashes !== null && transactionHashes.length === 0) return 0;
  const pending = await client.query(
    `select g.token_address, g.pool_address, g.transaction_hash
       from graduation_operations g
       left join lp_dispositions l
         on l.chain_id = g.chain_id and l.token_address = g.token_address
      where g.chain_id = $1
        and g.status = 'confirmed'
        and g.transaction_hash is not null
        and g.pool_address is not null
        and l.token_address is null
        and ($2::text[] is null or lower(g.transaction_hash) = any($2::text[]))`,
    [context.chainId, transactionHashes?.map((hash) => hash.toLowerCase()) ?? null],
  );

  let recorded = 0;
  for (const row of pending.rows) {
    const token = (row.token_address as string).toLowerCase();
    const logs = await context.getReceiptLogs(row.transaction_hash as Hex);
    for (const log of logs) {
      const decoded = tryDecode(adapterAbi, log);
      if (!decoded || decoded.eventName !== "PositionBurned") continue;
      const args = decoded.args as unknown as PositionBurnedArgs;
      if (args.token.toLowerCase() !== token) continue;
      const timestamp = await context.getBlockTimestamp(log.blockNumber);
      await client.query(
        `insert into lp_dispositions
           (chain_id, token_address, pool_address, position_id, disposition, destination_address,
            burned_token_amount, native_refund_amount, transaction_hash, log_index, block_number,
            block_timestamp)
         values ($1, $2, $3, $4, 'burned', $5, $6, $7, $8, $9, $10, $11)
         on conflict do nothing`,
        [
          context.chainId,
          row.token_address,
          row.pool_address,
          args.positionId.toString(),
          deadAddress,
          args.burnedTokens.toString(),
          args.nativeRefund.toString(),
          log.transactionHash,
          log.logIndex,
          log.blockNumber.toString(),
          timestamp,
        ],
      );
      if (args.burnedTokens > 0n) {
        await client.query(
          `insert into burns
             (chain_id, asset_address, amount, burn_type, transaction_hash, log_index,
              block_number, block_timestamp)
           values ($1, $2, $3, 'graduation_residual', $4, $5, $6, $7)
           on conflict do nothing`,
          [
            context.chainId,
            row.token_address,
            args.burnedTokens.toString(),
            log.transactionHash,
            log.logIndex,
            log.blockNumber.toString(),
            timestamp,
          ],
        );
      }
      await recordEvent({
        client,
        log,
        name: "PositionBurned",
        payload: decoded.args,
        chainId: context.chainId,
      });
      recorded += 1;
      break;
    }
  }
  return recorded;
}
