import type { Address } from "./types.js";

export type TradeSide = "buy" | "sell";

export interface QuoteRequest {
  readonly chainId: 4_663 | 46_630;
  readonly token: Address;
  readonly sender: Address;
  readonly recipient: Address;
  readonly side: TradeSide;
  readonly amountIn: bigint;
  readonly slippageBps: number;
}

export interface TradeLimits {
  readonly minimumOut: bigint;
  readonly maximumInput: bigint | null;
  readonly remainingWalletAllowance: bigint | null;
}

export interface QuoteResponse {
  readonly amountIn: bigint;
  readonly amountOut: bigint;
  readonly protocolFee: bigint;
  readonly creatorFee: bigint;
  readonly protectionTax: bigint;
  readonly limits: TradeLimits;
  readonly willRevert: boolean;
  readonly revertReason: string | null;
}

export function validateQuoteRequest(request: QuoteRequest): readonly string[] {
  const errors: string[] = [];

  if (request.chainId !== 4_663 && request.chainId !== 46_630) {
    errors.push("Quote chain ID must be Robinhood testnet or mainnet");
  }

  if (request.amountIn <= 0n) {
    errors.push("Quote input amount must be positive");
  }

  if (!Number.isInteger(request.slippageBps) || request.slippageBps < 0) {
    errors.push("Slippage must be a non-negative integer");
  }

  if (request.slippageBps > 5_000) {
    errors.push("Slippage must not exceed 50 percent");
  }

  return errors;
}
