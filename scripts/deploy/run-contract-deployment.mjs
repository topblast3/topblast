import { readFile, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import process from "node:process";

import { privateKeyToAccount } from "viem/accounts";

const workspaceRoot = process.cwd();
const stage = process.argv[2];
const broadcast = process.argv.includes("--broadcast");
const launchCanaries = process.argv.includes("--launch-canaries");
// Elysium Testnet only: deploy Uniswap v4 first, since Uniswap has no official deployment there.
const deployUniswapV4 = process.argv.includes("--deploy-uniswap-v4");
// One .env.testnet holds every chain. Robinhood uses the plain names; `--chain elysium` reads
// the same names with a _99801 suffix (TOPBLAST_RPC_URL_99801) and never the Robinhood values.
const chainFlag = process.argv.indexOf("--chain");
const chain = chainFlag === -1 ? "robinhood" : process.argv[chainFlag + 1];
const chains = {
  robinhood: { name: "Robinhood testnet", chainId: "46630", suffix: null },
  elysium: { name: "Elysium testnet", chainId: "99801", suffix: "_99801" },
};

if (stage !== "testnet") {
  fail("Only the reviewed testnet deployment flows are currently available");
}
if (!Object.hasOwn(chains, chain)) fail("--chain must be robinhood or elysium");
const target = chains[chain];
if (deployUniswapV4 && chain !== "elysium") fail("--deploy-uniswap-v4 is only for Elysium testnet");

const environmentFile = `.env.${stage}`;
const environmentPath = path.join(workspaceRoot, environmentFile);
const environment = chainEnvironment(
  parseEnvironment(await readFile(environmentPath, "utf8")),
  target,
);
await requirePrivateFile(environmentPath);
if (deployUniswapV4) validateUniswapV4Environment(environment);
else validateTestnetEnvironment(environment);

const scriptTarget = deployUniswapV4
  ? "script/DeployUniswapV4Testnet.s.sol:DeployUniswapV4Testnet"
  : launchCanaries
    ? "script/LaunchTopblastTestTokens.s.sol:LaunchTopblastTestTokens"
    : "script/DeployTopblastTestnet.s.sol:DeployTopblastTestnet";
const forgeArguments = [
  "script",
  scriptTarget,
  "--rpc-url",
  environment.TOPBLAST_RPC_URL,
  "-vvvv",
];
if (broadcast) forgeArguments.splice(-1, 0, "--broadcast");

const action = deployUniswapV4
  ? "Uniswap v4 deployment"
  : launchCanaries
    ? "canary launch"
    : "deployment";
console.log(
  broadcast
    ? `Starting reviewed ${target.name} ${action} broadcast`
    : `Starting ${target.name} ${action} preflight without broadcast`,
);

const child = spawn("forge", forgeArguments, {
  cwd: path.join(workspaceRoot, "packages/contracts"),
  env: { ...withoutTopblastVariables(process.env), ...environment },
  stdio: "inherit",
});

child.once("error", (error) => fail(`Could not start Foundry: ${error.message}`));
child.once("exit", (code, signal) => {
  if (signal) fail(`Foundry stopped after receiving ${signal}`);
  process.exitCode = code ?? 1;
});

/**
 * For a suffixed chain, every TOPBLAST_ value comes from its suffixed key; plain TOPBLAST_ keys
 * (the Robinhood values) are dropped so they cannot be broadcast on the wrong chain.
 */
function chainEnvironment(values, chainTarget) {
  if (chainTarget.suffix === null) return values;
  const resolved = {};
  for (const [key, value] of Object.entries(values)) {
    if (key.endsWith(chainTarget.suffix)) resolved[key.slice(0, -chainTarget.suffix.length)] = value;
    else if (!key.startsWith("TOPBLAST_")) resolved[key] = value;
  }
  resolved.TOPBLAST_NETWORK = values.TOPBLAST_NETWORK;
  resolved.TOPBLAST_CHAIN_ID = chainTarget.chainId;
  return resolved;
}

function parseEnvironment(source) {
  const values = {};
  for (const [index, rawLine] of source.split(/\r?\n/u).entries()) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) fail(`Invalid environment entry on line ${index + 1}`);

    const key = line.slice(0, separator).trim();
    if (!/^[A-Z][A-Z0-9_]*$/u.test(key)) {
      fail(`Invalid environment key on line ${index + 1}`);
    }
    if (Object.hasOwn(values, key)) fail(`Duplicate environment key: ${key}`);
    values[key] = unquote(line.slice(separator + 1).trim(), index + 1);
  }
  return values;
}

function unquote(value, lineNumber) {
  if (value.length < 2) return value;
  const first = value[0];
  const last = value.at(-1);
  if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
    return value.slice(1, -1);
  }
  if (first === '"' || first === "'" || last === '"' || last === "'") {
    fail(`Unbalanced quotes on line ${lineNumber}`);
  }
  return value;
}

async function requirePrivateFile(filePath) {
  const metadata = await stat(filePath);
  if ((metadata.mode & 0o077) !== 0) {
    fail(`${path.basename(filePath)} must be readable and writable only by its owner (mode 600)`);
  }
}

function validateTestnetEnvironment(environment) {
  requireValue(environment, "TOPBLAST_DEPLOYER_PRIVATE_KEY");
  requireHttpsUrl(environment, "TOPBLAST_RPC_URL");
  requireAddress(environment, "TOPBLAST_TREASURY_ADDRESS");
  requireAddress(environment, "TOPBLAST_BUYBACK_OPERATOR_ADDRESS");
  requireAddress(environment, "TOPBLAST_V4_POOL_MANAGER");
  requireAddress(environment, "TOPBLAST_V4_POSITION_MANAGER");
  requireAddress(environment, "TOPBLAST_V4_PERMIT2");
  validateWalletPair(environment, "TOPBLAST_DEPLOYER", true);
  validateWalletPair(environment, "TOPBLAST_UPGRADE_ADMIN", false);
  validateWalletPair(environment, "TOPBLAST_KEEPER", false);
  validateWalletPair(environment, "TOPBLAST_BUYBACK_OPERATOR", false);
  validateWalletPair(environment, "TOPBLAST_ATTESTER", false);

  if (environment.TOPBLAST_NETWORK !== "testnet" || environment.TOPBLAST_CHAIN_ID !== target.chainId) {
    fail(`${environmentFile} must select ${target.name} chain ID ${target.chainId}`);
  }
  if (!/^(?:0x)?[a-fA-F0-9]{64}$/u.test(environment.TOPBLAST_DEPLOYER_PRIVATE_KEY)) {
    fail("TOPBLAST_DEPLOYER_PRIVATE_KEY must be a 32-byte hexadecimal private key");
  }
}

function validateUniswapV4Environment(environment) {
  requireValue(environment, "TOPBLAST_DEPLOYER_PRIVATE_KEY");
  requireHttpsUrl(environment, "TOPBLAST_RPC_URL");
  requireAddress(environment, "TOPBLAST_V4_PERMIT2");
  validateWalletPair(environment, "TOPBLAST_DEPLOYER", true);
  if (environment.TOPBLAST_NETWORK !== "testnet" || environment.TOPBLAST_CHAIN_ID !== target.chainId) {
    fail(`${environmentFile} must select ${target.name} chain ID ${target.chainId}`);
  }
}

function validateWalletPair(environment, prefix, required) {
  const privateKey = environment[`${prefix}_PRIVATE_KEY`];
  const address = environment[`${prefix}_ADDRESS`];
  if (!privateKey && !address && !required) return;
  if (!privateKey || !address) fail(`${prefix} must provide both private key and address`);

  const normalizedKey = privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`;
  if (!/^0x[a-fA-F0-9]{64}$/u.test(normalizedKey)) {
    fail(`${prefix}_PRIVATE_KEY must be a 32-byte hexadecimal private key`);
  }
  requireAddress(environment, `${prefix}_ADDRESS`);
  const derivedAddress = privateKeyToAccount(normalizedKey).address;
  if (derivedAddress.toLowerCase() !== address.toLowerCase()) {
    fail(`${prefix}_ADDRESS does not match its private key`);
  }
}

function requireValue(environment, key) {
  if (!environment[key]) fail(`${key}${target.suffix ?? ""} is required in ${environmentFile}`);
}

function requireAddress(environment, key) {
  requireValue(environment, key);
  if (!/^0x[a-fA-F0-9]{40}$/u.test(environment[key])) {
    fail(`${key} must be a valid EVM address`);
  }
}

function requireHttpsUrl(environment, key) {
  requireValue(environment, key);
  let url;
  try {
    url = new URL(environment[key]);
  } catch {
    fail(`${key} must be a valid URL`);
  }
  if (url.protocol !== "https:") fail(`${key} must use HTTPS`);
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** Shell TOPBLAST_ variables are ignored so only the reviewed .env file reaches Foundry. */
function withoutTopblastVariables(values) {
  return Object.fromEntries(Object.entries(values).filter(([key]) => !key.startsWith("TOPBLAST_")));
}
