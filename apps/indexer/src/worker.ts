import { readFile } from "node:fs/promises";
import path from "node:path";

import pg from "pg";
import { createPublicClient, http, type Address } from "viem";

import { indexCurveLog, type RpcLog, type WorkerContext } from "./worker-events.js";
import { indexIdentityLog } from "./worker-identity.js";
import { extractLaunchedCurve, indexLaunchLog } from "./worker-launch.js";

const chainId = 46_630;
const deploymentBlock = 156_271_712n;
const confirmationDepth = 2n;
const batchSize = 500n;
const environment = process.argv[2]
  ? parseEnvironment(await readFile(path.resolve(process.cwd(), process.argv[2]), "utf8"))
  : runtimeEnvironment();
const rpcUrl = required("TOPBLAST_RPC_URL");
const factory = address(required("TOPBLAST_FACTORY_ADDRESS"));
// Optional: creator attestations are indexed once the identity registry is configured.
const identityRegistry = environment.TOPBLAST_IDENTITY_REGISTRY_ADDRESS?.trim()
  ? address(environment.TOPBLAST_IDENTITY_REGISTRY_ADDRESS.trim())
  : null;
const pool = new pg.Pool({
  connectionString: required("DATABASE_URL"),
  max: Number(environment.INDEXER_DATABASE_POOL_MAX || "5"),
  ssl: { rejectUnauthorized: false },
});
const rpc = createPublicClient({ transport: http(rpcUrl) });
const workerContext: WorkerContext = {
  chainId,
  readContract: (contract, abi, functionName) =>
    rpc.readContract({ address: contract, abi, functionName } as never),
  getBlockTimestamp: async (blockNumber) => {
    const block = await rpc.getBlock({ blockNumber });
    return new Date(Number(block.timestamp) * 1_000);
  },
};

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
  const [launchLogs, finalBlock, identityLogs] = await Promise.all([
    rpc.getLogs({ address: factory, fromBlock, toBlock }),
    rpc.getBlock({ blockNumber: toBlock }),
    identityRegistry === null
      ? Promise.resolve([])
      : rpc.getLogs({ address: identityRegistry, fromBlock, toBlock }),
  ]);
  const curveLogs = await fetchCurveLogs(launchLogs, fromBlock, toBlock);
  const client = await pool.connect();

  try {
    await client.query("begin");
    for (const log of launchLogs) await indexLaunchLog(client, log, workerContext);
    for (const log of curveLogs) await indexCurveLog(client, log, workerContext);
    for (const log of identityLogs) await indexIdentityLog(client, log, workerContext);
    await persistBlockCheckpoint(client, toBlock, finalBlock);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

async function fetchCurveLogs(launchLogs: readonly RpcLog[], fromBlock: bigint, toBlock: bigint) {
  const curves = new Set(await knownCurves());
  for (const log of launchLogs) {
    const curve = extractLaunchedCurve(log);
    if (curve) curves.add(curve);
  }
  if (curves.size === 0) return [];
  return rpc.getLogs({ address: [...curves], fromBlock, toBlock });
}

async function persistBlockCheckpoint(
  client: pg.PoolClient,
  toBlock: bigint,
  finalBlock: { hash: string; parentHash: string; timestamp: bigint },
) {
  const blockTimestamp = new Date(Number(finalBlock.timestamp) * 1_000);
  await client.query(
    `insert into chain_blocks
       (chain_id, block_number, block_hash, parent_hash, block_timestamp, canonical)
     values ($1, $2, $3, $4, $5, true)
     on conflict do nothing`,
    [chainId, toBlock.toString(), finalBlock.hash, finalBlock.parentHash, blockTimestamp],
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
}

async function knownCurves(): Promise<Address[]> {
  const result = await pool.query("select curve_address from tokens where chain_id = $1", [
    chainId,
  ]);
  return result.rows.map((row) => address(row.curve_address));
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
