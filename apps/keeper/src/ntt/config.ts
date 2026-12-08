import type { Address } from "../types.js";

/** Fixed supply of every Topblast token, in wei (18 decimals). */
export const TOTAL_SUPPLY = 1_000_000_000n * 10n ** 18n;
export const TOKEN_DECIMALS = 18;
export const BPS = 10_000n;
/** Production default: 15% of supply per 24 hours, inbound and outbound. */
export const DEFAULT_RATE_LIMIT_BPS = 1_500n;
/** First pilot token: 1% of supply per 24 hours. */
export const PILOT_RATE_LIMIT_BPS = 100n;
export const RATE_LIMIT_DURATION_SECONDS = 86_400n;
/** Wormhole consistency level "finalized". */
export const CONSISTENCY_FINALIZED = 1;

export type NttChainId = 4_663 | 99_901;

export interface NttChain {
  readonly chainId: NttChainId;
  readonly wormholeChainId: number;
  readonly wormholeCore: Address;
  readonly name: string;
}

/** Wormhole Core addresses and chain IDs, checked on chain (core.chainId()) on 2026-12-07. */
export const nttChains: Readonly<Record<NttChainId, NttChain>> = {
  4_663: {
    chainId: 4_663,
    wormholeChainId: 72,
    wormholeCore: "0x141fBa8AD5D61bdaB45A047cF60b5Ad9784987FB",
    name: "Robinhood Chain",
  },
  99_901: {
    chainId: 99_901,
    wormholeChainId: 74,
    wormholeCore: "0xC8aD24fC6063c41cB5C12a8e3851AafC3b3CF027",
    name: "Elysium",
  },
};

export function otherChain(chainId: NttChainId): NttChainId {
  return chainId === 4_663 ? 99_901 : 4_663;
}

export function isNttChainId(value: number): value is NttChainId {
  return value === 4_663 || value === 99_901;
}

export interface NttPolicy {
  /** Rate limit per 24 hours as basis points of total supply, for inbound and outbound. */
  readonly rateLimitBps: bigint;
  /** Owner of every NttManager and Transceiver once wired, per chain: the multisig. */
  readonly owners: Readonly<Record<NttChainId, Address>>;
  /** Pause guardian per chain: may only pause. */
  readonly pausers: Readonly<Record<NttChainId, Address>>;
  /** Lets the bridge open with an EOA owner; for the pilot only. */
  readonly allowEoaOwner: boolean;
}

/** Rate limit amount in token wei for a basis-point share of total supply. */
export function rateLimitAmount(bps: bigint): bigint {
  if (bps <= 0n || bps > BPS) throw new Error("Rate limit must be between 1 and 10000 bps");
  return (TOTAL_SUPPLY * bps) / BPS;
}

/**
 * Robinhood (4663) reads the plain variable names; Elysium (99901) reads NAME_99901 and falls back
 * to the plain name, the same convention as the rest of the keeper.
 */
export function chainScopedValue(
  env: NodeJS.ProcessEnv,
  name: string,
  chainId: NttChainId,
): string | undefined {
  const scoped = chainId === 4_663 ? undefined : env[`${name}_${chainId}`]?.trim();
  return scoped || env[name]?.trim() || undefined;
}

export function parseNttPolicy(env: NodeJS.ProcessEnv): NttPolicy {
  const owners = {} as Record<NttChainId, Address>;
  const pausers = {} as Record<NttChainId, Address>;
  for (const chainId of [4_663, 99_901] as const) {
    const owner = address(
      chainScopedValue(env, "TOPBLAST_NTT_OWNER_ADDRESS", chainId),
      `TOPBLAST_NTT_OWNER_ADDRESS for ${chainId}`,
    );
    const pauser = address(
      chainScopedValue(env, "TOPBLAST_NTT_PAUSER_ADDRESS", chainId),
      `TOPBLAST_NTT_PAUSER_ADDRESS for ${chainId}`,
    );
    if (owner.toLowerCase() === pauser.toLowerCase()) {
      throw new Error(`NTT owner and pause guardian must differ on chain ${chainId}`);
    }
    owners[chainId] = owner;
    pausers[chainId] = pauser;
  }
  const raw = env.TOPBLAST_NTT_RATE_LIMIT_BPS?.trim();
  const rateLimitBps = raw ? BigInt(raw) : DEFAULT_RATE_LIMIT_BPS;
  rateLimitAmount(rateLimitBps);
  const allow = env.TOPBLAST_NTT_PILOT_ALLOW_EOA_OWNER?.trim().toLowerCase();
  if (allow && allow !== "true" && allow !== "false") {
    throw new Error("TOPBLAST_NTT_PILOT_ALLOW_EOA_OWNER must be true or false");
  }
  return { rateLimitBps, owners, pausers, allowEoaOwner: allow === "true" };
}

export function toBytes32(value: Address): `0x${string}` {
  return `0x${value.slice(2).toLowerCase().padStart(64, "0")}`;
}

function address(value: string | undefined, name: string): Address {
  const trimmed = value?.trim();
  if (!trimmed || !/^0x[a-fA-F0-9]{40}$/u.test(trimmed)) throw new Error(`${name} is required`);
  if (/^0x0{40}$/u.test(trimmed)) throw new Error(`${name} must not be the zero address`);
  return trimmed as Address;
}
