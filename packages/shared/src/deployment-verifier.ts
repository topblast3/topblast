import type { DeploymentManifest } from "./deployment.js";
import type { Address, Hex } from "./types.js";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as Address;
const REQUIRED_FACTORY_WIRING = 63n;
const REQUIRED_HOOK_FLAGS = (1n << 13n) | (1n << 7n) | (1n << 6n) | (1n << 3n) | (1n << 2n);
const HOOK_FLAG_MASK = (1n << 14n) - 1n;
const REQUIRED_TIMELOCK_DELAY = 48n * 60n * 60n;

export interface DeploymentVerificationReader {
  getChainId(): Promise<number>;
  getCode(address: Address): Promise<Hex>;
  getProxyImplementation(proxy: Address): Promise<Address>;
  readAddress(contract: Address, functionName: string): Promise<Address>;
  readBoolean(contract: Address, functionName: string): Promise<boolean>;
  readUint(contract: Address, functionName: string): Promise<bigint>;
  isSourceVerified(address: Address): Promise<boolean>;
}

export interface DeploymentVerifierOptions {
  readonly deployer: Address;
}

export interface DeploymentVerificationIssue {
  readonly code: string;
  readonly message: string;
  readonly address: Address | null;
}

export interface DeploymentVerificationReport {
  readonly ok: boolean;
  readonly issues: readonly DeploymentVerificationIssue[];
}

interface VerificationCheck {
  readonly code: string;
  readonly message: string;
  readonly address: Address | null;
  readonly verify: () => Promise<boolean>;
}

export async function verifyDeployment(
  manifest: DeploymentManifest,
  reader: DeploymentVerificationReader,
  options: DeploymentVerifierOptions,
): Promise<DeploymentVerificationReport> {
  const checks = deploymentChecks(manifest, reader, options);
  const results = await Promise.all(checks.map(async (check) => evaluate(check)));
  const issues = results.filter((issue): issue is DeploymentVerificationIssue => issue !== null);
  return { ok: issues.length === 0, issues };
}

function deploymentChecks(
  manifest: DeploymentManifest,
  reader: DeploymentVerificationReader,
  options: DeploymentVerifierOptions,
): readonly VerificationCheck[] {
  const { core } = manifest;
  const contracts = contractAddresses(manifest);
  return [
    check("chain-id", "RPC chain ID does not match the deployment manifest", null, async () =>
      equal(await reader.getChainId(), manifest.chainId),
    ),
    ...contracts.map((address) =>
      check("missing-code", "Deployment address has no runtime bytecode", address, async () =>
        hasCode(await reader.getCode(address)),
      ),
    ),
    ...contracts.map((address) =>
      check("source-unverified", "Contract source is not verified", address, async () =>
        reader.isSourceVerified(address),
      ),
    ),
    addressCheck(reader, core.factory, "owner", core.timelock, "factory-owner"),
    addressCheck(reader, core.feeVault, "owner", core.timelock, "fee-vault-owner"),
    addressCheck(reader, core.curveBeacon, "owner", core.timelock, "curve-beacon-owner"),
    addressCheck(reader, core.chainConfig, "owner", core.timelock, "chain-config-owner"),
    addressCheck(reader, core.quoteRegistry, "owner", core.safe, "quote-registry-owner"),
    addressCheck(
      reader,
      core.protectionPolicyRegistry,
      "owner",
      core.safe,
      "protection-registry-owner",
    ),
    addressCheck(reader, core.identityRegistry, "owner", core.safe, "identity-registry-owner"),
    addressCheck(reader, core.factory, "pendingOwner", ZERO_ADDRESS, "factory-pending-owner"),
    addressCheck(reader, core.feeVault, "pendingOwner", ZERO_ADDRESS, "vault-pending-owner"),
    proxyCheck(reader, core.factory, core.factoryImplementation, "factory-implementation"),
    proxyCheck(reader, core.feeVault, core.feeVaultImplementation, "vault-implementation"),
    addressCheck(reader, core.tokenDeployer, "factory", core.factory, "token-deployer-factory"),
    addressCheck(
      reader,
      core.curveProxyDeployer,
      "factory",
      core.factory,
      "curve-deployer-factory",
    ),
    addressCheck(reader, core.feeVault, "factory", core.factory, "fee-vault-factory"),
    addressCheck(reader, core.feeVault, "hook", core.hook, "fee-vault-hook"),
    addressCheck(reader, core.hook, "factory", core.factory, "hook-factory"),
    addressCheck(reader, core.hook, "feeVault", core.feeVault, "hook-vault"),
    addressCheck(reader, core.graduationAdapter, "factory", core.factory, "adapter-factory"),
    addressCheck(reader, core.swapRouter, "factory", core.factory, "router-factory"),
    check("factory-inactive", "Factory is not active", core.factory, async () =>
      reader.readBoolean(core.factory, "active"),
    ),
    check("factory-wiring", "Factory wiring status is incomplete", core.factory, async () =>
      equal(await reader.readUint(core.factory, "wiringStatus"), REQUIRED_FACTORY_WIRING),
    ),
    check("hook-flags", "Hook address does not encode the required permissions", core.hook, () =>
      Promise.resolve((BigInt(core.hook) & HOOK_FLAG_MASK) === REQUIRED_HOOK_FLAGS),
    ),
    check(
      "timelock-delay",
      "Timelock delay is less than 48 hours",
      core.timelock,
      async () => (await reader.readUint(core.timelock, "getMinDelay")) >= REQUIRED_TIMELOCK_DELAY,
    ),
    ...adminAddresses(core).map((address) =>
      check(
        "deployer-role",
        "Deployer still owns an administrative contract",
        address,
        async () => !sameAddress(await reader.readAddress(address, "owner"), options.deployer),
      ),
    ),
  ];
}

function contractAddresses(manifest: DeploymentManifest): readonly Address[] {
  const { core, v4 } = manifest;
  return [
    core.chainConfig,
    core.quoteRegistry,
    core.protectionPolicyRegistry,
    core.identityRegistry,
    core.factory,
    core.factoryImplementation,
    core.feeVault,
    core.feeVaultImplementation,
    core.curveImplementation,
    core.curveBeacon,
    core.tokenDeployer,
    core.curveProxyDeployer,
    core.hook,
    core.graduationAdapter,
    core.swapRouter,
    core.safe,
    core.timelock,
    v4.poolManager,
    v4.positionManager,
    v4.universalRouter,
    v4.permit2,
    v4.stateView,
    v4.quoter,
  ];
}

function adminAddresses(core: DeploymentManifest["core"]): readonly Address[] {
  return [
    core.chainConfig,
    core.quoteRegistry,
    core.protectionPolicyRegistry,
    core.identityRegistry,
    core.factory,
    core.feeVault,
    core.curveBeacon,
  ];
}

function addressCheck(
  reader: DeploymentVerificationReader,
  contract: Address,
  functionName: string,
  expected: Address,
  code: string,
): VerificationCheck {
  return check(code, `${functionName} does not match the deployment manifest`, contract, async () =>
    sameAddress(await reader.readAddress(contract, functionName), expected),
  );
}

function proxyCheck(
  reader: DeploymentVerificationReader,
  proxy: Address,
  expected: Address,
  code: string,
): VerificationCheck {
  return check(code, "Proxy implementation does not match the manifest", proxy, async () =>
    sameAddress(await reader.getProxyImplementation(proxy), expected),
  );
}

function check(
  code: string,
  message: string,
  address: Address | null,
  verify: () => Promise<boolean>,
): VerificationCheck {
  return { code, message, address, verify };
}

async function evaluate(check: VerificationCheck): Promise<DeploymentVerificationIssue | null> {
  try {
    if (await check.verify()) return null;
    return { code: check.code, message: check.message, address: check.address };
  } catch {
    return {
      code: `${check.code}-read-failed`,
      message: `Could not verify: ${check.message}`,
      address: check.address,
    };
  }
}

function hasCode(code: Hex): boolean {
  return code !== "0x" && !/^0x0*$/u.test(code);
}

function sameAddress(first: Address, second: Address): boolean {
  return first.toLowerCase() === second.toLowerCase();
}

function equal(first: number | bigint, second: number | bigint): boolean {
  return BigInt(first) === BigInt(second);
}
