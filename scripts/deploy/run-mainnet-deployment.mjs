import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import process from "node:process";

import { privateKeyToAccount } from "viem/accounts";

// Mainnet preflight: simulates script/DeployTopblastMainnet.s.sol against the selected mainnet
// RPC without --broadcast. There is deliberately no broadcast mode here; a mainnet broadcast is
// run by hand after the simulation and wallet balances have been reviewed.
const chainFlag = process.argv.indexOf("--chain");
const chain = chainFlag === -1 ? "robinhood" : process.argv[chainFlag + 1];
const chains = {
  robinhood: { name: "Robinhood mainnet", chainId: "4663", suffix: null },
  elysium: { name: "Elysium mainnet", chainId: "99901", suffix: "_99901" },
};
if (!Object.hasOwn(chains, chain)) fail("--chain must be robinhood or elysium");
const target = chains[chain];

const workspaceRoot = process.cwd();
const environmentFile = ".env.mainnet";
const environmentPath = path.join(workspaceRoot, environmentFile);

if (process.argv.includes("--broadcast")) {
  fail("Mainnet broadcast is not available from this runner; it only runs the preflight");
}

await requirePrivateFile(environmentPath);
const environment = chainEnvironment(
  parseEnvironment(await readFile(environmentPath, "utf8")),
  target,
);
validateMainnetEnvironment(environment);

console.log(`Starting ${target.name} deployment preflight without broadcast`);
const relay = chain === "elysium" ? await startTlsRelay(environment.TOPBLAST_RPC_URL) : null;
const rpcUrl = relay ? relay.url : environment.TOPBLAST_RPC_URL;
const child = spawn(
  "forge",
  [
    "script",
    "script/DeployTopblastMainnet.s.sol:DeployTopblastMainnet",
    "--rpc-url",
    rpcUrl,
    "-vvvv",
  ],
  {
    cwd: path.join(workspaceRoot, "packages/contracts"),
    env: { ...withoutTopblastVariables(process.env), ...environment },
    stdio: "inherit",
  },
);
child.once("error", (error) => {
  relay?.close();
  fail(`Could not start Foundry: ${error.message}`);
});
child.once("exit", (code, signal) => {
  relay?.close();
  if (signal) fail(`Foundry stopped after receiving ${signal}`);
  process.exitCode = code ?? 1;
});

function chainEnvironment(values, chainTarget) {
  if (chainTarget.suffix === null) return values;
  const resolved = {};
  for (const [key, value] of Object.entries(values)) {
    if (key.endsWith(chainTarget.suffix))
      resolved[key.slice(0, -chainTarget.suffix.length)] = value;
    else if (!key.startsWith("TOPBLAST_")) resolved[key] = value;
  }
  resolved.TOPBLAST_NETWORK = values.TOPBLAST_NETWORK;
  resolved.TOPBLAST_CHAIN_ID = chainTarget.chainId;
  return resolved;
}

function validateMainnetEnvironment(values) {
  if (values.TOPBLAST_NETWORK !== "mainnet" || values.TOPBLAST_CHAIN_ID !== target.chainId) {
    fail(`${environmentFile} must select ${target.name} chain ID ${target.chainId}`);
  }
  requireHttpsUrl(values, "TOPBLAST_RPC_URL");
  for (const key of [
    "TOPBLAST_TREASURY_ADDRESS",
    "TOPBLAST_BUYBACK_OPERATOR_ADDRESS",
    "TOPBLAST_ATTESTER_ADDRESS",
    "TOPBLAST_V4_POOL_MANAGER",
    "TOPBLAST_V4_POSITION_MANAGER",
    "TOPBLAST_V4_PERMIT2",
  ]) {
    requireAddress(values, key);
  }
  for (const key of [
    "TOPBLAST_GRADUATION_THRESHOLD_WEI",
    "TOPBLAST_VIRTUAL_NATIVE_RESERVE_WEI",
    "TOPBLAST_VIRTUAL_TOKEN_RESERVE_WEI",
    "TOPBLAST_BUYBACK_WITHDRAWAL_CAP_WEI",
    "TOPBLAST_V4_LP_FEE",
    "TOPBLAST_V4_TICK_SPACING",
  ]) {
    requireValue(values, key);
    if (!/^\d+$/u.test(values[key])) fail(`${key} must be a whole number`);
  }
  validateWalletPair(values, "TOPBLAST_DEPLOYER");
}

function validateWalletPair(values, prefix) {
  const privateKey = values[`${prefix}_PRIVATE_KEY`];
  requireValue(values, `${prefix}_PRIVATE_KEY`);
  requireAddress(values, `${prefix}_ADDRESS`);
  const normalizedKey = privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`;
  if (!/^0x[a-fA-F0-9]{64}$/u.test(normalizedKey)) {
    fail(`${prefix}_PRIVATE_KEY must be a 32-byte hexadecimal private key`);
  }
  if (
    privateKeyToAccount(normalizedKey).address.toLowerCase() !==
    values[`${prefix}_ADDRESS`].toLowerCase()
  ) {
    fail(`${prefix}_ADDRESS does not match its private key`);
  }
}

function parseEnvironment(source) {
  const values = {};
  for (const [index, rawLine] of source.split(/\r?\n/u).entries()) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) fail(`Invalid environment entry on line ${index + 1}`);
    const key = line.slice(0, separator).trim();
    if (!/^[A-Z][A-Z0-9_]*$/u.test(key)) fail(`Invalid environment key on line ${index + 1}`);
    if (Object.hasOwn(values, key)) fail(`Duplicate environment key: ${key}`);
    values[key] = unquote(line.slice(separator + 1).trim());
  }
  return values;
}

function unquote(value) {
  if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]) {
    return value.slice(1, -1);
  }
  return value;
}

async function requirePrivateFile(filePath) {
  const metadata = await stat(filePath);
  if ((metadata.mode & 0o077) !== 0) {
    fail(`${path.basename(filePath)} must be readable and writable only by its owner (mode 600)`);
  }
}

function requireValue(values, key) {
  if (!values[key]) fail(`${key} is required in ${environmentFile}`);
}

function requireAddress(values, key) {
  requireValue(values, key);
  if (!/^0x[a-fA-F0-9]{40}$/u.test(values[key])) fail(`${key} must be a valid EVM address`);
}

function requireHttpsUrl(values, key) {
  requireValue(values, key);
  let url;
  try {
    url = new URL(values[key]);
  } catch {
    fail(`${key} must be a valid URL`);
  }
  if (url.protocol !== "https:") fail(`${key} must use HTTPS`);
}

function withoutTopblastVariables(source) {
  return Object.fromEntries(Object.entries(source).filter(([key]) => !key.startsWith("TOPBLAST_")));
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

async function startTlsRelay(upstreamUrl) {
  const server = createServer(async (request, response) => {
    try {
      const body = await readBody(request);
      const upstream = await globalThis.fetch(upstreamUrl, {
        method: request.method ?? "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      const payload = Buffer.from(await upstream.arrayBuffer());
      response.writeHead(upstream.status, { "content-type": "application/json" });
      response.end(payload);
    } catch (error) {
      response.writeHead(502, { "content-type": "application/json" });
      response.end(
        JSON.stringify({ error: error instanceof Error ? error.message : "Relay failed" }),
      );
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not bind local TLS relay");
  return { url: `http://127.0.0.1:${address.port}`, close: () => server.close() };
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}
