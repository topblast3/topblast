"use client";

import { useEffect, useState } from "react";
import {
  createPublicClient,
  encodeAbiParameters,
  keccak256,
  parseAbi,
  parseAbiItem,
  zeroAddress,
  type PublicClient,
} from "viem";
import { readTransport } from "../rpc-transport";

import type { TokenDetail } from "../token-detail-state";
import {
  curvePriceWei,
  type HolderBalance,
  holderBalances,
  marketCapWei,
  poolPriceWei,
} from "../token-market-state";

const curveAbi = parseAbi([
  "function config() view returns (uint256 graduationThresholdNative, uint256 virtualNativeReserve, uint256 virtualTokenReserve, uint16 sniperTaxStartBps, uint32 sniperTaxDecaySeconds, uint16 maxWalletBps, uint32 maxWalletWindowSeconds, uint256 launchFeeNative)",
  "function nativeRaised() view returns (uint256)",
  "function graduationPool() view returns (address)",
  "function feeVault() view returns (address)",
  "function factory() view returns (address)",
  "function graduationState() view returns (uint8)",
]);
const factoryAbi = parseAbi(["function graduationAdapter() view returns (address)"]);
const adapterAbi = parseAbi([
  "function hook() view returns (address)",
  "function lpFee() view returns (uint24)",
  "function tickSpacing() view returns (int24)",
  "function positionManager() view returns (address)",
]);
const positionManagerAbi = parseAbi(["function poolManager() view returns (address)"]);
const poolManagerAbi = parseAbi(["function extsload(bytes32 slot) view returns (bytes32)"]);
/** PoolManager storage slot of the `pools` mapping (StateLibrary.POOLS_SLOT). */
const poolsSlot = 6n;
const transferEvent = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)",
);
const creatorFeeEvent = parseAbiItem(
  "event CreatorFeeDeposited(address indexed token, address indexed creator, uint256 amount)",
);
const initialLogSpan = 500_000n;
const minLogSpan = 2_000n;
const maxLogRequests = 200;

export interface CreatorFeeDeposit {
  readonly amount: bigint;
  readonly transactionHash: `0x${string}`;
  readonly blockNumber: bigint;
}

export interface TokenMarket {
  readonly priceWei: bigint | null;
  readonly marketCapWei: bigint | null;
  /** ETH raised by the curve, read from the contract (null until read). */
  readonly nativeRaisedWei: bigint | null;
  /** Null while loading or when the history could not be read. */
  readonly holders: readonly HolderBalance[] | null;
  readonly creatorFees: {
    readonly total: bigint;
    readonly deposits: readonly CreatorFeeDeposit[];
  } | null;
  readonly historyError: string | null;
}

const empty: TokenMarket = {
  priceWei: null,
  marketCapWei: null,
  nativeRaisedWei: null,
  holders: null,
  creatorFees: null,
  historyError: null,
};

/**
 * Reads price and market cap from the curve contract, and holders and creator fee
 * deposits from onchain events, using the selected network's public RPC.
 * `refreshKey` reloads everything, for example after a trade.
 */
export function useTokenMarket(
  token: TokenDetail,
  rpcUrl: string,
  refreshKey: number,
): TokenMarket {
  const [market, setMarket] = useState<TokenMarket>(empty);

  useEffect(() => {
    let cancelled = false;
    const client = createPublicClient({ transport: readTransport(rpcUrl) });
    const curve = { address: token.curve, abi: curveAbi } as const;

    void (async () => {
      try {
        const [config, raised, graduationState] = await Promise.all([
          client.readContract({ ...curve, functionName: "config" }),
          client.readContract({ ...curve, functionName: "nativeRaised" }),
          client.readContract({ ...curve, functionName: "graduationState" }),
        ]);
        // The curve zeroes nativeRaised when it graduates, so a graduated token is priced
        // from its Uniswap v4 pool instead of the curve formula.
        const priceWei =
          graduationState === 2
            ? await graduatedPoolPriceWei(client as PublicClient, token.curve, token.address)
            : curvePriceWei(config[1], config[2], raised);
        if (!cancelled) {
          setMarket((current) => ({
            ...current,
            priceWei,
            marketCapWei: priceWei === null ? null : marketCapWei(priceWei),
            nativeRaisedWei: raised,
          }));
        }
      } catch (error) {
        console.error("Topblast price read failed", { token: token.address, error });
      }

      try {
        // Robinhood Chain and Elysium are Arbitrum Orbit chains, where `block.number` inside a
        // contract is the parent-chain block. `launchedAtBlock()` is therefore not a
        // block of this chain, so the scan starts at the launch transaction's block.
        const [receipt, latest, pool, feeVault] = await Promise.all([
          client.getTransactionReceipt({ hash: token.launchTransactionHash }),
          client.getBlockNumber(),
          client
            .readContract({ ...curve, functionName: "graduationPool" })
            .catch(() => zeroAddress),
          client.readContract({ ...curve, functionName: "feeVault" }),
        ]);
        const transfers: { from: `0x${string}`; to: `0x${string}`; value: bigint }[] = [];
        const deposits: CreatorFeeDeposit[] = [];
        let start = receipt.blockNumber;
        let span = initialLogSpan;
        let requests = 0;
        while (start <= latest) {
          if (cancelled) return;
          if (requests >= maxLogRequests) throw new Error("Token history is too long to scan here.");
          requests += 1;
          const end = start + span - 1n < latest ? start + span - 1n : latest;
          let transferLogs;
          let feeLogs;
          try {
            [transferLogs, feeLogs] = await Promise.all([
              client.getLogs({
                address: token.address,
                event: transferEvent,
                fromBlock: start,
                toBlock: end,
              }),
              client.getLogs({
                address: feeVault,
                event: creatorFeeEvent,
                args: { token: token.address },
                fromBlock: start,
                toBlock: end,
              }),
            ]);
          } catch (error) {
            // RPCs cap the block range or result size of eth_getLogs. Retry smaller.
            if (span <= minLogSpan) throw error;
            span /= 4n;
            if (span < minLogSpan) span = minLogSpan;
            continue;
          }
          for (const log of transferLogs) {
            const { from, to, value } = log.args;
            if (from && to && value !== undefined) transfers.push({ from, to, value });
          }
          for (const log of feeLogs) {
            if (log.args.amount !== undefined && log.transactionHash && log.blockNumber !== null) {
              deposits.push({
                amount: log.args.amount,
                transactionHash: log.transactionHash,
                blockNumber: log.blockNumber,
              });
            }
          }
          start = end + 1n;
        }
        deposits.reverse();
        if (!cancelled) {
          setMarket((current) => ({
            ...current,
            holders: holderBalances(transfers, [token.curve, pool]),
            creatorFees: {
              total: deposits.reduce((sum, deposit) => sum + deposit.amount, 0n),
              deposits,
            },
            historyError: null,
          }));
        }
      } catch (error) {
        console.error("Topblast token history read failed", { token: token.address, error });
        if (!cancelled) {
          setMarket((current) => ({
            ...current,
            historyError: "Onchain history could not be read from the network RPC.",
          }));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [rpcUrl, token.address, token.curve, token.launchTransactionHash, refreshKey]);

  return market;
}

/**
 * Spot price in wei per whole token of a graduated token's Uniswap v4 pool (native ETH is
 * currency0). The pool key is rebuilt from the factory's graduation adapter and checked
 * against the curve's recorded pool, so a replaced adapter yields null instead of a wrong
 * pool; null also when the pool is not initialized.
 */
async function graduatedPoolPriceWei(
  client: PublicClient,
  curve: `0x${string}`,
  token: `0x${string}`,
): Promise<bigint | null> {
  const [factory, recordedPool] = await Promise.all([
    client.readContract({ address: curve, abi: curveAbi, functionName: "factory" }),
    client.readContract({ address: curve, abi: curveAbi, functionName: "graduationPool" }),
  ]);
  const adapter = await client.readContract({
    address: factory,
    abi: factoryAbi,
    functionName: "graduationAdapter",
  });
  const adapterContract = { address: adapter, abi: adapterAbi } as const;
  const [hook, lpFee, tickSpacing, positionManager] = await Promise.all([
    client.readContract({ ...adapterContract, functionName: "hook" }),
    client.readContract({ ...adapterContract, functionName: "lpFee" }),
    client.readContract({ ...adapterContract, functionName: "tickSpacing" }),
    client.readContract({ ...adapterContract, functionName: "positionManager" }),
  ]);
  const poolId = keccak256(
    encodeAbiParameters(
      [
        { type: "address" },
        { type: "address" },
        { type: "uint24" },
        { type: "int24" },
        { type: "address" },
      ],
      [zeroAddress, token, lpFee, tickSpacing, hook],
    ),
  );
  // The curve records the pool as the low 160 bits of the pool ID.
  if (`0x${poolId.slice(-40)}`.toLowerCase() !== recordedPool.toLowerCase()) return null;
  const poolManager = await client.readContract({
    address: positionManager,
    abi: positionManagerAbi,
    functionName: "poolManager",
  });
  const slot0 = await client.readContract({
    address: poolManager,
    abi: poolManagerAbi,
    functionName: "extsload",
    args: [
      keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [poolId, poolsSlot])),
    ],
  });
  const sqrtPriceX96 = BigInt(slot0) & ((1n << 160n) - 1n);
  return poolPriceWei(sqrtPriceX96);
}
