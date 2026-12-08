import type { Address, Hex } from "@topblast/shared";

import { failure, type ApiResult } from "./api-result.js";

export type TokenLifecycle = "active" | "graduating" | "graduated" | "failed";

/**
 * NTT Mode bridge state of a multichain token:
 * - awaiting-graduation: launched on its home chain, trading on the curve;
 * - expanding: graduated, the bridge to the other chain is being set up;
 * - live: the bridge is open on both chains;
 * - paused: the bridge is paused on at least one chain (guardian or monitor).
 */
export type NttBridgeStatus = "awaiting-graduation" | "expanding" | "live" | "paused";

export interface NttChainView {
  readonly chainId: 4_663 | 99_901;
  readonly manager: Address;
  readonly paused: boolean;
  /** Token supply on this chain after the last bridge event the indexer saw. */
  readonly totalSupply: bigint | null;
}

export interface NttTokenView {
  readonly homeChainId: 4_663 | 99_901;
  readonly spokeChainId: 4_663 | 99_901;
  readonly status: NttBridgeStatus;
  readonly chains: readonly NttChainView[];
}

/** Which tokens a list returns: every token, NTT Mode tokens only, or single-chain tokens only. */
export type TokenListMode = "all" | "ntt" | "single";

export interface TokenView {
  readonly chainId: 4_663 | 46_630 | 99_901 | 99_801;
  readonly address: Address;
  readonly curve: Address;
  readonly creator: Address;
  readonly name: string;
  readonly symbol: string;
  readonly metadataUri: string;
  readonly metadataHash: Hex;
  readonly imageHash: Hex;
  readonly lifecycle: TokenLifecycle;
  readonly nativeRaised: bigint;
  readonly graduationThreshold: bigint;
  readonly graduationStartedAt: Date | null;
  readonly launchTransactionHash: Hex;
  /** Null for a single-chain token, and for every token while NTT Mode is off. */
  readonly ntt: NttTokenView | null;
}

export interface TokenRepository {
  findByAddress(chainId: number, address: Address): Promise<TokenView | null>;
  list(
    chainId: number,
    limit: number,
    cursor: string | null,
    mode?: TokenListMode,
  ): Promise<readonly TokenView[]>;
}

export class TokenService {
  constructor(private readonly repository: TokenRepository) {}

  async get(chainId: number, address: Address): Promise<ApiResult<TokenView>> {
    const token = await this.repository.findByAddress(chainId, address);
    if (token === null) return failure("not-found", "Token was not found on this network");
    return { ok: true, data: token };
  }

  async list(
    chainId: number,
    limit: number,
    cursor: string | null,
    mode: TokenListMode = "all",
  ): Promise<ApiResult<readonly TokenView[]>> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return failure("invalid-request", "List limit must be between 1 and 100");
    }
    if (cursor !== null && !/^0x[a-fA-F0-9]{40}$/u.test(cursor)) {
      return failure("invalid-request", "List cursor must be a token address");
    }
    return { ok: true, data: await this.repository.list(chainId, limit, cursor, mode) };
  }
}
