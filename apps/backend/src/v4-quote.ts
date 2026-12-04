import type { QuoteRequest, QuoteResponse, V4Route } from "@topblast/shared";

import type { ContractReadClient } from "./robinhood-quote-simulator.js";

const protocolFeeBps = 100n;
const bps = 10_000n;

/** Official Uniswap v4 Quoter: quoteExactInputSingle simulates the swap and reverts. */
const v4QuoterAbi = [
  {
    type: "function",
    name: "quoteExactInputSingle",
    // The Quoter is nonpayable (it reverts internally); eth_call is all it needs.
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          {
            name: "poolKey",
            type: "tuple",
            components: [
              { name: "currency0", type: "address" },
              { name: "currency1", type: "address" },
              { name: "fee", type: "uint24" },
              { name: "tickSpacing", type: "int24" },
              { name: "hooks", type: "address" },
            ],
          },
          { name: "zeroForOne", type: "bool" },
          { name: "exactAmount", type: "uint128" },
          { name: "hookData", type: "bytes" },
        ],
      },
    ],
    outputs: [
      { name: "amountOut", type: "uint256" },
      { name: "gasEstimate", type: "uint256" },
    ],
  },
] as const;

const curveCreatorFeeAbi = [
  {
    type: "function",
    name: "creatorFeeBps",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint16" }],
  },
] as const;

/**
 * Prices a graduated token's swap with the official V4 Quoter, through the Topblast hook,
 * so the hook's protocol and creator fees are already netted out of amountOut.
 * Buy (native in): the hook takes its fee from the input before the swap.
 * Sell (token in): the hook takes its fee from the gross native output.
 */
export async function quoteV4(
  client: ContractReadClient,
  request: QuoteRequest,
  route: V4Route,
): Promise<QuoteResponse> {
  const zeroForOne = request.side === "buy";
  const [rawQuote, rawCreatorBps] = await Promise.all([
    client.readContract({
      address: route.quoter,
      abi: v4QuoterAbi,
      functionName: "quoteExactInputSingle",
      args: [
        {
          poolKey: route.poolKey,
          zeroForOne,
          exactAmount: request.amountIn,
          hookData: "0x",
        },
      ],
    }),
    client.readContract({
      address: route.curve,
      abi: curveCreatorFeeAbi,
      functionName: "creatorFeeBps",
    }),
  ]);
  if (!Array.isArray(rawQuote) || typeof rawQuote[0] !== "bigint") {
    throw new Error("RPC returned an invalid v4 quote");
  }
  if (typeof rawCreatorBps !== "number" && typeof rawCreatorBps !== "bigint") {
    throw new Error("RPC returned an invalid creator fee");
  }
  const amountOut = rawQuote[0];
  const creatorFeeBps = BigInt(rawCreatorBps);
  // Fees are charged on the native side: the input for a buy, the gross output for a sell.
  const feeBase = zeroForOne
    ? request.amountIn
    : (amountOut * bps) / (bps - protocolFeeBps - creatorFeeBps);

  return {
    amountIn: request.amountIn,
    amountOut,
    protocolFee: (feeBase * protocolFeeBps) / bps,
    creatorFee: (feeBase * creatorFeeBps) / bps,
    protectionTax: 0n,
    limits: {
      minimumOut: (amountOut * BigInt(10_000 - request.slippageBps)) / 10_000n,
      maximumInput: null,
      remainingWalletAllowance: null,
    },
    willRevert: amountOut === 0n,
    revertReason: amountOut === 0n ? "This amount is too small to swap in the pool" : null,
    execution: {
      venue: "uniswap-v4",
      universalRouter: route.universalRouter,
      permit2: route.permit2,
      poolKey: route.poolKey,
      zeroForOne,
    },
  };
}
