import { encodeFunctionData, toHex } from "viem";

const routerAbi = [
  {
    type: "function",
    name: "buy",
    stateMutability: "payable",
    inputs: [
      { name: "token", type: "address" },
      { name: "recipient", type: "address" },
      { name: "minTokensOut", type: "uint256" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "tokensOut", type: "uint256" }],
  },
  {
    type: "function",
    name: "sell",
    stateMutability: "nonpayable",
    inputs: [
      { name: "token", type: "address" },
      { name: "tokenAmount", type: "uint256" },
      { name: "minNativeOut", type: "uint256" },
      { name: "deadline", type: "uint256" },
      { name: "recipient", type: "address" },
    ],
    outputs: [{ name: "nativeOut", type: "uint256" }],
  },
] as const;

const tokenAbi = [
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "approved", type: "bool" }],
  },
] as const;

export interface EncodedTransaction {
  readonly to: `0x${string}`;
  readonly data: `0x${string}`;
  readonly value: `0x${string}`;
}

export function buildBuyTransaction(input: {
  readonly router: `0x${string}`;
  readonly token: `0x${string}`;
  readonly recipient: `0x${string}`;
  readonly amountIn: bigint;
  readonly minimumOut: bigint;
}): EncodedTransaction {
  return {
    to: input.router,
    data: encodeFunctionData({
      abi: routerAbi,
      functionName: "buy",
      args: [input.token, input.recipient, input.minimumOut, deadline()],
    }),
    value: toHex(input.amountIn),
  };
}

export function buildApprovalTransaction(input: {
  readonly router: `0x${string}`;
  readonly token: `0x${string}`;
  readonly amount: bigint;
}): EncodedTransaction {
  return {
    to: input.token,
    data: encodeFunctionData({
      abi: tokenAbi,
      functionName: "approve",
      args: [input.router, input.amount],
    }),
    value: "0x0",
  };
}

export function buildSellTransaction(input: {
  readonly router: `0x${string}`;
  readonly token: `0x${string}`;
  readonly recipient: `0x${string}`;
  readonly amountIn: bigint;
  readonly minimumOut: bigint;
}): EncodedTransaction {
  return {
    to: input.router,
    data: encodeFunctionData({
      abi: routerAbi,
      functionName: "sell",
      args: [input.token, input.amountIn, input.minimumOut, deadline(), input.recipient],
    }),
    value: "0x0",
  };
}

const curveAbi = [
  {
    type: "function",
    name: "graduate",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [],
  },
] as const;

export function buildGraduateTransaction(curve: `0x${string}`): EncodedTransaction {
  return {
    to: curve,
    data: encodeFunctionData({
      abi: curveAbi,
      functionName: "graduate",
    }),
    value: "0x0",
  };
}

function deadline(): bigint {
  return BigInt(Math.floor(Date.now() / 1_000) + 20 * 60);
}
