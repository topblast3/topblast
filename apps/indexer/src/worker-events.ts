import curveAbi from "@topblast/contracts/abi/TopBlastCurve.json" with { type: "json" };
import type pg from "pg";
import { decodeEventLog, type Address, type Hex } from "viem";

export type RpcLog = {
  readonly address: Address;
  readonly topics: readonly Hex[];
  readonly data: Hex;
  readonly blockNumber: bigint;
  readonly blockHash: Hex;
  readonly transactionHash: Hex;
  readonly logIndex: number;
};

export interface WorkerContext {
  readonly chainId: number;
  readonly readContract: (
    contract: Address,
    abi: readonly unknown[],
    fn: string,
  ) => Promise<unknown>;
  readonly getBlockTimestamp: (blockNumber: bigint) => Promise<Date>;
}

export async function indexCurveLog(
  client: pg.PoolClient,
  log: RpcLog,
  context: WorkerContext,
): Promise<void> {
  const decoded = tryDecode(curveAbi, log);
  if (!decoded) return;

  if (decoded.eventName === "CurveTrade") {
    await handleCurveTrade(client, log, decoded.args, context);
  } else if (decoded.eventName === "GraduationThresholdReached") {
    await handleThresholdReached(client, log, decoded.args, context);
  } else if (decoded.eventName === "Graduated") {
    await handleGraduated(client, log, decoded.args, context);
  } else if (decoded.eventName !== "GraduationAttempted") {
    return;
  }

  await recordEvent({
    client,
    log,
    name: decoded.eventName,
    payload: decoded.args,
    chainId: context.chainId,
  });
}

interface CurveTradeArgs {
  token: Address;
  recipient: Address;
  isBuy: boolean;
  nativeAmount: bigint;
  tokenAmount: bigint;
  nativeRaised: bigint;
}

async function handleCurveTrade(
  client: pg.PoolClient,
  log: RpcLog,
  rawArgs: unknown,
  context: WorkerContext,
) {
  const args = rawArgs as CurveTradeArgs;
  const timestamp = await context.getBlockTimestamp(log.blockNumber);
  await insertTrade({ client, log, args, chainId: context.chainId, timestamp });
  await client.query(
    "update tokens set native_raised = $3, updated_at = now() where chain_id = $1 and token_address = $2",
    [context.chainId, args.token, args.nativeRaised.toString()],
  );
}

async function insertTrade(input: {
  client: pg.PoolClient;
  log: RpcLog;
  args: CurveTradeArgs;
  chainId: number;
  timestamp: Date;
}) {
  const { client, log, args, chainId, timestamp } = input;
  await client.query(
    `insert into trades
       (chain_id, token_address, curve_address, recipient_address, side, native_amount,
        token_amount, native_raised_after, transaction_hash, log_index, block_number, block_timestamp)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     on conflict (chain_id, transaction_hash, log_index) do nothing`,
    [
      chainId,
      args.token,
      log.address,
      args.recipient,
      args.isBuy ? "buy" : "sell",
      args.nativeAmount.toString(),
      args.tokenAmount.toString(),
      args.nativeRaised.toString(),
      log.transactionHash,
      log.logIndex,
      log.blockNumber.toString(),
      timestamp,
    ],
  );
}

async function handleThresholdReached(
  client: pg.PoolClient,
  log: RpcLog,
  rawArgs: unknown,
  context: WorkerContext,
) {
  const args = rawArgs as { token: Address; nativeRaised: bigint };
  const reachedAt = await context.getBlockTimestamp(log.blockNumber);
  await client.query(
    `update tokens
       set lifecycle_status = 'graduating', native_raised = $3, updated_at = now()
     where chain_id = $1 and token_address = $2 and lifecycle_status = 'active'`,
    [context.chainId, args.token, args.nativeRaised.toString()],
  );
  await client.query(
    `insert into graduation_operations
       (chain_id, token_address, curve_address, status, threshold_block, threshold_reached_at)
     values ($1, $2, $3, 'threshold_reached', $4, $5)
     on conflict (chain_id, token_address) do nothing`,
    [context.chainId, args.token, log.address, log.blockNumber.toString(), reachedAt],
  );
}

async function handleGraduated(
  client: pg.PoolClient,
  log: RpcLog,
  rawArgs: unknown,
  context: WorkerContext,
) {
  const args = rawArgs as { token: Address; pool: Address };
  const completedAt = await context.getBlockTimestamp(log.blockNumber);
  await client.query(
    `update tokens
       set lifecycle_status = 'graduated', graduation_pool = $3, updated_at = now()
     where chain_id = $1 and token_address = $2`,
    [context.chainId, args.token, args.pool],
  );
  await client.query(
    `insert into graduation_operations
       (chain_id, token_address, curve_address, status, pool_address, transaction_hash, completed_at)
     values ($1, $2, $3, 'confirmed', $4, $5, $6)
     on conflict (chain_id, token_address) do update set
       status = 'confirmed',
       pool_address = excluded.pool_address,
       transaction_hash = excluded.transaction_hash,
       completed_at = excluded.completed_at,
       failure_code = null,
       next_attempt_at = null,
       updated_at = now()`,
    [context.chainId, args.token, log.address, args.pool, log.transactionHash, completedAt],
  );
}

export async function recordEvent(input: {
  client: pg.PoolClient;
  log: RpcLog;
  name: string;
  payload: unknown;
  chainId: number;
}) {
  const { client, log, name, payload, chainId } = input;
  await client.query(
    `insert into indexed_events
       (chain_id, transaction_hash, log_index, block_number, block_hash, contract_address,
        event_name, payload, canonical)
     values ($1,$2,$3,$4,$5,$6,$7,$8,true)
     on conflict (chain_id, transaction_hash, log_index) do nothing`,
    [
      chainId,
      log.transactionHash,
      log.logIndex,
      log.blockNumber.toString(),
      log.blockHash,
      log.address,
      name,
      JSON.stringify(payload, bigintJson),
    ],
  );
}

export function tryDecode(abi: readonly unknown[], log: RpcLog) {
  if (log.topics.length === 0) return null;
  try {
    return decodeEventLog({
      abi,
      topics: log.topics as [Hex, ...Hex[]],
      data: log.data,
      strict: true,
    });
  } catch {
    return null;
  }
}

function bigintJson(_key: string, value: unknown) {
  return typeof value === "bigint" ? value.toString() : value;
}
