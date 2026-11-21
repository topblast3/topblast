import { readFile, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import process from "node:process";

import { privateKeyToAccount } from "viem/accounts";

const workspaceRoot = process.cwd();
const stage = process.argv[2];
const broadcast = process.argv.includes("--broadcast");
const launchCanaries = process.argv.includes("--launch-canaries");

if (stage !== "testnet") {
  fail("Only the reviewed Robinhood testnet deployment flow is currently available");
}

const environmentPath = path.join(workspaceRoot, `.env.${stage}`);
const environment = parseEnvironment(await readFile(environmentPath, "utf8"));
await requirePrivateFile(environmentPath);
validateTestnetEnvironment(environment);

const scriptTarget = launchCanaries
  ? "script/LaunchRobinhoodTestTokens.s.sol:LaunchRobinhoodTestTokens"
  : "script/DeployRobinhoodTestnet.s.sol:DeployRobinhoodTestnet";
const forgeArguments = [
  "script",
  scriptTarget,
  "--rpc-url",
  environment.TOPBLAST_RPC_URL,
  "-vvvv",
];
if (broadcast) forgeArguments.splice(-1, 0, "--broadcast");

console.log(
  broadcast
    ? launchCanaries
      ? "Starting reviewed Robinhood testnet canary launch broadcast"
      : "Starting reviewed Robinhood testnet deployment broadcast"
    : launchCanaries
      ? "Starting Robinhood testnet canary launch preflight without broadcast"
      : "Starting Robinhood testnet deployment preflight without broadcast",
);

const child = spawn("forge", forgeArguments, {
  cwd: path.join(workspaceRoot, "packages/contracts"),
  env: { ...process.env, ...environment },
  stdio: "inherit",
});

child.once("error", (error) => fail(`Could not start Foundry: ${error.message}`));
child.once("exit", (code, signal) => {
  if (signal) fail(`Foundry stopped after receiving ${signal}`);
  process.exitCode = code ?? 1;
});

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

  if (environment.TOPBLAST_NETWORK !== "testnet" || environment.TOPBLAST_CHAIN_ID !== "46630") {
    fail(".env.testnet must select Robinhood testnet chain ID 46630");
  }
  if (!/^(?:0x)?[a-fA-F0-9]{64}$/u.test(environment.TOPBLAST_DEPLOYER_PRIVATE_KEY)) {
    fail("TOPBLAST_DEPLOYER_PRIVATE_KEY must be a 32-byte hexadecimal private key");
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
  if (!environment[key]) fail(`${key} is required in .env.${stage}`);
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
