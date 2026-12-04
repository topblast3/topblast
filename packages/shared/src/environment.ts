import { getAddress } from "viem";

import { getChainTarget } from "./chains.js";
import type { Address, ChainFamily, ChainTarget, NetworkStage } from "./types.js";

export interface RuntimeEnvironment {
  readonly target: ChainTarget;
  readonly rpcUrl: URL;
  readonly rpcFallbackUrl: URL | null;
  readonly publicApiUrl: URL;
  readonly databaseUrl: URL | null;
}

export type EnvironmentSource = Readonly<Record<string, string | undefined>>;

function requireValue(source: EnvironmentSource, name: string): string {
  const value = source[name]?.trim();

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function parseStage(value: string): NetworkStage {
  if (value === "testnet" || value === "mainnet") {
    return value;
  }

  throw new Error(`TOPBLAST_NETWORK must be testnet or mainnet, received: ${value}`);
}

/** TOPBLAST_CHAIN is optional so existing Robinhood services keep working unchanged. */
function parseChainFamily(value: string | undefined): ChainFamily {
  const chain = value?.trim() || "robinhood";
  if (chain === "robinhood" || chain === "elysium") return chain;
  throw new Error(`TOPBLAST_CHAIN must be robinhood or elysium, received: ${chain}`);
}

function parseChainId(value: string): number {
  if (!/^\d+$/u.test(value)) {
    throw new Error("TOPBLAST_CHAIN_ID must contain decimal digits only");
  }

  return Number(value);
}

function parseUrl(value: string, name: string): URL {
  const url = new URL(value);

  if (url.protocol !== "https:" && !isLocalHttpUrl(url)) {
    throw new Error(`${name} must use HTTPS outside localhost`);
  }

  return url;
}

function isLocalHttpUrl(url: URL): boolean {
  const isLocalHost = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  return isLocalHost && url.protocol === "http:";
}

function optionalUrl(source: EnvironmentSource, name: string): URL | null {
  const value = source[name]?.trim();
  return value ? parseUrl(value, name) : null;
}

function assertUrlMatchesStage(url: URL, stage: NetworkStage, fieldName: string): void {
  const conflictingStage = stage === "mainnet" ? "testnet" : "mainnet";

  if (url.hostname.toLowerCase().includes(conflictingStage)) {
    throw new Error(`${fieldName} hostname conflicts with ${stage} configuration`);
  }
}

export function parseRuntimeEnvironment(source: EnvironmentSource): RuntimeEnvironment {
  const stage = parseStage(requireValue(source, "TOPBLAST_NETWORK"));
  const target = getChainTarget(parseChainFamily(source.TOPBLAST_CHAIN), stage);
  const configuredChainId = parseChainId(requireValue(source, "TOPBLAST_CHAIN_ID"));

  if (configuredChainId !== target.chainId) {
    throw new Error(
      `Chain ID ${configuredChainId} does not match ${target.key} (${target.chainId})`,
    );
  }

  const rpcUrl = parseUrl(requireValue(source, "TOPBLAST_RPC_URL"), "TOPBLAST_RPC_URL");
  const rpcFallbackUrl = optionalUrl(source, "TOPBLAST_RPC_FALLBACK_URL");

  assertUrlMatchesStage(rpcUrl, stage, "TOPBLAST_RPC_URL");

  if (rpcFallbackUrl) {
    assertUrlMatchesStage(rpcFallbackUrl, stage, "TOPBLAST_RPC_FALLBACK_URL");
  }

  return {
    target,
    rpcUrl,
    rpcFallbackUrl,
    publicApiUrl: parseUrl(
      requireValue(source, "TOPBLAST_PUBLIC_API_URL"),
      "TOPBLAST_PUBLIC_API_URL",
    ),
    databaseUrl: optionalUrl(source, "DATABASE_URL"),
  };
}

export function parseAddress(value: string, fieldName: string): Address {
  try {
    return getAddress(value);
  } catch {
    throw new Error(`${fieldName} must be a valid EVM address`);
  }
}
