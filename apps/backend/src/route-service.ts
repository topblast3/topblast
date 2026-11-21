import type { Address, TokenRoute } from "@topblast/shared";

import { failure, type ApiResult } from "./api-result.js";

export interface RouteRepository {
  resolve(chainId: number, token: Address): Promise<TokenRoute | null>;
}

export class RouteService {
  constructor(private readonly repository: RouteRepository) {}

  async resolve(chainId: number, token: Address): Promise<ApiResult<TokenRoute>> {
    const route = await this.repository.resolve(chainId, token);
    if (route === null) return failure("not-found", "No trade route exists for this token");
    if (!route.executable) {
      return failure("route-unavailable", route.unavailableReason ?? "Trade route is unavailable");
    }
    return { ok: true, data: route };
  }
}
