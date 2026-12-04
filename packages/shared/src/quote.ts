import { isSupportedChainId } from "./chains.js";
import type { V4PoolKey } from "./route.js";
import type { Address, SupportedChainId } from "./types.js";

export type TradeSide = "buy" | "sell";

export interface QuoteRequest {
  readonly chainId: SupportedChainId;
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
  /**
   * Present only for an executable post-graduation route: how to execute the swap through
   * the official Uniswap Universal Router (V4_SWAP, exact input single).
   */
  readonly execution?: V4SwapExecution;
}

export interface V4SwapExecution {
  readonly venue: "uniswap-v4";
  readonly universalRouter: Address;
  readonly permit2: Address;
  readonly poolKey: V4PoolKey;
  /** true when the input is currency0 (native buy), false for a token sell. */
  readonly zeroForOne: boolean;
}

export function validateQuoteRequest(request: QuoteRequest): readonly string[] {
  const errors: string[] = [];

  if (!isSupportedChainId(request.chainId)) {
    errors.push("Quote chain ID must be a supported Topblast chain");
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
