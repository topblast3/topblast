import type pg from "pg";
import {
  encodeAbiParameters,
  keccak256,
  parseAbiItem,
  type Address,
  type Hex,
} from "viem";

import { recordEvent, tryDecode, type RpcLog, type WorkerContext } from "./worker-events.js";

/** Uniswap v4 PoolManager Swap: amounts are the caller's deltas (negative = paid in). */
export const v4SwapEvent = parseAbiItem(
  "event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)",
);

/** TopBlastHook protocol fee; the creator fee comes from the token row. */
const protocolFeeBps = 100n;
const bps = 10_000n;
const nativeCurrency: Address = "0x0000000000000000000000000000000000000000";

export interface V4IndexConfiguration {
  readonly poolManager: Address;
  readonly hook: Address;
  readonly lpFee: number;
  readonly tickSpacing: number;
  /** Hook of the NTT launch stack; NTT tokens (tokens.ntt_mode) graduate into its pools. */
  readonly nttHook?: Address;
}

export interface GraduatedPool {
  readonly poolId: Hex;
  readonly token: Address;
  readonly curve: Address;
  readonly creatorFeeBps: bigint;
}

/** Pool ID of a graduated Topblast pool: keccak256(abi.encode(PoolKey)), native as currency0. */
export function topblastPoolId(
  token: Address,
  configuration: V4IndexConfiguration,
  hook: Address = configuration.hook,
): Hex {
  return keccak256(
    encodeAbiParameters(
      [
        { type: "address" },
        { type: "address" },
        { type: "uint24" },
        { type: "int24" },
        { type: "address" },
      ],
      [nativeCurrency, token, configuration.lpFee, configuration.tickSpacing, hook],
    ),
  );
}

/**
 * Topblast pools whose swaps are indexed: every token that has started graduating, plus
 * tokens graduating in the current batch (so a swap in the graduation batch is not missed).
 */
export async function graduatedPools(
  database: Pick<pg.Pool, "query">,
  chainId: number,
  configuration: V4IndexConfiguration,
  graduatingCurves: readonly Address[],
): Promise<GraduatedPool[]> {
  // tokens.ntt_mode exists once migration 0006 is applied, which NTT indexing requires.
  const nttColumn = configuration.nttHook === undefined ? "false" : "ntt_mode";
  const result = await database.query(
    `select token_address, curve_address, creator_fee_bps, ${nttColumn} as ntt_mode
       from tokens
      where chain_id = $1
        and (lifecycle_status <> 'active' or lower(curve_address) = any($2::text[]))`,
    [chainId, graduatingCurves.map((curve) => curve.toLowerCase())],
  );
  return result.rows.map((row) => ({
    poolId: topblastPoolId(
      row.token_address as Address,
      configuration,
      row.ntt_mode === true && configuration.nttHook ? configuration.nttHook : configuration.hook,
    ),
    token: row.token_address as Address,
    curve: row.curve_address as Address,
    creatorFeeBps: BigInt(row.creator_fee_bps),
  }));
}

interface SwapArgs {
  readonly id: Hex;
  readonly amount0: bigint;
  readonly amount1: bigint;
}

/**
 * Records a post-graduation swap as a trade, in the units the curve trades use:
 * a buy's native amount is what the trader paid (pool input plus the hook fee taken before
 * the swap), a sell's is what the trader received (pool output minus the hook fee).
 */
export async function indexV4SwapLog(
  client: pg.PoolClient,
  log: RpcLog,
  pools: ReadonlyMap<string, GraduatedPool>,
  context: WorkerContext & { readonly getTransactionSender: (hash: Hex) => Promise<Address> },
): Promise<void> {
  const decoded = tryDecode([v4SwapEvent], log);
  if (!decoded || decoded.eventName !== "Swap") return;
  const args = decoded.args as unknown as SwapArgs;
  const pool = pools.get(args.id.toLowerCase());
  if (!pool) return;

  const trade = v4Trade(args.amount0, args.amount1, pool.creatorFeeBps);
  if (trade === null) return;
  const [timestamp, trader] = await Promise.all([
    context.getBlockTimestamp(log.blockNumber),
    context.getTransactionSender(log.transactionHash),
  ]);
  await client.query(
    `insert into trades
       (chain_id, token_address, curve_address, trader_address, recipient_address, side,
        native_amount, token_amount, native_raised_after, transaction_hash, log_index,
        block_number, block_timestamp)
     select $1, $2, $3, $4, $4, $5, $6, $7, coalesce(t.native_raised, 0), $8, $9, $10, $11
       from tokens t
      where t.chain_id = $1 and t.token_address = $2
     on conflict (chain_id, transaction_hash, log_index) do nothing`,
    [
      context.chainId,
      pool.token,
      pool.curve,
      trader,
      trade.side,
      trade.nativeAmount.toString(),
      trade.tokenAmount.toString(),
      log.transactionHash,
      log.logIndex,
      log.blockNumber.toString(),
      timestamp,
    ],
  );
  await recordEvent({
    client,
    log,
    name: "V4Swap",
    payload: decoded.args,
    chainId: context.chainId,
  });
}

export function v4Trade(
  amount0: bigint,
  amount1: bigint,
  creatorFeeBps: bigint,
): { side: "buy" | "sell"; nativeAmount: bigint; tokenAmount: bigint } | null {
  const feeBps = protocolFeeBps + creatorFeeBps;
  // Buy: native (currency0) paid in, tokens out.
  if (amount0 < 0n && amount1 > 0n) {
    const poolInput = -amount0;
    return { side: "buy", nativeAmount: (poolInput * bps) / (bps - feeBps), tokenAmount: amount1 };
  }
  // Sell: tokens paid in, native out.
  if (amount1 < 0n && amount0 > 0n) {
    const fee = (amount0 * protocolFeeBps) / bps + (amount0 * creatorFeeBps) / bps;
    return { side: "sell", nativeAmount: amount0 - fee, tokenAmount: -amount1 };
  }
  return null;
}
