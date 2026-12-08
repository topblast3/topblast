import { encodeFunctionData, getAddress, pad, toHex, type Address, type Hex } from "viem";

import { networkByChainId } from "./network-state";

/**
 * NTT Mode (Wormhole Native Token Transfers, burn & mint) between Robinhood Chain and Elysium.
 * A multichain token launches on its home chain, keeps one contract address on both chains, and
 * opens its bridge once it graduates. Mainnet only.
 */
export type NttChainId = 4_663 | 99_901;
export type NttBridgeStatus = "awaiting-graduation" | "expanding" | "live" | "paused";

export interface NttChain {
  readonly chainId: NttChainId;
  readonly manager: Address;
  readonly paused: boolean;
  /** Decimal string; null until the indexer read it. */
  readonly totalSupply: string | null;
}

/** The `ntt` field of a token from the Topblast API; null for a single-chain token. */
export interface NttToken {
  readonly homeChainId: NttChainId;
  readonly spokeChainId: NttChainId;
  readonly status: NttBridgeStatus;
  readonly chains: readonly NttChain[];
}

export type NttTransferStatus = "sent" | "inbound-queued" | "redeemed";

export interface NttTransfer {
  readonly digest: Hex;
  readonly token: Address;
  readonly sourceChainId: NttChainId | null;
  readonly destinationChainId: NttChainId | null;
  readonly sender: Address | null;
  readonly amount: string | null;
  readonly status: NttTransferStatus;
  readonly sentTransactionHash: Hex | null;
  readonly sentAt: string | null;
  readonly redeemedTransactionHash: Hex | null;
  readonly redeemedAt: string | null;
  readonly wormholescanUrl: string | null;
}

export const nttChainNames: Readonly<Record<NttChainId, string>> = {
  4_663: "Robinhood",
  99_901: "Elysium",
};

/** Wormhole chain IDs. */
export const wormholeChainIds: Readonly<Record<NttChainId, number>> = { 4_663: 72, 99_901: 74 };

/** Official NttManagerWithExecutor (Wormhole Executor relaying) on each chain. */
export const nttManagerWithExecutor: Readonly<Record<NttChainId, Address>> = {
  4_663: "0x0AdA5f1289Ee5EC07e397Ee86dB6bc861ce0A728",
  99_901: "0x476593e1Ffee280C577d1a49F91773Cc3bfDfcd4",
};

export const executorQuoteUrl = "https://executor.labsapis.com/v0/quote";

/** Gas the Executor relayer spends to redeem on the destination chain (NTT SDK default). */
export const executorGasLimit = 500_000n;

/** NTT moves amounts with 8 decimals; the 18-decimal token loses everything below 1e10. */
const trimUnit = 10n ** 10n;

export function isNttChainId(chainId: number): chainId is NttChainId {
  return chainId === 4_663 || chainId === 99_901;
}

export function otherNttChain(chainId: NttChainId): NttChainId {
  return chainId === 4_663 ? 99_901 : 4_663;
}

/** The NTT launch factory of a chain, or null when NTT Mode launches are not enabled there. */
export function nttFactoryAddress(chainId: number): Address | null {
  return isNttChainId(chainId) ? (networkByChainId(chainId)?.nttFactoryAddress ?? null) : null;
}

export function nttStatusLabel(status: NttBridgeStatus): string {
  if (status === "awaiting-graduation") return "Bridge opens after graduation";
  if (status === "expanding") return "Opening bridge";
  if (status === "paused") return "Bridge paused";
  return "Bridge live";
}

export type BridgeAvailability =
  | { readonly kind: "ready"; readonly source: NttChainId; readonly destination: NttChainId }
  | { readonly kind: "unavailable"; readonly message: string };

/** Whether the bridge can be used from the chain the visitor is on. */
export function bridgeAvailability(ntt: NttToken, viewChainId: number): BridgeAvailability {
  if (ntt.status === "awaiting-graduation") {
    return {
      kind: "unavailable",
      message: `Bridging opens once the token graduates on ${nttChainNames[ntt.homeChainId]}.`,
    };
  }
  if (ntt.status === "expanding") {
    return {
      kind: "unavailable",
      message: `The bridge to ${nttChainNames[ntt.spokeChainId]} is being set up. This usually takes a few minutes after graduation.`,
    };
  }
  if (ntt.status === "paused") {
    return {
      kind: "unavailable",
      message:
        "The bridge is paused for safety. Tokens stay safe on each chain; transfers resume once it is unpaused.",
    };
  }
  if (!isNttChainId(viewChainId) || !ntt.chains.some((chain) => chain.chainId === viewChainId)) {
    return { kind: "unavailable", message: "Switch to Robinhood or Elysium to bridge this token." };
  }
  return { kind: "ready", source: viewChainId, destination: otherNttChain(viewChainId) };
}

/** Rounds down to what NTT can move (8 decimals), so the transfer never reverts on dust. */
export function trimBridgeAmount(amount: bigint): bigint {
  return amount - (amount % trimUnit);
}

/** A 20-byte EVM address as a 32-byte Wormhole universal address. */
export function universalAddress(account: Address): Hex {
  return pad(account, { size: 32 });
}

/**
 * Transceiver instructions for the single Wormhole transceiver (index 0): skip Wormhole's
 * standard relayer, because the Executor relays the transfer instead.
 */
export const skipRelayTransceiverInstructions: Hex = "0x01000101";

/** Executor relay instructions: one GasInstruction (type 1, gasLimit u128, msgValue u128). */
export function gasRelayInstructions(gasLimit: bigint = executorGasLimit, msgValue = 0n): Hex {
  return `0x01${toHex(gasLimit, { size: 16 }).slice(2)}${toHex(msgValue, { size: 16 }).slice(2)}`;
}

const nttWithExecutorAbi = [
  {
    type: "function",
    name: "transfer",
    stateMutability: "payable",
    inputs: [
      { name: "nttManager", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "recipientChain", type: "uint16" },
      { name: "recipientAddress", type: "bytes32" },
      { name: "refundAddress", type: "bytes32" },
      { name: "encodedInstructions", type: "bytes" },
      {
        name: "executorArgs",
        type: "tuple",
        components: [
          { name: "value", type: "uint256" },
          { name: "refundAddress", type: "address" },
          { name: "signedQuote", type: "bytes" },
          { name: "instructions", type: "bytes" },
        ],
      },
      {
        name: "feeArgs",
        type: "tuple",
        components: [
          { name: "transferTokenFee", type: "uint256" },
          { name: "nativeTokenFee", type: "uint256" },
          { name: "payee", type: "address" },
        ],
      },
    ],
    outputs: [{ name: "msgId", type: "uint64" }],
  },
] as const;

export const nttManagerQuoteAbi = [
  {
    type: "function",
    name: "quoteDeliveryPrice",
    stateMutability: "view",
    inputs: [
      { name: "recipientChain", type: "uint16" },
      { name: "transceiverInstructions", type: "bytes" },
    ],
    outputs: [
      { name: "", type: "uint256[]" },
      { name: "", type: "uint256" },
    ],
  },
] as const;

export interface ExecutorQuote {
  readonly signedQuote: Hex;
  /** Native wei the Executor charges to relay on the destination chain. */
  readonly estimatedCost: bigint;
}

export interface BridgeTransferInput {
  readonly source: NttChainId;
  readonly destination: NttChainId;
  readonly manager: Address;
  readonly account: Address;
  readonly amount: bigint;
  readonly quote: ExecutorQuote;
  /** Wormhole core message fee from NttManager.quoteDeliveryPrice. */
  readonly deliveryPrice: bigint;
}

/**
 * The NttManagerWithExecutor.transfer call: burns `amount` on the source chain and pays the
 * Executor to mint it to the same wallet on the destination chain. No referrer fee is taken.
 */
export function buildBridgeTransfer(input: BridgeTransferInput) {
  const amount = trimBridgeAmount(input.amount);
  if (amount === 0n) throw new Error("Enter an amount of at least 0.00000001 tokens.");
  // API and wallet addresses can carry a mixed-case checksum that viem rejects; normalize.
  const account = getAddress(input.account.toLowerCase());
  const manager = getAddress(input.manager.toLowerCase());
  const recipient = universalAddress(account);
  const data = encodeFunctionData({
    abi: nttWithExecutorAbi,
    functionName: "transfer",
    args: [
      manager,
      amount,
      wormholeChainIds[input.destination],
      recipient,
      recipient,
      skipRelayTransceiverInstructions,
      {
        value: input.quote.estimatedCost,
        refundAddress: account,
        signedQuote: input.quote.signedQuote,
        instructions: gasRelayInstructions(),
      },
      { transferTokenFee: 0n, nativeTokenFee: 0n, payee: account },
    ],
  });
  return {
    to: nttManagerWithExecutor[input.source],
    data,
    value: input.deliveryPrice + input.quote.estimatedCost,
    amount,
  };
}

/** Request body for the Wormhole Executor quote API. */
export function executorQuoteRequest(source: NttChainId, destination: NttChainId) {
  return {
    srcChain: wormholeChainIds[source],
    dstChain: wormholeChainIds[destination],
    relayInstructions: gasRelayInstructions(),
  };
}

export function parseExecutorQuote(payload: unknown): ExecutorQuote {
  const value = payload as { signedQuote?: unknown; estimatedCost?: unknown };
  if (typeof value?.signedQuote !== "string" || !/^0x[0-9a-fA-F]+$/u.test(value.signedQuote)) {
    throw new Error("The bridge relayer did not return a quote.");
  }
  if (typeof value.estimatedCost !== "string" || !/^[0-9]+$/u.test(value.estimatedCost)) {
    throw new Error("The bridge relayer did not return a price.");
  }
  return { signedQuote: value.signedQuote as Hex, estimatedCost: BigInt(value.estimatedCost) };
}

export function transferStatusLabel(transfer: NttTransfer): string {
  if (transfer.status === "redeemed") return "Completed";
  if (transfer.status === "inbound-queued") return "Queued by rate limit";
  return "Waiting for Wormhole guardians";
}
