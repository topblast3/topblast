import { readFile } from "node:fs/promises";
import path from "node:path";

import curveAbi from "@topblast/contracts/abi/TopBlastCurve.json" with { type: "json" };
import pg from "pg";
import { createPublicClient, getAddress, http, type Address, type Hex } from "viem";

import { waitWhileComingSoon } from "./coming-soon.js";
import { indexCurveLog, tryDecode, type RpcLog, type WorkerContext } from "./worker-events.js";
import { indexIdentityLog } from "./worker-identity.js";
import { extractLaunchedCurve, indexLaunchLog } from "./worker-launch.js";
import { recordLpBurns, type LpBurnContext } from "./worker-lp-burn.js";
import {
  extractNttManagers,
  indexNttDeployerLog,
  indexNttManagerLogs,
  isNttChain,
  knownNttManagers,
  markNttGraduations,
  refreshNttSupply,
  type NttIndexConfiguration,
} from "./worker-ntt.js";
import {
  graduatedPools,
  indexV4SwapLog,
  v4SwapEvent,
  type V4IndexConfiguration,
} from "./worker-v4.js";

/** Chain names for logs; one indexer instance follows exactly one chain. */
const chainNames: Readonly<Record<number, string>> = {
  46_630: "Robinhood Chain Testnet",
  4_663: "Robinhood Chain",
  99_801: "Elysium Testnet",
  99_901: "Elysium",
};
/** Factory deployment block of the Robinhood testnet bootstrap (deploy/robinhood-testnet-bootstrap.json). */
const robinhoodTestnetDeploymentBlock = 156_271_712n;
const confirmationDepth = 2n;
const baseEnvironment = process.argv[2]
  ? parseEnvironment(await readFile(path.resolve(process.cwd(), process.argv[2]), "utf8"))
  : runtimeEnvironment();
await waitWhileComingSoon(baseEnvironment.TOPBLAST_COMING_SOON);
// TOPBLAST_CHAIN_ID defaults to Robinhood testnet so the existing service keeps running unchanged.
const chainId = supportedChainId(baseEnvironment.TOPBLAST_CHAIN_ID?.trim() || "46630");
const environment = chainScopedEnvironment(baseEnvironment, chainId);
const deploymentBlock = startBlock(chainId);
// TOPBLAST_RPC_INDEXER (or TOPBLAST_RPC_INDEXER_<chainId>) gives the indexer its own RPC, e.g. a
// paid plan that accepts wide eth_getLogs spans; without it the indexer uses TOPBLAST_RPC_URL.
const rpcVariable = environment.TOPBLAST_RPC_INDEXER?.trim() ? "TOPBLAST_RPC_INDEXER" : "TOPBLAST_RPC_URL";
const rpcUrl = required(rpcVariable);
// Blocks per eth_getLogs span: TOPBLAST_INDEXER_LOG_BLOCK_RANGE (default 500). When the provider
// rejects a span as too wide (Alchemy free tier allows 10 blocks), the span halves down to
// minimumBatchSize and stays there, so the indexer works with any RPC plan.
const minimumBatchSize = 10n;
const maximumBatchSize = logBlockRange(environment.TOPBLAST_INDEXER_LOG_BLOCK_RANGE);
let batchSize = maximumBatchSize;
const factory = address(required("TOPBLAST_FACTORY_ADDRESS"));
// Optional: creator attestations are indexed once the identity registry is configured.
const identityRegistry = environment.TOPBLAST_IDENTITY_REGISTRY_ADDRESS?.trim()
  ? address(environment.TOPBLAST_IDENTITY_REGISTRY_ADDRESS.trim())
  : null;
// Optional: with the hook and PoolManager configured, swaps of graduated Topblast pools
// (PoolManager Swap events filtered by pool ID) are indexed as trades.
const v4Index = v4Configuration();
// Optional, mainnet only: NTT Mode launches, graduations and bridge transfers (migration 0006).
const nttIndex = nttConfiguration();
const pool = new pg.Pool({
  connectionString: required("DATABASE_URL"),
  max: Number(environment.INDEXER_DATABASE_POOL_MAX || "5"),
  ssl: { rejectUnauthorized: false },
});
pinDatabaseSchema(pool, environment.DATABASE_SCHEMA);
const poolIdsPerRequest = 100;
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
const v4WorkerContext = {
  ...workerContext,
  getTransactionSender: async (hash: Hex) => (await rpc.getTransaction({ hash })).from,
};
const lpBurnContext: LpBurnContext = {
  ...workerContext,
  getReceiptLogs: async (hash: Hex) =>
    (await rpc.getTransactionReceipt({ hash })).logs as unknown as RpcLog[],
};

const rpcChainId = await rpc.getChainId();
if (rpcChainId !== chainId) {
  throw new Error(`${rpcVariable} serves chain ${rpcChainId}, expected ${chainId}`);
}
const chainLabel = `[${chainNames[chainId]} (${chainId})]`;
console.log(`${chainLabel} Topblast indexer starting`);
let syncing = false;
await backfillLpBurns();
await synchronize();
console.log(`${chainLabel} Topblast indexer is following finalized blocks`);

const timer = setInterval(() => {
  if (!syncing) void synchronize().catch(reportFailure);
}, 4_000);
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    clearInterval(timer);
    void pool.end().finally(() => process.exit(0));
  });
}

async function synchronize() {
  if (syncing) return;
  syncing = true;
  try {
    const latest = await rpc.getBlockNumber();
    const target = latest > confirmationDepth ? latest - confirmationDepth : 0n;
    let cursor = await nextBlock();
    let batchesSinceCheckpoint = 0;

    while (cursor <= target) {
      const end = min(cursor + batchSize - 1n, target);
      const forceCheckpoint = end === target || batchesSinceCheckpoint >= 20;
      try {
        const persisted = await indexRange(cursor, end, forceCheckpoint);
        batchesSinceCheckpoint = persisted ? 0 : batchesSinceCheckpoint + 1;
      } catch (error) {
        if (batchSize > minimumBatchSize && isBlockRangeError(error)) {
          batchSize = batchSize / 2n > minimumBatchSize ? batchSize / 2n : minimumBatchSize;
          console.warn(`${chainLabel} RPC rejected the log span; retrying with ${batchSize} blocks`);
          continue;
        }
        if (isRateLimitError(error)) {
          console.warn(`${chainLabel} RPC rate limited (429); backing off 2s`);
          await new Promise((resolve) => setTimeout(resolve, 2_000));
          continue;
        }
        throw error;
      }
      console.log(`${chainLabel} Indexed blocks ${cursor}-${end}`);
      cursor = end + 1n;
    }
  } finally {
    syncing = false;
  }
}

function logBlockRange(value: string | undefined): bigint {
  const configured = value?.trim();
  if (!configured) return 500n;
  if (!/^\d+$/u.test(configured)) throw new Error("TOPBLAST_INDEXER_LOG_BLOCK_RANGE must be a number");
  const range = BigInt(configured);
  if (range < minimumBatchSize || range > 2_000n) {
    throw new Error(`TOPBLAST_INDEXER_LOG_BLOCK_RANGE must be between ${minimumBatchSize} and 2000`);
  }
  return range;
}

/** Provider errors that mean "eth_getLogs span too wide", across Alchemy, Infura and public RPCs. */
function isBlockRangeError(error: unknown): boolean {
  const parts: string[] = [];
  for (let cause: unknown = error; cause instanceof Error; cause = cause.cause) {
    parts.push(cause.message, (cause as { details?: unknown }).details?.toString() ?? "");
  }
  return /block range|range (is )?too (large|wide)|exceed(s|ed)? .*range|more than \d+ (blocks|results)|too many blocks/iu.test(
    parts.join(" "),
  );
}

function isRateLimitError(error: unknown): boolean {
  const parts: string[] = [];
  for (let cause: unknown = error; cause instanceof Error; cause = cause.cause) {
    parts.push(cause.message, (cause as { details?: unknown }).details?.toString() ?? "");
  }
  return /429|too many requests|rate limit/iu.test(parts.join(" "));
}

async function nextBlock(): Promise<bigint> {
  const result = await pool.query(
    "select finalized_block from sync_checkpoints where chain_id = $1",
    [chainId],
  );
  return result.rows[0] ? BigInt(result.rows[0].finalized_block) + 1n : deploymentBlock;
}

async function indexRange(
  fromBlock: bigint,
  toBlock: bigint,
  forceCheckpoint: boolean,
): Promise<boolean> {
  const factorySet = new Set<string>([factory.toLowerCase()]);
  if (nttIndex !== null) factorySet.add(nttIndex.factory.toLowerCase());
  const curveList = await knownCurves();
  const curveSet = new Set<string>(curveList.map((item) => item.toLowerCase()));
  const identityAddr = identityRegistry?.toLowerCase() ?? null;
  const nttDeployerAddr = nttIndex?.tokenDeployer.toLowerCase() ?? null;

  const watchedAddresses = [
    ...new Set<Address>([
      factory,
      ...(nttIndex ? [nttIndex.factory, nttIndex.tokenDeployer] : []),
      ...(identityRegistry ? [identityRegistry] : []),
      ...curveList,
    ]),
  ];
  const allLogs = (await rpc.getLogs({
    address: watchedAddresses,
    fromBlock,
    toBlock,
  })) as unknown as RpcLog[];

  const launchLogs: RpcLog[] = [];
  const identityLogs: RpcLog[] = [];
  const nttDeployerLogs: RpcLog[] = [];
  const curveLogs: RpcLog[] = [];
  for (const log of allLogs) {
    const addr = log.address.toLowerCase();
    if (factorySet.has(addr)) launchLogs.push(log);
    else if (identityAddr !== null && addr === identityAddr) identityLogs.push(log);
    else if (nttDeployerAddr !== null && addr === nttDeployerAddr) nttDeployerLogs.push(log);
    else if (curveSet.has(addr)) curveLogs.push(log);
  }

  // If a token launched in this batch, fetch its newly created curve logs in the same range.
  const newCurves: Address[] = [];
  for (const log of launchLogs) {
    const curve = extractLaunchedCurve(log);
    if (curve && !curveSet.has(curve.toLowerCase())) newCurves.push(curve);
  }
  if (newCurves.length > 0) {
    const extra = (await rpc.getLogs({
      address: newCurves,
      fromBlock,
      toBlock,
    })) as unknown as RpcLog[];
    curveLogs.push(...extra);
  }

  const v4 = await fetchV4SwapLogs(curveLogs, fromBlock, toBlock);
  const nttManagerLogs = await fetchNttManagerLogs(nttDeployerLogs, fromBlock, toBlock);
  const hasEvents =
    launchLogs.length > 0 ||
    curveLogs.length > 0 ||
    identityLogs.length > 0 ||
    v4.logs.length > 0 ||
    nttDeployerLogs.length > 0 ||
    nttManagerLogs.length > 0;
  if (!hasEvents && !forceCheckpoint) return false;

  const finalBlock = await rpc.getBlock({ blockNumber: toBlock });
  const client = await pool.connect();

  try {
    await client.query("begin");
    for (const log of launchLogs) await indexLaunchLog(client, log, workerContext);
    for (const log of curveLogs) await indexCurveLog(client, log, workerContext);
    // The LP burn of a graduation is read from the receipt of its graduate() transaction.
    const graduationHashes = curveLogs
      .filter((log) => tryDecode(curveAbi, log)?.eventName === "Graduated")
      .map((log) => log.transactionHash);
    await recordLpBurns(client, lpBurnContext, graduationHashes);
    for (const log of identityLogs) await indexIdentityLog(client, log, workerContext);
    for (const log of v4.logs) await indexV4SwapLog(client, log, v4.pools, v4WorkerContext);
    if (nttIndex !== null) {
      const touched: Address[] = [];
      for (const log of nttDeployerLogs) {
        const token = await indexNttDeployerLog(client, log, workerContext);
        if (token) touched.push(token);
      }
      await markNttGraduations(client, curveLogs, chainId);
      touched.push(...(await indexNttManagerLogs(client, nttManagerLogs, v4WorkerContext)));
      await refreshNttSupply(client, touched, toBlock, workerContext);
    }
    await persistBlockCheckpoint(client, toBlock, finalBlock);
    await client.query("commit");
    return true;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

async function fetchV4SwapLogs(curveLogs: readonly RpcLog[], fromBlock: bigint, toBlock: bigint) {
  const empty = { logs: [] as RpcLog[], pools: new Map() };
  if (v4Index === null) return empty;
  // Curves graduating in this batch are not yet marked in the database.
  const graduating = curveLogs
    .filter((log) => {
      const name = tryDecode(curveAbi, log)?.eventName;
      return name === "Graduated" || name === "GraduationThresholdReached";
    })
    .map((log) => log.address);
  const pools = await graduatedPools(pool, chainId, v4Index, graduating);
  if (pools.length === 0) return empty;

  const logs: RpcLog[] = [];
  for (let start = 0; start < pools.length; start += poolIdsPerRequest) {
    const ids = pools.slice(start, start + poolIdsPerRequest).map((item) => item.poolId);
    const found = await rpc.getLogs({
      address: v4Index.poolManager,
      event: v4SwapEvent,
      args: { id: ids },
      fromBlock,
      toBlock,
    });
    logs.push(...(found as unknown as RpcLog[]));
  }
  return { logs, pools: new Map(pools.map((item) => [item.poolId.toLowerCase(), item])) };
}

async function fetchNttManagerLogs(
  deployerLogs: readonly RpcLog[],
  fromBlock: bigint,
  toBlock: bigint,
): Promise<RpcLog[]> {
  if (nttIndex === null) return [];
  const managers = new Set(await knownNttManagers(pool, chainId));
  for (const manager of extractNttManagers(deployerLogs)) managers.add(manager);
  if (managers.size === 0) return [];
  return (await rpc.getLogs({ address: [...managers], fromBlock, toBlock })) as unknown as RpcLog[];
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

/** Records the LP burn of tokens that graduated before LP burns were indexed. */
async function backfillLpBurns() {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const recorded = await recordLpBurns(client, lpBurnContext, null);
    await client.query("commit");
    if (recorded > 0) console.log(`${chainLabel} Recorded ${recorded} earlier LP burn(s)`);
  } catch (error) {
    await client.query("rollback");
    // Not fatal: the next restart retries, and new graduations are recorded as they index.
    console.warn(`${chainLabel} LP burn backfill failed: ${error instanceof Error ? error.message : error}`);
  } finally {
    client.release();
  }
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
  console.error(`${chainLabel} ${error instanceof Error ? error.message : "Indexer synchronization failed"}`);
}

/**
 * Mainnet and testnet share one Postgres database and are kept apart by schema
 * (DATABASE_SCHEMA, default "public"). Every pooled connection pins its search_path before it
 * runs a query; a connection that cannot be pinned stops the process instead of falling back to
 * another network's schema. The Supabase session pooler (port 5432) keeps SET per connection.
 */
function pinDatabaseSchema(pool: pg.Pool, value: string | undefined): string {
  const schema = value?.trim() || "public";
  if (!/^[a-z_][a-z0-9_]*$/u.test(schema)) {
    throw new Error("DATABASE_SCHEMA must be a lowercase Postgres identifier");
  }
  pool.on("connect", (client) => {
    client.query(`set search_path to "${schema}"`).catch((error: unknown) => {
      const reason = error instanceof Error ? error.message : "unknown error";
      console.error(`Could not select database schema ${schema}: ${reason}`);
      process.exit(1);
    });
  });
  return schema;
}

/**
 * One shared variable set serves every chain: Robinhood uses the plain names and other chains
 * add a _<chainId> suffix (TOPBLAST_RPC_URL_99801). For a non-Robinhood chain the plain
 * chain-specific values are dropped, so a Robinhood address or RPC can never leak into it.
 */
function chainScopedEnvironment(
  source: Readonly<Record<string, string>>,
  chain: number,
): Record<string, string> {
  const chainScopedKeys = [
    "TOPBLAST_RPC_URL",
    "TOPBLAST_RPC_INDEXER",
    "TOPBLAST_FACTORY_ADDRESS",
    "TOPBLAST_IDENTITY_REGISTRY_ADDRESS",
    "TOPBLAST_DEPLOYMENT_BLOCK",
    "TOPBLAST_HOOK_ADDRESS",
    "TOPBLAST_V4_POOL_MANAGER",
    "TOPBLAST_V4_LP_FEE",
    "TOPBLAST_V4_TICK_SPACING",
    "TOPBLAST_NTT_FACTORY_ADDRESS",
    "TOPBLAST_NTT_TOKEN_DEPLOYER_ADDRESS",
    "TOPBLAST_NTT_HOOK_ADDRESS",
  ];
  const robinhood = chain === 46_630 || chain === 4_663;
  const scoped: Record<string, string> = { ...source };
  for (const key of chainScopedKeys) {
    const suffixed = source[`${key}_${chain}`]?.trim();
    if (suffixed) scoped[key] = suffixed;
    else if (!robinhood) delete scoped[key];
  }
  return scoped;
}

function supportedChainId(value: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || chainNames[parsed] === undefined) {
    throw new Error(`TOPBLAST_CHAIN_ID ${value} is not a supported Topblast chain`);
  }
  return parsed;
}

/** First block to scan: TOPBLAST_DEPLOYMENT_BLOCK, required for every chain but Robinhood testnet. */
function startBlock(chain: number): bigint {
  const configured = environment.TOPBLAST_DEPLOYMENT_BLOCK?.trim();
  if (configured) {
    if (!/^\d+$/u.test(configured)) throw new Error("TOPBLAST_DEPLOYMENT_BLOCK must be a block number");
    return BigInt(configured);
  }
  if (chain === 46_630) return robinhoodTestnetDeploymentBlock;
  throw new Error("TOPBLAST_DEPLOYMENT_BLOCK is required for this chain");
}

function nttConfiguration(): NttIndexConfiguration | null {
  const nttFactory = environment.TOPBLAST_NTT_FACTORY_ADDRESS?.trim();
  const tokenDeployer = environment.TOPBLAST_NTT_TOKEN_DEPLOYER_ADDRESS?.trim();
  if (!nttFactory && !tokenDeployer) return null;
  if (!nttFactory || !tokenDeployer) {
    throw new Error("NTT Mode needs both TOPBLAST_NTT_FACTORY_ADDRESS and TOPBLAST_NTT_TOKEN_DEPLOYER_ADDRESS");
  }
  if (!isNttChain(chainId)) throw new Error(`NTT Mode is not available on chain ${chainId}`);
  return { factory: address(nttFactory), tokenDeployer: address(tokenDeployer) };
}

function v4Configuration(): V4IndexConfiguration | null {
  const hook = environment.TOPBLAST_HOOK_ADDRESS?.trim();
  const poolManager = environment.TOPBLAST_V4_POOL_MANAGER?.trim();
  if (!hook || !poolManager) {
    console.log(`${chainLabel} Post-graduation swap indexing is off: set TOPBLAST_HOOK_ADDRESS and TOPBLAST_V4_POOL_MANAGER`);
    return null;
  }
  const lpFee = Number(environment.TOPBLAST_V4_LP_FEE?.trim() || "0");
  const tickSpacing = Number(environment.TOPBLAST_V4_TICK_SPACING?.trim() || "60");
  if (!Number.isSafeInteger(lpFee) || lpFee < 0 || !Number.isSafeInteger(tickSpacing) || tickSpacing < 1) {
    throw new Error("TOPBLAST_V4_LP_FEE and TOPBLAST_V4_TICK_SPACING must be integers");
  }
  // NTT tokens graduate into pools of the NTT launch stack's own hook.
  const nttHook = environment.TOPBLAST_NTT_HOOK_ADDRESS?.trim();
  return {
    hook: address(hook),
    poolManager: address(poolManager),
    lpFee,
    tickSpacing,
    ...(nttHook ? { nttHook: address(nttHook) } : {}),
  };
}

function required(name: string): string {
  const value = environment[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function address(value: string): Address {
  if (!/^0x[a-fA-F0-9]{40}$/u.test(value)) throw new Error("Invalid EVM address");
  // Normalize the checksum: some configured values carry a wrong mixed-case checksum.
  return getAddress(value.toLowerCase());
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
