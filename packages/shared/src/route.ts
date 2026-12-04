import type { Address } from "./types.js";

export type TradeVenue = "curve" | "uniswap-v4";

export interface CurveRoute {
  readonly venue: "curve";
  readonly token: Address;
  readonly curve: Address;
  readonly executable: true;
}

/** Uniswap v4 pool key of a graduated Topblast pool (native quote is currency0). */
export interface V4PoolKey {
  readonly currency0: Address;
  readonly currency1: Address;
  readonly fee: number;
  readonly tickSpacing: number;
  readonly hooks: Address;
}

export interface V4Route {
  readonly venue: "uniswap-v4";
  readonly token: Address;
  /** The token's bonding curve; it still holds the creator fee settings the hook charges. */
  readonly curve: Address;
  readonly poolManager: Address;
  readonly universalRouter: Address;
  readonly permit2: Address;
  readonly quoter: Address;
  readonly hook: Address;
  readonly poolKey: V4PoolKey;
  readonly executable: boolean;
  readonly unavailableReason: string | null;
}

/** Native currency in a v4 pool key. */
export const v4NativeCurrency = "0x0000000000000000000000000000000000000000" as Address;

/**
 * Pool key of a graduated Topblast pool: native/token, the adapter's LP fee and spacing
 * and the Topblast hook. Native (address 0) always sorts first.
 */
export function topblastPoolKey(input: {
  readonly token: Address;
  readonly hook: Address;
  readonly fee: number;
  readonly tickSpacing: number;
}): V4PoolKey {
  return {
    currency0: v4NativeCurrency,
    currency1: input.token,
    fee: input.fee,
    tickSpacing: input.tickSpacing,
    hooks: input.hook,
  };
}

export type TokenRoute = CurveRoute | V4Route;

export function assertExecutableRoute(route: TokenRoute): void {
  if (!route.executable) {
    throw new Error(route.unavailableReason ?? "Trade route is not executable");
  }
}
