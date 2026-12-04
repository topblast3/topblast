import type {
  Address,
  TokenRoute,
  V4InfrastructureAddresses,
} from "@topblast/shared";

import type { QueryClient } from "./postgres-identity-repository.js";
import type { RouteRepository } from "./route-service.js";

interface RouteRow {
  readonly curve_address: string;
  readonly lifecycle_status: string;
}

export interface RouteNetworkConfiguration {
  readonly v4: V4InfrastructureAddresses;
  readonly hook: Address;
  readonly postGraduationExecutable: boolean;
}

export type RouteNetworkConfigurations = Readonly<
  Partial<Record<4_663 | 46_630 | 99_901 | 99_801, RouteNetworkConfiguration>>
>;

export class PostgresRouteRepository implements RouteRepository {
  constructor(
    private readonly database: QueryClient,
    private readonly networks: RouteNetworkConfigurations,
  ) {}

  async resolve(chainId: number, token: Address): Promise<TokenRoute | null> {
    const rows = await this.database.query<RouteRow>(
      `select curve_address, lifecycle_status
       from tokens
       where chain_id = $1 and lower(token_address) = lower($2)
       limit 1`,
      [chainId, token],
    );
    const row = rows[0];
    if (!row) return null;

    if (row.lifecycle_status === "active") {
      return {
        venue: "curve",
        token,
        curve: parseAddress(row.curve_address, "curve"),
        executable: true,
      };
    }

    const network = supportedChainId(chainId) ? this.networks[chainId] : undefined;
    if (!network) return null;

    const unavailableReason = routeUnavailableReason(
      row.lifecycle_status,
      network.postGraduationExecutable,
    );
    return {
      venue: "uniswap-v4",
      token,
      poolManager: network.v4.poolManager,
      universalRouter: network.v4.universalRouter,
      hook: network.hook,
      executable: unavailableReason === null,
      unavailableReason,
    };
  }
}

function supportedChainId(chainId: number): chainId is 4_663 | 46_630 | 99_901 | 99_801 {
  return chainId === 4_663 || chainId === 46_630 || chainId === 99_901 || chainId === 99_801;
}

function routeUnavailableReason(lifecycle: string, forkVerified: boolean): string | null {
  if (lifecycle === "graduating") return "Graduation is still in progress";
  if (lifecycle === "failed") return "Graduation requires operator recovery";
  if (lifecycle !== "graduated") throw new Error("Token row contains an unsupported lifecycle");
  return forkVerified ? null : "Post-graduation routing has not passed fork verification";
}

function parseAddress(value: string, label: string): Address {
  if (!/^0x[a-fA-F0-9]{40}$/u.test(value)) {
    throw new Error(`Route row contains an invalid ${label} address`);
  }
  return value as Address;
}
