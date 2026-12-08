import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import {
  elysiumMainnetV4,
  isSupportedChainId,
  launchProfileForChain,
  robinhoodMainnetV4,
  type Address,
} from "@topblast/shared";
import { Pool } from "pg";
import { createPublicClient, getAddress, http, zeroAddress } from "viem";

import type { DependencyHealth, HealthProbe } from "./health-service.js";
import { createBackendHandler } from "./http-handler.js";
import { createLaunchCapabilityHandler } from "./launch-capabilities.js";
import { createRobinhoodBackendServices } from "./runtime.js";
import { createAttester } from "./x-attestation.js";

const configuration = readConfiguration();
const databasePool = new Pool({
  connectionString: configuration.databaseUrl,
  max: configuration.databasePoolMax,
  ssl: configuration.databaseSsl ? { rejectUnauthorized: false } : undefined,
});
pinDatabaseSchema(databasePool, process.env.DATABASE_SCHEMA);
const rpcClient = createPublicClient({ transport: http(configuration.rpcUrl) });
const additionalRpcClients = Object.fromEntries(
  configuration.additionalChains.map((chain) => [
    chain.chainId,
    createPublicClient({ transport: http(chain.rpcUrl) }),
  ]),
);
const database = {
  async query<Row>(text: string, values: readonly unknown[] = []): Promise<readonly Row[]> {
    const result = await databasePool.query(text, [...values]);
    return result.rows as Row[];
  },
};
const services = createRobinhoodBackendServices({
  database,
  // NTT Mode needs migration 0006 applied before it is switched on.
  nttModeEnabled: process.env.TOPBLAST_NTT_MODE_ENABLED?.trim() === "true",
  contractReader: rpcClient,
  contractReaders: additionalRpcClients,
  healthProbes: [
    databaseProbe(databasePool),
    rpcProbe(rpcClient),
    ...Object.values(additionalRpcClients).map(rpcProbe),
  ],
  routeNetworks: Object.fromEntries(
    [configuration, ...configuration.additionalChains].map((chain) => [
      chain.chainId,
      {
        v4: {
          poolManager: chain.poolManager,
          positionManager: chain.positionManager,
          universalRouter: chain.universalRouter,
          permit2: chain.permit2,
          stateView: chain.stateView,
          quoter: chain.quoter,
        },
        hook: chain.hook,
        nttHook: chain.nttHook,
        lpFee: chain.lpFee,
        tickSpacing: chain.tickSpacing,
        postGraduationExecutable: chain.postGraduationExecutable,
      },
    ]),
  ),
});
const handle = createBackendHandler(services);
const xOAuthEnabled = process.env.X_OAUTH_ENABLED !== "false";
const handleLaunchCapability = createLaunchCapabilityHandler({
  pinataJwt: optionalEnvironment("PINATA_JWT"),
  xClientId: xOAuthEnabled ? optionalEnvironment("X_CLIENT_ID") : null,
  xClientSecret: xOAuthEnabled ? optionalEnvironment("X_CLIENT_SECRET") : null,
  xRedirectUri: xOAuthEnabled ? optionalEnvironment("X_REDIRECT_URI") : null,
  webBaseUrl: requiredEnvironment("TOPBLAST_WEB_URL"),
  chainId: configuration.chainId,
  attester: readAttester(configuration.chainId, configuration.rpcUrl, ""),
  attesters: Object.fromEntries(
    configuration.additionalChains.flatMap((chain) => {
      const attester = readAttester(chain.chainId, chain.rpcUrl, `_${chain.chainId}`);
      return attester ? [[chain.chainId, attester]] : [];
    }),
  ),
});

const server = createServer((request, response) => {
  void serve(request, response, handle);
});
server.listen(configuration.port, "0.0.0.0", () => {
  const chains = [configuration.chainId, ...configuration.additionalChains.map((c) => c.chainId)];
  const nttMode = process.env.TOPBLAST_NTT_MODE_ENABLED?.trim() === "true";
  console.log(
    `Topblast backend listening on port ${configuration.port} (chains: ${chains.join(", ")}, nttMode: ${nttMode})`,
  );
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close(() => void databasePool.end().finally(() => process.exit(0)));
  });
}

async function serve(
  incoming: IncomingMessage,
  outgoing: ServerResponse,
  handler: (request: Request) => Promise<Response>,
) {
  try {
    const request = await webRequest(incoming, configuration.port);
    const response = (await handleLaunchCapability(request)) ?? (await handler(request));
    const url = new URL(request.url);
    if (url.pathname !== "/v1/health") {
      const chainIdParam = url.searchParams.get("chainId");
      console.log(
        JSON.stringify({
          service: "topblast-backend",
          method: request.method,
          path: url.pathname,
          status: response.status,
          chainId: chainIdParam && /^\d+$/u.test(chainIdParam) ? Number(chainIdParam) : null,
        }),
      );
    }
    outgoing.writeHead(response.status, Object.fromEntries(response.headers.entries()));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    outgoing.writeHead(500, { "content-type": "application/json" });
    outgoing.end(JSON.stringify({ ok: false, error: { code: "service-unavailable" } }));
  }
}

async function webRequest(request: IncomingMessage, port: number): Promise<Request> {
  const method = request.method ?? "GET";
  const body = method === "GET" || method === "HEAD" ? undefined : await requestBody(request);
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (Array.isArray(value)) value.forEach((item) => headers.append(name, item));
    else if (value !== undefined) headers.set(name, value);
  }
  return new Request(`http://127.0.0.1:${port}${request.url ?? "/"}`, {
    method,
    headers,
    ...(body ? { body } : {}),
  });
}

async function requestBody(request: IncomingMessage): Promise<Uint8Array | undefined> {
  const chunks: Buffer[] = [];
  for await (const chunk of request)
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

function databaseProbe(pool: Pool): HealthProbe {
  return {
    async check() {
      return probe("database", async () => void (await pool.query("select 1")));
    },
  };
}

function rpcProbe(client: ReturnType<typeof createPublicClient>): HealthProbe {
  return {
    async check() {
      return probe("rpc", async () => void (await client.getChainId()));
    },
  };
}

async function probe(
  name: "database" | "rpc",
  operation: () => Promise<void>,
): Promise<DependencyHealth> {
  try {
    await operation();
    return { name, status: "healthy", message: `${name} is reachable`, checkedAt: new Date() };
  } catch {
    return {
      name,
      status: "unavailable",
      message: `${name} is unavailable`,
      checkedAt: new Date(),
    };
  }
}

/**
 * ATTESTER_V2 signer for X identity attestations. Both variables are optional; without
 * them the attestation endpoints answer 503 and launches still work.
 */
function readAttester(chainId: number, rpcUrl: string, suffix: string) {
  const keyName = `TOPBLAST_ATTESTER_PRIVATE_KEY${suffix}`;
  const registryName = `TOPBLAST_IDENTITY_REGISTRY_ADDRESS${suffix}`;
  const privateKey = optionalEnvironment(keyName);
  const registry = optionalEnvironment(registryName);
  if (!privateKey || !registry) return null;
  if (!/^0x[a-fA-F0-9]{64}$/u.test(privateKey)) throw new Error(`${keyName} is invalid`);
  if (!/^0x[a-fA-F0-9]{40}$/u.test(registry))
    throw new Error(`${registryName} must be an EVM address`);
  const attester = createAttester({
    chainId,
    rpcUrl,
    identityRegistry: registry as Address,
    attesterPrivateKey: privateKey as `0x${string}`,
  });
  void attester.isConfiguredAttester().then((ok) => {
    if (!ok) console.error(`[chain ${chainId}] ${keyName} is not the attester of ${registryName}`);
  });
  return attester;
}

/**
 * One backend serves every chain. The primary chain (TOPBLAST_CHAIN_ID) reads the
 * unsuffixed variables, so the existing Robinhood configuration keeps working.
 * Each chain in TOPBLAST_ADDITIONAL_CHAIN_IDS (comma separated, for example "99801")
 * reads the same variables with a _<chainId> suffix, such as TOPBLAST_RPC_URL_99801.
 */
function readConfiguration() {
  const primary = chainConfiguration(supportedChainId(integerEnvironment("TOPBLAST_CHAIN_ID")), "");
  const additionalChains = (process.env.TOPBLAST_ADDITIONAL_CHAIN_IDS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => supportedChainId(Number(value)))
    .filter((chainId) => chainId !== primary.chainId)
    .map((chainId) => chainConfiguration(chainId, `_${chainId}`));
  return {
    ...primary,
    additionalChains,
    port: integerEnvironment("PORT", 3_001),
    databasePoolMax: integerEnvironment("DATABASE_POOL_MAX", 10),
    databaseSsl: process.env.DATABASE_SSL !== "false",
    databaseUrl: requiredEnvironment("DATABASE_URL"),
  } as const;
}

/**
 * Mainnet and testnet share one Postgres database and are kept apart by schema
 * (DATABASE_SCHEMA, default "public"). Every pooled connection pins its search_path before it
 * runs a query; a connection that cannot be pinned stops the process instead of falling back to
 * another network's schema. The Supabase session pooler (port 5432) keeps SET per connection.
 */
function pinDatabaseSchema(pool: Pool, value: string | undefined): string {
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

function chainConfiguration(chainId: number, suffix: string) {
  return {
    chainId,
    rpcUrl: requiredEnvironment(`TOPBLAST_RPC_URL${suffix}`),
    hook: addressEnvironment(`TOPBLAST_HOOK_ADDRESS${suffix}`),
    // NTT Mode: the NTT launch stack's own hook; NTT tokens graduate into its pools.
    nttHook: optionalEnvironment(`TOPBLAST_NTT_HOOK_ADDRESS${suffix}`)
      ? addressEnvironment(`TOPBLAST_NTT_HOOK_ADDRESS${suffix}`)
      : null,
    poolManager: addressEnvironment(`TOPBLAST_V4_POOL_MANAGER${suffix}`),
    positionManager: addressEnvironment(`TOPBLAST_V4_POSITION_MANAGER${suffix}`),
    // Optional: Elysium Testnet has no official Universal Router. Without one,
    // post-graduation routing stays disabled whatever the flag below says.
    universalRouter: optionalEnvironment(`TOPBLAST_V4_UNIVERSAL_ROUTER${suffix}`)
      ? addressEnvironment(`TOPBLAST_V4_UNIVERSAL_ROUTER${suffix}`)
      : zeroAddress,
    permit2: addressEnvironment(`TOPBLAST_V4_PERMIT2${suffix}`),
    stateView: optionalAddressEnvironment(
      `TOPBLAST_V4_STATE_VIEW${suffix}`,
      officialV4(chainId)?.stateView,
    ),
    quoter: optionalAddressEnvironment(`TOPBLAST_V4_QUOTER${suffix}`, officialV4(chainId)?.quoter),
    lpFee: integerEnvironment(`TOPBLAST_V4_LP_FEE${suffix}`, 0, 0),
    tickSpacing: integerEnvironment(`TOPBLAST_V4_TICK_SPACING${suffix}`, 60),
    // Set true only after the Universal Router fork test
    // (packages/contracts/test/fork/TopBlastUniversalRouterFork.t.sol) passes on this chain.
    postGraduationExecutable:
      process.env[`TOPBLAST_POST_GRADUATION_EXECUTABLE${suffix}`]?.trim() === "true",
  } as const;
}

/**
 * Official Uniswap v4 periphery for the chain. Robinhood testnet (46630) serves the same
 * official Quoter and StateView addresses as mainnet; both were checked for code.
 */
function officialV4(chainId: number) {
  if (chainId === 4_663 || chainId === 46_630) return robinhoodMainnetV4;
  if (chainId === 99_901) return elysiumMainnetV4;
  return null;
}

function optionalAddressEnvironment(name: string, fallback: Address | undefined): Address {
  if (optionalEnvironment(name)) return addressEnvironment(name);
  return fallback ?? zeroAddress;
}

function supportedChainId(chainId: number): number {
  if (!isSupportedChainId(chainId)) throw new Error(`Unsupported Topblast chain ID: ${chainId}`);
  if (!launchProfileForChain(chainId))
    throw new Error(`Chain ${chainId} has no approved launch profile in @topblast/shared`);
  return chainId;
}

function requiredEnvironment(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function optionalEnvironment(name: string): string | null {
  return process.env[name]?.trim() || null;
}

function integerEnvironment(name: string, fallback?: number, minimum = 1): number {
  const raw = process.env[name]?.trim();
  if (!raw && fallback !== undefined) return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < minimum)
    throw new Error(`${name} must be an integer of at least ${minimum}`);
  return value;
}

function addressEnvironment(name: string): Address {
  const value = requiredEnvironment(name);
  if (!/^0x[a-fA-F0-9]{40}$/u.test(value)) throw new Error(`${name} must be an EVM address`);
  // Some configured values carry a wrong mixed-case checksum; viem rejects those in calls.
  return getAddress(value.toLowerCase());
}
