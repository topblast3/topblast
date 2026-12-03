import type { Address, Hex, MarketOverview, MarketTrade } from "@topblast/shared";

import type { QueryClient } from "./postgres-identity-repository.js";
import type { MarketRepository } from "./market-service.js";

interface OverviewRow {
  readonly tokens_launched: string | number | bigint;
  readonly trades_24h: string | number | bigint;
  readonly volume_24h: string | number | bigint;
}

interface TradeRow {
  readonly token_address: string;
  readonly side: string;
  readonly native_amount: string | number | bigint;
  readonly token_amount: string | number | bigint;
  readonly recipient_address: string;
  readonly transaction_hash: string;
  readonly block_timestamp: Date | string;
}

export class PostgresMarketRepository implements MarketRepository {
  constructor(private readonly database: QueryClient) {}

  async overview(chainId: number): Promise<MarketOverview> {
    const rows = await this.database.query<OverviewRow>(
      `select
         (select count(*) from tokens where chain_id = $1) as tokens_launched,
         count(*) filter (where block_timestamp >= now() - interval '24 hours') as trades_24h,
         coalesce(
           sum(native_amount) filter (where block_timestamp >= now() - interval '24 hours'),
           0
         ) as volume_24h
       from trades
       where chain_id = $1`,
      [chainId],
    );
    const row = rows[0];
    if (!row) throw new Error("Market overview query returned no row");
    return {
      tokensLaunched: safeNumber(row.tokens_launched, "token count"),
      trades24h: safeNumber(row.trades_24h, "trade count"),
      volume24h: integer(row.volume_24h, "trade volume"),
    };
  }

  async recentTrades(
    chainId: number,
    limit: number,
    token: Address | null = null,
  ): Promise<readonly MarketTrade[]> {
    const rows = await this.database.query<TradeRow>(
      `select
         token_address,
         side,
         native_amount::text,
         token_amount::text,
         recipient_address,
         transaction_hash,
         block_timestamp
       from trades
       where chain_id = $1
         and ($3::text is null or lower(token_address) = lower($3::text))
       order by block_number desc, log_index desc
       limit $2`,
      [chainId, limit, token],
    );
    return rows.map(trade);
  }
}

function trade(row: TradeRow): MarketTrade {
  if (row.side !== "buy" && row.side !== "sell") {
    throw new Error("Trade row contains an unsupported side");
  }
  const timestamp =
    row.block_timestamp instanceof Date ? row.block_timestamp : new Date(row.block_timestamp);
  if (Number.isNaN(timestamp.getTime())) throw new Error("Trade row contains an invalid timestamp");
  return {
    token: address(row.token_address, "token"),
    side: row.side,
    nativeAmount: integer(row.native_amount, "native amount"),
    tokenAmount: integer(row.token_amount, "token amount"),
    recipient: address(row.recipient_address, "recipient"),
    transactionHash: hash(row.transaction_hash),
    blockTimestamp: timestamp,
  };
}

function safeNumber(value: string | number | bigint, label: string): number {
  const parsed = integer(value, label);
  const result = Number(parsed);
  if (!Number.isSafeInteger(result)) throw new Error(`Market row contains an unsafe ${label}`);
  return result;
}

function integer(value: string | number | bigint, label: string): bigint {
  try {
    const result = BigInt(value);
    if (result < 0n) throw new Error();
    return result;
  } catch {
    throw new Error(`Market row contains an invalid ${label}`);
  }
}

function address(value: string, label: string): Address {
  if (!/^0x[a-fA-F0-9]{40}$/u.test(value)) {
    throw new Error(`Trade row contains an invalid ${label} address`);
  }
  return value as Address;
}

function hash(value: string): Hex {
  if (!/^0x[a-fA-F0-9]{64}$/u.test(value)) {
    throw new Error("Trade row contains an invalid transaction hash");
  }
  return value as Hex;
}
