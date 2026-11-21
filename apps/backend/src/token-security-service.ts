import type { Address, Hex } from "@topblast/shared";

import { failure, type ApiResult } from "./api-result.js";

export interface TokenSecurityRecord {
  readonly token: Address;
  readonly lpDisposition: "burned" | null;
  readonly lpTransactionHash: Hex | null;
}

export interface TokenSecurityView extends TokenSecurityRecord {
  readonly tokenCode: "non-upgradeable";
}

export interface TokenSecurityRepository {
  findByToken(chainId: number, token: Address): Promise<TokenSecurityRecord | null>;
}

export class TokenSecurityService {
  constructor(private readonly repository: TokenSecurityRepository) {}

  async get(chainId: number, token: Address): Promise<ApiResult<TokenSecurityView>> {
    const record = await this.repository.findByToken(chainId, token);
    if (record === null) return failure("not-found", "Token security evidence was not found");
    return { ok: true, data: { ...record, tokenCode: "non-upgradeable" } };
  }
}
