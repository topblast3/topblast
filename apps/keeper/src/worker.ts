import { randomUUID } from "node:crypto";

import curveAbi from "@topblast/contracts/abi/TopBlastCurve.json" with { type: "json" };
import pg from "pg";
import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";

import { EvmGraduationClient, type GraduationTransport } from "./graduation-chain-client.js";
import { GraduationLoop } from "./graduation-loop.js";
import { PostgresGraduationRepository, type SqlClient } from "./graduation-repository.js";
import type { KeeperEvent, KeeperReporter } from "./types.js";

applyChainScopedEnvironment();
const enabled = booleanEnvironment("TOPBLAST_GRADUATION_KEEPER_ENABLED", false);

const keeperChainNames: Record<number, string> = {
  4_663: "Robinhood Chain",
  46_630: "Robinhood Testnet",
  99_901: "Elysium",
  99_801: "Elysium Testnet",
};

if (!enabled) {
  const configuredChain = process.env.TOPBLAST_CHAIN_ID?.trim() || "unknown";
  const label = keeperChainNames[Number(configuredChain)]
    ? `[${keeperChainNames[Number(configuredChain)]} (${configuredChain})]`
    : `[chain ${configuredChain}]`;
  console.log(`${label} Topblast graduation keeper is disabled by configuration`);
  setInterval(() => console.log(`${label} Topblast graduation keeper remains disabled`), 300_000);
} else {
  await startKeeper();
}

async function startKeeper() {
  const chainId = chainIdEnvironment();
  const rpcUrl = requiredEnvironment("TOPBLAST_RPC_URL");
  const privateKey = privateKeyEnvironment("TOPBLAST_KEEPER_PRIVATE_KEY");
  const account = privateKeyToAccount(privateKey);
  const pool = new pg.Pool({
    connectionString: requiredEnvironment("DATABASE_URL"),
    max: integerEnvironment("KEEPER_DATABASE_POOL_MAX", 3),
    ssl: { rejectUnauthorized: false },
  });
  pinDatabaseSchema(pool, process.env.DATABASE_SCHEMA);
  const publicClient = createPublicClient({ transport: http(rpcUrl) });
  const walletClient = createWalletClient({ account, transport: http(rpcUrl) });
  const actualChainId = await publicClient.getChainId();
  if (actualChainId !== chainId)
    throw new Error("Keeper RPC chain ID does not match configuration");

  const balance = await publicClient.getBalance({ address: account.address });
  if (balance === 0n) throw new Error("Keeper signer has no native balance");

  const repository = new PostgresGraduationRepository(database(pool), {
    chainId,
    workerId: randomUUID(),
    now: () => new Date(),
  });
  const chain = new EvmGraduationClient(
    graduationTransport(publicClient, walletClient, account),
    { gasBufferBps: integerEnvironment("KEEPER_GAS_BUFFER_BPS", 2_000) },
  );
  const chainLabel = `[${keeperChainNames[chainId]} (${chainId})]`;
  const loop = new GraduationLoop(repository, chain, consoleReporter(chainId), {
    batchSize: integerEnvironment("KEEPER_BATCH_SIZE", 10),
    retryPolicy: {
      maxAttempts: integerEnvironment("KEEPER_MAX_ATTEMPTS", 8),
      initialDelayMs: integerEnvironment("KEEPER_RETRY_INITIAL_MS", 5_000),
      maximumDelayMs: integerEnvironment("KEEPER_RETRY_MAXIMUM_MS", 300_000),
    },
    now: () => new Date(),
  });
  const interval = integerEnvironment("TOPBLAST_GRADUATION_KEEPER_INTERVAL_SECONDS", 15) * 1_000;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await loop.runOnce();
    } catch (error) {
      console.error(`${chainLabel} Topblast graduation keeper cycle failed`, readableError(error));
    } finally {
      running = false;
    }
  };

  console.log(`${chainLabel} Topblast graduation keeper active`);
  await run();
  const timer = setInterval(() => void run(), interval);
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      clearInterval(timer);
      void pool.end().finally(() => process.exit(0));
    });
  }
}

function graduationTransport(
  publicClient: ReturnType<typeof createPublicClient>,
  walletClient: ReturnType<typeof createWalletClient>,
  // The local signer itself, never just its address: given an address, viem sends
  // eth_sendTransaction for the node to sign, which public RPCs reject ("No Signer available").
  account: PrivateKeyAccount,
): GraduationTransport {
  return {
    async readState(curve) {
      const state = await publicClient.readContract({
        address: curve,
        abi: curveAbi,
        functionName: "graduationState",
      });
      if (state !== 0 && state !== 1 && state !== 2) throw new Error("Invalid graduation state");
      return state;
    },
    async estimateGraduationGas(curve) {
      return publicClient.estimateContractGas({
        account,
        address: curve,
        abi: curveAbi,
        functionName: "graduate",
      });
    },
    async writeGraduation(curve, gasLimit) {
      return walletClient.writeContract({
        account,
        address: curve,
        abi: curveAbi,
        functionName: "graduate",
        gas: gasLimit,
        chain: null,
      }) as Promise<Hex>;
    },
    async waitForReceipt(transactionHash) {
      const receipt = await publicClient.waitForTransactionReceipt({ hash: transactionHash });
      return { success: receipt.status === "success" };
    },
  };
}

function database(pool: pg.Pool): SqlClient {
  return {
    async query<Row>(statement: string, parameters: readonly unknown[]) {
      const result = await pool.query(statement, [...parameters]);
      return result.rows as readonly Row[];
    },
    async execute(statement: string, parameters: readonly unknown[]) {
      const result = await pool.query(statement, [...parameters]);
      return result.rowCount ?? 0;
    },
  };
}

function consoleReporter(defaultChainId: number): KeeperReporter {
  return {
    emit(event: KeeperEvent) {
      const resolvedChainId = event.chainId ?? defaultChainId;
      console.log(
        JSON.stringify({
          service: "topblast-keeper",
          ...event,
          chainId: resolvedChainId,
          chainName: keeperChainNames[resolvedChainId] ?? `chain-${resolvedChainId}`,
        }),
      );
    },
  };
}

/**
 * One shared variable set serves every chain: Robinhood uses the plain names and other chains
 * add a _<chainId> suffix (TOPBLAST_KEEPER_PRIVATE_KEY_99801). For a non-Robinhood chain the
 * plain values are dropped, so the Robinhood key or RPC is never used on another chain.
 */
function applyChainScopedEnvironment() {
  const chain = process.env.TOPBLAST_CHAIN_ID?.trim();
  if (!chain) return;
  const robinhood = chain === "46630" || chain === "4663";
  for (const key of [
    "TOPBLAST_RPC_URL",
    "TOPBLAST_KEEPER_PRIVATE_KEY",
    "TOPBLAST_GRADUATION_KEEPER_ENABLED",
  ]) {
    const suffixed = process.env[`${key}_${chain}`]?.trim();
    if (suffixed) process.env[key] = suffixed;
    else if (!robinhood) delete process.env[key];
  }
}

function chainIdEnvironment(): 4_663 | 46_630 | 99_901 | 99_801 {
  const chainId = integerEnvironment("TOPBLAST_CHAIN_ID");
  if (chainId !== 4_663 && chainId !== 46_630 && chainId !== 99_901 && chainId !== 99_801) {
    throw new Error("Unsupported keeper chain ID");
  }
  return chainId;
}

function privateKeyEnvironment(name: string): Hex {
  const value = requiredEnvironment(name);
  if (!/^0x[a-fA-F0-9]{64}$/u.test(value)) throw new Error(`${name} must be a private key`);
  return value as Hex;
}

function requiredEnvironment(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function integerEnvironment(name: string, fallback?: number): number {
  const raw = process.env[name]?.trim();
  if (!raw && fallback !== undefined) return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${name} must be positive`);
  return value;
}

function booleanEnvironment(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  if (!raw) return fallback;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new Error(`${name} must be true or false`);
}

function readableError(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown keeper error";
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
