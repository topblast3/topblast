import type { Address } from "./types.js";

export type TradeVenue = "curve" | "uniswap-v4";

export interface CurveRoute {
  readonly venue: "curve";
  readonly token: Address;
  readonly curve: Address;
  readonly executable: true;
}

export interface V4Route {
  readonly venue: "uniswap-v4";
  readonly token: Address;
  readonly poolManager: Address;
  readonly universalRouter: Address;
  readonly hook: Address;
  readonly executable: boolean;
  readonly unavailableReason: string | null;
}

export type TokenRoute = CurveRoute | V4Route;

export function assertExecutableRoute(route: TokenRoute): void {
  if (!route.executable) {
    throw new Error(route.unavailableReason ?? "Trade route is not executable");
  }
}
