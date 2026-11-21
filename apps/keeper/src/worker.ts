import { randomUUID } from "node:crypto";

import curveAbi from "@topblast/contracts/abi/TopBlastCurve.json" with { type: "json" };
import pg from "pg";
import { createPublicClient, createWalletClient, http, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

import { RobinhoodGraduationClient, type GraduationTransport } from "./graduation-chain-client.js";
import { GraduationLoop } from "./graduation-loop.js";
import { PostgresGraduationRepository, type SqlClient } from "./graduation-repository.js";
import type { KeeperEvent, KeeperReporter } from "./types.js";

const enabled = booleanEnvironment("TOPBLAST_GRADUATION_KEEPER_ENABLED", false);

if (!enabled) {
  console.log("Topblast graduation keeper is disabled by configuration");
  setInterval(() => console.log("Topblast graduation keeper remains disabled"), 300_000);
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
  const chain = new RobinhoodGraduationClient(
    graduationTransport(publicClient, walletClient, account.address),
    { gasBufferBps: integerEnvironment("KEEPER_GAS_BUFFER_BPS", 2_000) },
  );
  const loop = new GraduationLoop(repository, chain, consoleReporter(), {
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
      console.error("Topblast graduation keeper cycle failed", readableError(error));
    } finally {
      running = false;
    }
  };

  console.log(`Topblast graduation keeper active on chain ${chainId}`);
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
  account: Address,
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

function consoleReporter(): KeeperReporter {
  return {
    emit(event: KeeperEvent) {
      console.log(JSON.stringify({ service: "topblast-keeper", ...event }));
    },
  };
}

function chainIdEnvironment(): 4_663 | 46_630 {
  const chainId = integerEnvironment("TOPBLAST_CHAIN_ID");
  if (chainId !== 4_663 && chainId !== 46_630) throw new Error("Unsupported keeper chain ID");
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
