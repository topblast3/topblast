import {
  topblastPoolKey,
  type Address,
  type TokenRoute,
  type V4InfrastructureAddresses,
} from "@topblast/shared";

import type { QueryClient } from "./postgres-identity-repository.js";
import type { RouteRepository } from "./route-service.js";

interface RouteRow {
  readonly curve_address: string;
  readonly lifecycle_status: string;
  readonly ntt_mode?: boolean;
}

export interface RouteNetworkConfiguration {
  readonly v4: V4InfrastructureAddresses;
  readonly hook: Address;
  /** Hook of the NTT launch stack (TOPBLAST_NTT_HOOK_ADDRESS): NTT tokens graduate into its pools. */
  readonly nttHook?: Address | null;
  /** LP fee and tick spacing the graduation adapter seeds pools with. */
  readonly lpFee: number;
  readonly tickSpacing: number;
  /**
   * TOPBLAST_POST_GRADUATION_EXECUTABLE: true only after the Universal Router fork test
   * (packages/contracts/test/fork/TopBlastUniversalRouterFork.t.sol) passes on this chain.
   */
  readonly postGraduationExecutable: boolean;
}

export type RouteNetworkConfigurations = Readonly<
  Partial<Record<4_663 | 46_630 | 99_901 | 99_801, RouteNetworkConfiguration>>
>;

export class PostgresRouteRepository implements RouteRepository {
  constructor(
    private readonly database: QueryClient,
    private readonly networks: RouteNetworkConfigurations,
    /** NTT Mode is on and migration 0006 (tokens.ntt_mode) is applied. */
    private readonly nttMode = false,
  ) {}

  async resolve(chainId: number, token: Address): Promise<TokenRoute | null> {
    const rows = await this.database.query<RouteRow>(
      `select curve_address, lifecycle_status${this.nttMode ? ", ntt_mode" : ""}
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

    const hook = row.ntt_mode === true && network.nttHook ? network.nttHook : network.hook;
    if (row.ntt_mode === true && !network.nttHook) return null;
    const unavailableReason = routeUnavailableReason(
      row.lifecycle_status,
      network.postGraduationExecutable && isConfigured(network.v4.universalRouter) &&
        isConfigured(network.v4.quoter),
    );
    return {
      venue: "uniswap-v4",
      token,
      curve: parseAddress(row.curve_address, "curve"),
      poolManager: network.v4.poolManager,
      universalRouter: network.v4.universalRouter,
      permit2: network.v4.permit2,
      quoter: network.v4.quoter,
      hook,
      poolKey: topblastPoolKey({
        token,
        hook,
        fee: network.lpFee,
        tickSpacing: network.tickSpacing,
      }),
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

/** A zero address means the chain has no such contract configured. */
function isConfigured(address: Address): boolean {
  return !/^0x0{40}$/u.test(address);
}

function parseAddress(value: string, label: string): Address {
  if (!/^0x[a-fA-F0-9]{40}$/u.test(value)) {
    throw new Error(`Route row contains an invalid ${label} address`);
  }
  return value as Address;
}
