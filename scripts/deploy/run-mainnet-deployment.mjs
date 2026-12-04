import { readFile, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import process from "node:process";

import { privateKeyToAccount } from "viem/accounts";

// Robinhood Chain mainnet preflight: simulates script/DeployTopblastMainnet.s.sol against the
// mainnet RPC without --broadcast. There is deliberately no broadcast mode here; a mainnet
// broadcast is run by hand after the simulation and wallet balances have been reviewed.
const MAINNET_CHAIN_ID = "4663";
const workspaceRoot = process.cwd();
const environmentFile = ".env.mainnet";
const environmentPath = path.join(workspaceRoot, environmentFile);

if (process.argv.includes("--broadcast")) {
  fail("Mainnet broadcast is not available from this runner; it only runs the preflight");
}

await requirePrivateFile(environmentPath);
const environment = parseEnvironment(await readFile(environmentPath, "utf8"));
validateMainnetEnvironment(environment);

console.log("Starting Robinhood mainnet deployment preflight without broadcast");
const child = spawn(
  "forge",
  [
    "script",
    "script/DeployTopblastMainnet.s.sol:DeployTopblastMainnet",
    "--rpc-url",
    environment.TOPBLAST_RPC_URL,
    "-vvvv",
  ],
  {
    cwd: path.join(workspaceRoot, "packages/contracts"),
    env: { ...withoutTopblastVariables(process.env), ...environment },
    stdio: "inherit",
  },
);
child.once("error", (error) => fail(`Could not start Foundry: ${error.message}`));
child.once("exit", (code, signal) => {
  if (signal) fail(`Foundry stopped after receiving ${signal}`);
  process.exitCode = code ?? 1;
});

function validateMainnetEnvironment(values) {
  if (values.TOPBLAST_NETWORK !== "mainnet" || values.TOPBLAST_CHAIN_ID !== MAINNET_CHAIN_ID) {
    fail(`${environmentFile} must select Robinhood mainnet chain ID ${MAINNET_CHAIN_ID}`);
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
  if (privateKeyToAccount(normalizedKey).address.toLowerCase() !== values[`${prefix}_ADDRESS`].toLowerCase()) {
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
    let value = line.slice(separator + 1).trim();
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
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
