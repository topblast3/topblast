import { readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

import { createPublicClient, getAddress, http, zeroAddress } from "viem";

const workspaceRoot = process.cwd();
const environment = parseEnvironment(
  await readFile(path.join(workspaceRoot, ".env.testnet"), "utf8"),
);
const client = createPublicClient({ transport: http(required("TOPBLAST_RPC_URL")) });

const addresses = {
  chainConfig: address("TOPBLAST_CHAIN_CONFIG_ADDRESS"),
  quoteRegistry: address("TOPBLAST_QUOTE_REGISTRY_ADDRESS"),
  protectionRegistry: address("TOPBLAST_PROTECTION_POLICY_REGISTRY_ADDRESS"),
  identityRegistry: address("TOPBLAST_IDENTITY_REGISTRY_ADDRESS"),
  feeVaultImplementation: address("TOPBLAST_FEE_VAULT_IMPLEMENTATION_ADDRESS"),
  feeVault: address("TOPBLAST_FEE_VAULT_ADDRESS"),
  curveImplementation: address("TOPBLAST_CURVE_IMPLEMENTATION_ADDRESS"),
  curveBeacon: address("TOPBLAST_CURVE_BEACON_ADDRESS"),
  tokenDeployer: address("TOPBLAST_TOKEN_DEPLOYER_ADDRESS"),
  curveDeployer: address("TOPBLAST_CURVE_DEPLOYER_ADDRESS"),
  factoryImplementation: address("TOPBLAST_FACTORY_IMPLEMENTATION_ADDRESS"),
  factory: address("TOPBLAST_FACTORY_ADDRESS"),
  hook: address("TOPBLAST_HOOK_ADDRESS"),
  graduationAdapter: address("TOPBLAST_GRADUATION_ADAPTER_ADDRESS"),
  swapRouter: address("TOPBLAST_SWAP_ROUTER_ADDRESS"),
};

const abi = await loadAbis([
  "TopBlastChainConfig",
  "TopBlastQuoteRegistry",
  "TopBlastProtectionPolicyRegistry",
  "TopBlastIdentityRegistry",
  "TopBlastFeeVault",
  "TopBlastTokenDeployer",
  "TopBlastCurveDeployer",
  "TopBlastLaunchFactory",
  "TopBlastHook",
  "TopBlastV4GraduationAdapter",
  "TopBlastSwapRouter",
]);

assertEqual(await client.getChainId(), 46_630, "chain ID");
await Promise.all(
  Object.entries(addresses).map(async ([name, contractAddress]) => {
    const bytecode = await client.getCode({ address: contractAddress });
    if (!bytecode || bytecode === "0x") throw new Error(`${name} has no runtime bytecode`);
  }),
);

assertEqual(await read("TopBlastLaunchFactory", addresses.factory, "active"), true, "factory active");
assertEqual(await read("TopBlastLaunchFactory", addresses.factory, "wiringStatus"), 63n, "wiring mask");
assertAddress(await read("TopBlastLaunchFactory", addresses.factory, "graduationAdapter"), addresses.graduationAdapter, "graduation adapter");
assertAddress(await read("TopBlastLaunchFactory", addresses.factory, "swapRouter"), addresses.swapRouter, "swap router");
assertAddress(await read("TopBlastFeeVault", addresses.feeVault, "factory"), addresses.factory, "vault factory");
assertAddress(await read("TopBlastFeeVault", addresses.feeVault, "hook"), addresses.hook, "vault hook");
assertAddress(await read("TopBlastFeeVault", addresses.feeVault, "buybackOperator"), address("TOPBLAST_BUYBACK_OPERATOR_ADDRESS"), "buyback operator");
assertEqual(await read("TopBlastHook", addresses.hook, "wiringComplete"), true, "hook wiring");
assertAddress(await read("TopBlastHook", addresses.hook, "factory"), addresses.factory, "hook factory");
assertAddress(await read("TopBlastHook", addresses.hook, "feeVault"), addresses.feeVault, "hook vault");
assertAddress(await read("TopBlastV4GraduationAdapter", addresses.graduationAdapter, "factory"), addresses.factory, "adapter factory");
assertAddress(await read("TopBlastV4GraduationAdapter", addresses.graduationAdapter, "hook"), addresses.hook, "adapter hook");
assertAddress(await read("TopBlastSwapRouter", addresses.swapRouter, "factory"), addresses.factory, "router factory");
assertAddress(await read("TopBlastTokenDeployer", addresses.tokenDeployer, "factory"), addresses.factory, "token deployer factory");
assertAddress(await read("TopBlastCurveDeployer", addresses.curveDeployer, "factory"), addresses.factory, "curve deployer factory");
assertEqual(await read("TopBlastQuoteRegistry", addresses.quoteRegistry, "isSupported", [zeroAddress]), true, "native quote support");

const launchConfig = await read("TopBlastChainConfig", addresses.chainConfig, "launchConfig");
assertEqual(
  launchConfig.graduationThresholdNative,
  100_000_000_000_000_000n,
  "graduation threshold",
);
assertEqual(
  launchConfig.virtualNativeReserve,
  40_000_000_000_000_000n,
  "virtual native reserve",
);

const deployer = address("TOPBLAST_DEPLOYER_ADDRESS");
for (const [name, contractAddress, contractName] of [
  ["chain config", addresses.chainConfig, "TopBlastChainConfig"],
  ["quote registry", addresses.quoteRegistry, "TopBlastQuoteRegistry"],
  ["protection registry", addresses.protectionRegistry, "TopBlastProtectionPolicyRegistry"],
  ["identity registry", addresses.identityRegistry, "TopBlastIdentityRegistry"],
  ["fee vault", addresses.feeVault, "TopBlastFeeVault"],
  ["factory", addresses.factory, "TopBlastLaunchFactory"],
]) {
  assertAddress(await read(contractName, contractAddress, "owner"), deployer, `${name} owner`);
}

assertAddress(
  await client.readContract({
    address: addresses.curveBeacon,
    abi: [{ type: "function", name: "owner", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] }],
    functionName: "owner",
  }),
  deployer,
  "curve beacon owner",
);

console.log("Robinhood testnet live deployment verification passed.");
console.log(`- chain ID: 46630`);
console.log(`- contracts with bytecode: ${Object.keys(addresses).length}`);
console.log("- factory wiring: 63/63");
console.log("- launch threshold: 0.1 ETH");
console.log("- ownership: temporary deployer, pending governance handoff");

async function read(contractName, contractAddress, functionName, args = []) {
  return client.readContract({
    address: contractAddress,
    abi: abi[contractName],
    functionName,
    args,
  });
}

async function loadAbis(names) {
  return Object.fromEntries(
    await Promise.all(
      names.map(async (name) => [
        name,
        JSON.parse(
          await readFile(path.join(workspaceRoot, `packages/contracts/abi/${name}.json`), "utf8"),
        ),
      ]),
    ),
  );
}

function parseEnvironment(source) {
  return Object.fromEntries(
    source
      .split(/\r?\n/u)
      .filter((line) => /^[A-Z_][A-Z0-9_]*=/u.test(line))
      .map((line) => {
        const separator = line.indexOf("=");
        return [line.slice(0, separator), line.slice(separator + 1).trim()];
      }),
  );
}

function required(key) {
  const value = environment[key];
  if (!value) throw new Error(`${key} is required in .env.testnet`);
  return value;
}

function address(key) {
  return getAddress(required(key));
}

function assertAddress(actual, expected, label) {
  assertEqual(getAddress(actual), getAddress(expected), label);
}

function assertEqual(actual, expected, label) {
  if (actual !== expected) throw new Error(`${label} verification failed`);
}
