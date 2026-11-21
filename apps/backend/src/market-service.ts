import type { MarketOverview, MarketTrade } from "@topblast/shared";

import { failure, type ApiResult } from "./api-result.js";

export interface MarketRepository {
  overview(chainId: number): Promise<MarketOverview>;
  recentTrades(chainId: number, limit: number): Promise<readonly MarketTrade[]>;
}

export class MarketService {
  constructor(private readonly repository: MarketRepository) {}

  async overview(chainId: number): Promise<ApiResult<MarketOverview>> {
    return { ok: true, data: await this.repository.overview(chainId) };
  }

  async recentTrades(chainId: number, limit: number): Promise<ApiResult<readonly MarketTrade[]>> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      return failure("invalid-request", "Trade feed limit must be between 1 and 100");
    }
    return { ok: true, data: await this.repository.recentTrades(chainId, limit) };
  }
}
