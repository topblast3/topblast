import type { Address, Hex } from "@topblast/shared";

import { failure, type ApiResult } from "./api-result.js";

export type TokenLifecycle = "active" | "graduating" | "graduated" | "failed";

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
}

export interface TokenRepository {
  findByAddress(chainId: number, address: Address): Promise<TokenView | null>;
  list(chainId: number, limit: number, cursor: string | null): Promise<readonly TokenView[]>;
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
  ): Promise<ApiResult<readonly TokenView[]>> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return failure("invalid-request", "List limit must be between 1 and 100");
    }
    if (cursor !== null && !/^0x[a-fA-F0-9]{40}$/u.test(cursor)) {
      return failure("invalid-request", "List cursor must be a token address");
    }
    return { ok: true, data: await this.repository.list(chainId, limit, cursor) };
  }
}
