import {
  createPublicClient,
  encodeAbiParameters,
  encodeFunctionData,
  erc20Abi,
  getAddress,
  toHex,
} from "viem";
import { readTransport } from "./rpc-transport";

import type { EncodedTransaction } from "./trade-transaction";

type Hex = `0x${string}`;

/** Uniswap v4 pool key of a graduated Topblast pool, as the quote API returns it. */
export interface V4PoolKey {
  readonly currency0: Hex;
  readonly currency1: Hex;
  readonly fee: number;
  readonly tickSpacing: number;
  readonly hooks: Hex;
}

/** How to execute a graduated token's swap through the official Universal Router. */
export interface V4SwapExecution {
  readonly venue: "uniswap-v4";
  readonly universalRouter: Hex;
  readonly permit2: Hex;
  readonly poolKey: V4PoolKey;
  readonly zeroForOne: boolean;
}

/** Universal Router command and v4 router actions (Uniswap Commands.sol / Actions.sol). */
const V4_SWAP = 0x10;
const SWAP_EXACT_IN_SINGLE = 0x06;
const SETTLE_ALL = 0x0c;
const TAKE_ALL = 0x0f;

const universalRouterAbi = [
  {
    type: "function",
    name: "execute",
    stateMutability: "payable",
    inputs: [
      { name: "commands", type: "bytes" },
      { name: "inputs", type: "bytes[]" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [],
  },
] as const;

const permit2Abi = [
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "token", type: "address" },
      { name: "spender", type: "address" },
      { name: "amount", type: "uint160" },
      { name: "expiration", type: "uint48" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "user", type: "address" },
      { name: "token", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [
      { name: "amount", type: "uint160" },
      { name: "expiration", type: "uint48" },
      { name: "nonce", type: "uint48" },
    ],
  },
] as const;

const poolKeyComponents = [
  { name: "currency0", type: "address" },
  { name: "currency1", type: "address" },
  { name: "fee", type: "uint24" },
  { name: "tickSpacing", type: "int24" },
  { name: "hooks", type: "address" },
] as const;

/**
 * Exact-input single-pool swap through the Universal Router: V4_SWAP with
 * SWAP_EXACT_IN_SINGLE, SETTLE_ALL (input) and TAKE_ALL (output, at least minimumOut).
 * A buy pays native as msg.value; a sell pulls the token through Permit2.
 */
export function buildUniversalRouterSwapTransaction(input: {
  readonly execution: V4SwapExecution;
  readonly amountIn: bigint;
  readonly minimumOut: bigint;
}): EncodedTransaction {
  const { amountIn, minimumOut } = input;
  const execution = normalized(input.execution);
  const key = execution.poolKey;
  const [inputCurrency, outputCurrency] = execution.zeroForOne
    ? [key.currency0, key.currency1]
    : [key.currency1, key.currency0];
  const actions = toHex(new Uint8Array([SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL]));
  const params = [
    encodeAbiParameters(
      [
        {
          type: "tuple",
          components: [
            { name: "poolKey", type: "tuple", components: poolKeyComponents },
            { name: "zeroForOne", type: "bool" },
            { name: "amountIn", type: "uint128" },
            { name: "amountOutMinimum", type: "uint128" },
            { name: "hookData", type: "bytes" },
          ],
        },
      ],
      [
        {
          poolKey: key,
          zeroForOne: execution.zeroForOne,
          amountIn,
          amountOutMinimum: minimumOut,
          hookData: "0x",
        },
      ],
    ),
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [inputCurrency, amountIn]),
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [outputCurrency, minimumOut]),
  ];
  const swapInput = encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [actions, params]);
  return {
    to: execution.universalRouter,
    data: encodeFunctionData({
      abi: universalRouterAbi,
      functionName: "execute",
      args: [toHex(new Uint8Array([V4_SWAP])), [swapInput], deadline()],
    }),
    value: execution.zeroForOne ? toHex(amountIn) : "0x0",
  };
}

/** Lets the Universal Router pull `amount` of the token through Permit2 for 30 minutes. */
export function buildPermit2ApproveTransaction(input: {
  readonly execution: V4SwapExecution;
  readonly token: Hex;
  readonly amount: bigint;
}): EncodedTransaction {
  const execution = normalized(input.execution);
  return {
    to: execution.permit2,
    data: encodeFunctionData({
      abi: permit2Abi,
      functionName: "approve",
      args: [
        address(input.token),
        execution.universalRouter,
        input.amount,
        Math.floor(Date.now() / 1_000) + 30 * 60,
      ],
    }),
    value: "0x0",
  };
}

/** The approvals a sell still needs: ERC-20 to Permit2, then Permit2 to the router. */
export async function missingSellApprovals(input: {
  readonly rpcUrl: string;
  readonly account: Hex;
  readonly token: Hex;
  readonly amount: bigint;
  readonly execution: V4SwapExecution;
}): Promise<{ readonly erc20: boolean; readonly permit2: boolean }> {
  const client = createPublicClient({ transport: readTransport(input.rpcUrl) });
  const execution = normalized(input.execution);
  const token = address(input.token);
  const account = address(input.account);
  const [erc20Allowance, permit2Allowance] = await Promise.all([
    client.readContract({
      address: token,
      abi: erc20Abi,
      functionName: "allowance",
      args: [account, execution.permit2],
    }),
    client.readContract({
      address: execution.permit2,
      abi: permit2Abi,
      functionName: "allowance",
      args: [account, token, execution.universalRouter],
    }),
  ]);
  const [amount, expiration] = permit2Allowance;
  // Leave a minute of margin so the allowance cannot expire while the swap is pending.
  const permit2Valid = expiration > Math.floor(Date.now() / 1_000) + 60;
  return {
    erc20: erc20Allowance < input.amount,
    permit2: !permit2Valid || amount < input.amount,
  };
}

/** Checksums every address: viem rejects a mixed-case address with a wrong checksum. */
function address(value: Hex): Hex {
  return getAddress(value.toLowerCase());
}

function normalized(execution: V4SwapExecution): V4SwapExecution {
  const key = execution.poolKey;
  return {
    ...execution,
    universalRouter: address(execution.universalRouter),
    permit2: address(execution.permit2),
    poolKey: {
      ...key,
      currency0: address(key.currency0),
      currency1: address(key.currency1),
      hooks: address(key.hooks),
    },
  };
}

function deadline(): bigint {
  return BigInt(Math.floor(Date.now() / 1_000) + 20 * 60);
}
