import { parseAddress } from "./environment.js";
import { getChainTarget } from "./chains.js";
import type { Address, ChainFamily, NetworkStage } from "./types.js";

export interface CoreDeploymentAddresses {
  readonly chainConfig: Address;
  readonly quoteRegistry: Address;
  readonly protectionPolicyRegistry: Address;
  readonly identityRegistry: Address;
  readonly factory: Address;
  readonly factoryImplementation: Address;
  readonly feeVault: Address;
  readonly feeVaultImplementation: Address;
  readonly curveImplementation: Address;
  readonly curveBeacon: Address;
  readonly tokenDeployer: Address;
  readonly curveProxyDeployer: Address;
  readonly hook: Address;
  readonly graduationAdapter: Address;
  readonly swapRouter: Address;
  readonly safe: Address;
  readonly timelock: Address;
  readonly treasury: Address;
}

export interface V4InfrastructureAddresses {
  readonly poolManager: Address;
  readonly positionManager: Address;
  readonly universalRouter: Address;
  readonly permit2: Address;
  readonly stateView: Address;
  readonly quoter: Address;
}

export interface DeploymentManifest {
  readonly schemaVersion: 1;
  readonly chain: ChainFamily;
  readonly stage: NetworkStage;
  readonly chainId: number;
  readonly deploymentBlock: bigint;
  readonly core: CoreDeploymentAddresses;
  readonly v4: V4InfrastructureAddresses;
}

const coreAddressFields = [
  "chainConfig",
  "quoteRegistry",
  "protectionPolicyRegistry",
  "identityRegistry",
  "factory",
  "factoryImplementation",
  "feeVault",
  "feeVaultImplementation",
  "curveImplementation",
  "curveBeacon",
  "tokenDeployer",
  "curveProxyDeployer",
  "hook",
  "graduationAdapter",
  "swapRouter",
  "safe",
  "timelock",
  "treasury",
] as const;

const v4AddressFields = [
  "poolManager",
  "positionManager",
  "universalRouter",
  "permit2",
  "stateView",
  "quoter",
] as const;

type UnknownRecord = Record<string, unknown>;

function requireRecord(value: unknown, fieldName: string): UnknownRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${fieldName} must be an object`);
  }

  return value as UnknownRecord;
}

function parseAddressRecord<T extends readonly string[]>(
  value: unknown,
  fieldName: string,
  fields: T,
): { readonly [K in T[number]]: Address } {
  const record = requireRecord(value, fieldName);
  const parsed: Record<string, Address> = {};

  for (const key of fields) {
    if (typeof record[key] !== "string") {
      throw new Error(`${fieldName}.${key} must be a string`);
    }

    parsed[key] = parseAddress(record[key], `${fieldName}.${key}`);
  }

  return parsed as { readonly [K in T[number]]: Address };
}

function requireInteger(value: unknown, fieldName: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${fieldName} must be a positive safe integer`);
  }

  return value;
}

export function parseDeploymentManifest(value: unknown): DeploymentManifest {
  const record = requireRecord(value, "deployment manifest");

  if (
    record.schemaVersion !== 1 ||
    (record.chain !== "robinhood" && record.chain !== "elysium")
  ) {
    throw new Error("Unsupported deployment manifest identity or schema version");
  }

  if (record.stage !== "testnet" && record.stage !== "mainnet") {
    throw new Error("Deployment stage must be testnet or mainnet");
  }

  const chainId = requireInteger(record.chainId, "chainId");
  const expectedChainId = getChainTarget(record.chain, record.stage).chainId;

  if (chainId !== expectedChainId) {
    throw new Error(`Deployment chain ID does not match ${record.stage}`);
  }

  if (typeof record.deploymentBlock !== "string" || !/^\d+$/u.test(record.deploymentBlock)) {
    throw new Error("deploymentBlock must be a decimal string");
  }

  return {
    schemaVersion: 1,
    chain: record.chain,
    stage: record.stage,
    chainId,
    deploymentBlock: BigInt(record.deploymentBlock),
    core: parseAddressRecord(record.core, "core", coreAddressFields),
    v4: parseAddressRecord(record.v4, "v4", v4AddressFields),
  };
}
