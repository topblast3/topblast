import { readFile } from "node:fs/promises";
import path from "node:path";

import factoryAbi from "@topblast/contracts/abi/TopBlastLaunchFactory.json" with { type: "json" };
import tokenAbi from "@topblast/contracts/abi/TopBlastToken.json" with { type: "json" };
import curveAbi from "@topblast/contracts/abi/TopBlastCurve.json" with { type: "json" };
import pg from "pg";
import {
  createPublicClient,
  decodeEventLog,
  http,
  type Address,
  type Hex,
  zeroAddress,
} from "viem";

const chainId = 46_630;
const deploymentBlock = 156_271_712n;
const confirmationDepth = 2n;
const batchSize = 500n;
const environment = process.argv[2]
  ? parseEnvironment(await readFile(path.resolve(process.cwd(), process.argv[2]), "utf8"))
  : runtimeEnvironment();
const rpcUrl = required("TOPBLAST_RPC_URL");
const factory = address(required("TOPBLAST_FACTORY_ADDRESS"));
const pool = new pg.Pool({
  connectionString: required("DATABASE_URL"),
  max: Number(environment.INDEXER_DATABASE_POOL_MAX || "5"),
  ssl: { rejectUnauthorized: false },
});
const rpc = createPublicClient({ transport: http(rpcUrl) });

console.log("Topblast indexer starting on Robinhood testnet");
await synchronize();
console.log("Topblast indexer is following finalized blocks");

const timer = setInterval(() => void synchronize().catch(reportFailure), 4_000);
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    clearInterval(timer);
    void pool.end().finally(() => process.exit(0));
  });
}

async function synchronize() {
  const latest = await rpc.getBlockNumber();
  const target = latest > confirmationDepth ? latest - confirmationDepth : 0n;
  let cursor = await nextBlock();

  while (cursor <= target) {
    const end = min(cursor + batchSize - 1n, target);
    await indexRange(cursor, end);
    console.log(`Indexed blocks ${cursor}-${end}`);
    cursor = end + 1n;
  }
}

async function nextBlock(): Promise<bigint> {
  const result = await pool.query(
    "select finalized_block from sync_checkpoints where chain_id = $1",
    [chainId],
  );
  return result.rows[0] ? BigInt(result.rows[0].finalized_block) + 1n : deploymentBlock;
}

async function indexRange(fromBlock: bigint, toBlock: bigint) {
  const curves = await knownCurves();
  const [launchLogs, curveLogs, finalBlock] = await Promise.all([
    rpc.getLogs({ address: factory, fromBlock, toBlock }),
    curves.length === 0
      ? Promise.resolve([])
      : rpc.getLogs({ address: curves, fromBlock, toBlock }),
    rpc.getBlock({ blockNumber: toBlock }),
  ]);
  const client = await pool.connect();

  try {
    await client.query("begin");
    for (const log of launchLogs) await indexLaunch(client, log);
    for (const log of curveLogs) await indexCurveEvent(client, log);
    await client.query(
      `insert into chain_blocks
         (chain_id, block_number, block_hash, parent_hash, block_timestamp, canonical)
       values ($1, $2, $3, $4, $5, true)
       on conflict do nothing`,
      [
        chainId,
        toBlock.toString(),
        finalBlock.hash,
        finalBlock.parentHash,
        blockDate(finalBlock.timestamp),
      ],
    );
    await client.query(
      `insert into sync_checkpoints
         (chain_id, deployment_block, finalized_block, finalized_block_hash)
       values ($1, $2, $3, $4)
       on conflict (chain_id) do update set
         finalized_block = excluded.finalized_block,
         finalized_block_hash = excluded.finalized_block_hash,
         updated_at = now()`,
      [chainId, deploymentBlock.toString(), toBlock.toString(), finalBlock.hash],
    );
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

async function indexLaunch(client: pg.PoolClient, log: RpcLog) {
  if (log.topics.length === 0) return;
  let decoded;
  try {
    decoded = decodeEventLog({
      abi: factoryAbi,
      topics: log.topics as [Hex, ...Hex[]],
      data: log.data,
      strict: true,
    });
  } catch {
    return;
  }
  if (decoded.eventName !== "TokenLaunched") return;
  const args = decoded.args as unknown as {
    token: Address;
    curve: Address;
    creator: Address;
    symbol: string;
  };
  const [name, metadataUri, metadataHash, imageHash, feeRecipient, quote, creatorFeeBps, block] =
    await Promise.all([
      read(args.token, tokenAbi, "name"),
      read(args.token, tokenAbi, "metadataURI"),
      read(args.token, tokenAbi, "metadataHash"),
      read(args.token, tokenAbi, "imageHash"),
      read(args.curve, curveAbi, "feeRecipient"),
      read(args.curve, curveAbi, "quote"),
      read(args.curve, curveAbi, "creatorFeeBps"),
      rpc.getBlock({ blockNumber: log.blockNumber }),
    ]);
  await client.query(
    `insert into tokens
       (chain_id, token_address, curve_address, creator_address, fee_recipient, quote_address,
        name, symbol, metadata_uri, metadata_hash, image_hash, creator_fee_bps, launch_block,
        launch_transaction_hash, launched_at, lifecycle_status)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'active')
     on conflict (chain_id, token_address) do nothing`,
    [
      chainId,
      args.token,
      args.curve,
      args.creator,
      feeRecipient,
      quote === zeroAddress ? null : quote,
      name,
      args.symbol,
      metadataUri,
      metadataHash,
      imageHash,
      Number(creatorFeeBps),
      log.blockNumber.toString(),
      log.transactionHash,
      blockDate(block.timestamp),
    ],
  );
  await recordEvent(client, log, decoded.eventName, decoded.args);
}

async function indexCurveEvent(client: pg.PoolClient, log: RpcLog) {
  if (log.topics.length === 0) return;
  let decoded;
  try {
    decoded = decodeEventLog({
      abi: curveAbi,
      topics: log.topics as [Hex, ...Hex[]],
      data: log.data,
      strict: true,
    });
  } catch {
    return;
  }
  if (decoded.eventName !== "CurveTrade") return;
  const args = decoded.args as unknown as {
    token: Address;
    recipient: Address;
    isBuy: boolean;
    nativeAmount: bigint;
    tokenAmount: bigint;
    nativeRaised: bigint;
  };
  const block = await rpc.getBlock({ blockNumber: log.blockNumber });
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
      blockDate(block.timestamp),
    ],
  );
  await client.query(
    "update tokens set native_raised = $3, updated_at = now() where chain_id = $1 and token_address = $2",
    [chainId, args.token, args.nativeRaised.toString()],
  );
  await recordEvent(client, log, decoded.eventName, decoded.args);
}

async function recordEvent(client: pg.PoolClient, log: RpcLog, name: string, payload: unknown) {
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

async function knownCurves(): Promise<Address[]> {
  const result = await pool.query("select curve_address from tokens where chain_id = $1", [
    chainId,
  ]);
  return result.rows.map((row) => address(row.curve_address));
}

async function read(contract: Address, abi: readonly unknown[], functionName: string) {
  return rpc.readContract({ address: contract, abi, functionName } as never);
}

function blockDate(timestamp: bigint): Date {
  return new Date(Number(timestamp) * 1_000);
}

function bigintJson(_key: string, value: unknown) {
  return typeof value === "bigint" ? value.toString() : value;
}

function min(left: bigint, right: bigint) {
  return left < right ? left : right;
}

function reportFailure(error: unknown) {
  console.error(error instanceof Error ? error.message : "Indexer synchronization failed");
}

function required(name: string): string {
  const value = environment[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function address(value: string): Address {
  if (!/^0x[a-fA-F0-9]{40}$/u.test(value)) throw new Error("Invalid EVM address");
  return value as Address;
}

function parseEnvironment(source: string): Record<string, string> {
  return Object.fromEntries(
    source
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"))
      .map((line) => {
        const separator = line.indexOf("=");
        return [line.slice(0, separator), line.slice(separator + 1)];
      }),
  );
}

function runtimeEnvironment(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
}

type RpcLog = {
  readonly address: Address;
  readonly topics: readonly Hex[];
  readonly data: Hex;
  readonly blockNumber: bigint;
  readonly blockHash: Hex;
  readonly transactionHash: Hex;
  readonly logIndex: number;
};
