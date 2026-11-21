import assert from "node:assert/strict";
import test from "node:test";

import {
  verifyDeployment,
  type Address,
  type DeploymentManifest,
  type DeploymentVerificationReader,
  type Hex,
} from "../src/index.js";

const ZERO = address(0);
const DEPLOYER = address(99);

test("deployment verifier accepts complete Robinhood wiring and ownership", async () => {
  const manifest = deploymentManifest();
  const report = await verifyDeployment(manifest, compliantReader(manifest), {
    deployer: DEPLOYER,
  });

  assert.deepEqual(report, { ok: true, issues: [] });
});

test("deployment verifier reports chain, source, hook, and ownership failures", async () => {
  const manifest = deploymentManifest();
  const reader = compliantReader(manifest);
  reader.chainId = 4_663;
  reader.unverified = manifest.core.swapRouter;
  reader.addressValues.set(key(manifest.core.factory, "owner"), DEPLOYER);
  const invalidHookManifest = {
    ...manifest,
    core: { ...manifest.core, hook: address(1) },
  };

  const report = await verifyDeployment(invalidHookManifest, reader, { deployer: DEPLOYER });
  const codes = report.issues.map(({ code }) => code);

  assert.equal(report.ok, false);
  assert.ok(codes.includes("chain-id"));
  assert.ok(codes.includes("source-unverified"));
  assert.ok(codes.includes("hook-flags"));
  assert.ok(codes.includes("factory-owner"));
  assert.ok(codes.includes("deployer-role"));
});

class MemoryVerificationReader implements DeploymentVerificationReader {
  chainId = 46_630;
  unverified: Address | null = null;
  readonly addressValues = new Map<string, Address>();
  readonly proxyImplementations = new Map<Address, Address>();

  async getChainId(): Promise<number> {
    return this.chainId;
  }

  async getCode(): Promise<Hex> {
    return "0x01";
  }

  async getProxyImplementation(proxy: Address): Promise<Address> {
    return this.proxyImplementations.get(proxy) ?? ZERO;
  }

  async readAddress(contract: Address, functionName: string): Promise<Address> {
    return this.addressValues.get(key(contract, functionName)) ?? ZERO;
  }

  async readBoolean(_contract: Address, functionName: string): Promise<boolean> {
    return functionName === "active";
  }

  async readUint(_contract: Address, functionName: string): Promise<bigint> {
    if (functionName === "wiringStatus") return 63n;
    if (functionName === "getMinDelay") return 172_800n;
    return 0n;
  }

  async isSourceVerified(addressValue: Address): Promise<boolean> {
    return addressValue !== this.unverified;
  }
}

function compliantReader(manifest: DeploymentManifest): MemoryVerificationReader {
  const reader = new MemoryVerificationReader();
  const { core } = manifest;
  setOwners(reader, core);
  reader.proxyImplementations.set(core.factory, core.factoryImplementation);
  reader.proxyImplementations.set(core.feeVault, core.feeVaultImplementation);
  setAddress(reader, core.tokenDeployer, "factory", core.factory);
  setAddress(reader, core.curveProxyDeployer, "factory", core.factory);
  setAddress(reader, core.feeVault, "factory", core.factory);
  setAddress(reader, core.feeVault, "hook", core.hook);
  setAddress(reader, core.hook, "factory", core.factory);
  setAddress(reader, core.hook, "feeVault", core.feeVault);
  setAddress(reader, core.graduationAdapter, "factory", core.factory);
  setAddress(reader, core.swapRouter, "factory", core.factory);
  return reader;
}

function setOwners(reader: MemoryVerificationReader, core: DeploymentManifest["core"]): void {
  for (const contract of [core.factory, core.feeVault, core.curveBeacon, core.chainConfig]) {
    setAddress(reader, contract, "owner", core.timelock);
  }
  for (const contract of [
    core.quoteRegistry,
    core.protectionPolicyRegistry,
    core.identityRegistry,
  ]) {
    setAddress(reader, contract, "owner", core.safe);
  }
  setAddress(reader, core.factory, "pendingOwner", ZERO);
  setAddress(reader, core.feeVault, "pendingOwner", ZERO);
}

function setAddress(
  reader: MemoryVerificationReader,
  contract: Address,
  functionName: string,
  value: Address,
): void {
  reader.addressValues.set(key(contract, functionName), value);
}

function deploymentManifest(): DeploymentManifest {
  return {
    schemaVersion: 1,
    chain: "robinhood",
    stage: "testnet",
    chainId: 46_630,
    deploymentBlock: 1n,
    core: {
      chainConfig: address(1),
      quoteRegistry: address(2),
      protectionPolicyRegistry: address(3),
      identityRegistry: address(4),
      factory: address(5),
      factoryImplementation: address(6),
      feeVault: address(7),
      feeVaultImplementation: address(8),
      curveImplementation: address(9),
      curveBeacon: address(10),
      tokenDeployer: address(11),
      curveProxyDeployer: address(12),
      hook: address(8_396),
      graduationAdapter: address(14),
      swapRouter: address(15),
      safe: address(16),
      timelock: address(17),
      treasury: address(18),
    },
    v4: {
      poolManager: address(20),
      positionManager: address(21),
      universalRouter: address(22),
      permit2: address(23),
      stateView: address(24),
      quoter: address(25),
    },
  };
}

function key(contract: Address, functionName: string): string {
  return `${contract.toLowerCase()}:${functionName}`;
}

function address(value: number): Address {
  return `0x${value.toString(16).padStart(40, "0")}` as Address;
}
