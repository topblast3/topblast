import type { Address, Hex } from "./types.js";

export interface MarketOverview {
  readonly tokensLaunched: number;
  readonly trades24h: number;
  readonly volume24h: bigint;
}

export interface MarketTrade {
  readonly token: Address;
  readonly side: "buy" | "sell";
  readonly nativeAmount: bigint;
  readonly tokenAmount: bigint;
  readonly recipient: Address;
  readonly transactionHash: Hex;
  readonly blockTimestamp: Date;
}
