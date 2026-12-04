import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import type { Address } from "@topblast/shared";
import { Pool } from "pg";
import { createPublicClient, http, zeroAddress } from "viem";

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
const rpcClient = createPublicClient({ transport: http(configuration.rpcUrl) });
const database = {
  async query<Row>(text: string, values: readonly unknown[] = []): Promise<readonly Row[]> {
    const result = await databasePool.query(text, [...values]);
    return result.rows as Row[];
  },
};
const services = createRobinhoodBackendServices({
  database,
  contractReader: rpcClient,
  healthProbes: [databaseProbe(databasePool), rpcProbe(rpcClient)],
  routeNetworks: {
    [configuration.chainId]: {
      v4: {
        poolManager: configuration.poolManager,
        positionManager: configuration.positionManager,
        universalRouter: configuration.universalRouter,
        permit2: configuration.permit2,
        stateView: zeroAddress,
        quoter: zeroAddress,
      },
      hook: configuration.hook,
      postGraduationExecutable: false,
    },
  },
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
  attester: readAttester(),
});

const server = createServer((request, response) => {
  void serve(request, response, handle);
});
server.listen(configuration.port, "0.0.0.0", () => {
  console.log(`Topblast backend listening on port ${configuration.port}`);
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
function readAttester() {
  const privateKey = optionalEnvironment("TOPBLAST_ATTESTER_PRIVATE_KEY");
  const registry = optionalEnvironment("TOPBLAST_IDENTITY_REGISTRY_ADDRESS");
  if (!privateKey || !registry) return null;
  if (!/^0x[a-fA-F0-9]{64}$/u.test(privateKey)) throw new Error("TOPBLAST_ATTESTER_PRIVATE_KEY is invalid");
  if (!/^0x[a-fA-F0-9]{40}$/u.test(registry))
    throw new Error("TOPBLAST_IDENTITY_REGISTRY_ADDRESS must be an EVM address");
  const attester = createAttester({
    chainId: configuration.chainId,
    rpcUrl: configuration.rpcUrl,
    identityRegistry: registry as Address,
    attesterPrivateKey: privateKey as `0x${string}`,
  });
  void attester.isConfiguredAttester().then((ok) => {
    if (!ok) console.error("TOPBLAST_ATTESTER_PRIVATE_KEY is not the attester of TOPBLAST_IDENTITY_REGISTRY_ADDRESS");
  });
  return attester;
}

function readConfiguration() {
  const chainId = integerEnvironment("TOPBLAST_CHAIN_ID");
  if (chainId !== 4_663 && chainId !== 46_630) throw new Error("Unsupported Robinhood chain ID");
  return {
    chainId,
    port: integerEnvironment("PORT", 3_001),
    databasePoolMax: integerEnvironment("DATABASE_POOL_MAX", 10),
    databaseSsl: process.env.DATABASE_SSL !== "false",
    databaseUrl: requiredEnvironment("DATABASE_URL"),
    rpcUrl: requiredEnvironment("TOPBLAST_RPC_URL"),
    hook: addressEnvironment("TOPBLAST_HOOK_ADDRESS"),
    poolManager: addressEnvironment("TOPBLAST_V4_POOL_MANAGER"),
    positionManager: addressEnvironment("TOPBLAST_V4_POSITION_MANAGER"),
    universalRouter: addressEnvironment("TOPBLAST_V4_UNIVERSAL_ROUTER"),
    permit2: addressEnvironment("TOPBLAST_V4_PERMIT2"),
  } as const;
}

function requiredEnvironment(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function optionalEnvironment(name: string): string | null {
  return process.env[name]?.trim() || null;
}

function integerEnvironment(name: string, fallback?: number): number {
  const raw = process.env[name]?.trim();
  if (!raw && fallback !== undefined) return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1)
    throw new Error(`${name} must be a positive integer`);
  return value;
}

function addressEnvironment(name: string): Address {
  const value = requiredEnvironment(name);
  if (!/^0x[a-fA-F0-9]{40}$/u.test(value)) throw new Error(`${name} must be an EVM address`);
  return value as Address;
}
