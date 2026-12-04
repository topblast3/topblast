import { launchProfileForChain, type Address, type Hex } from "@topblast/shared";

import type { QueryClient } from "./postgres-identity-repository.js";
import type { TokenRepository, TokenView } from "./token-service.js";

interface TokenRow {
  readonly chain_id: number;
  readonly token_address: string;
  readonly curve_address: string;
  readonly creator_address: string;
  readonly name: string;
  readonly symbol: string;
  readonly metadata_uri: string;
  readonly metadata_hash: string;
  readonly image_hash: string;
  readonly lifecycle_status: string;
  readonly native_raised: string;
  readonly launch_transaction_hash: string;
  readonly launch_block: string | number | bigint;
  readonly graduation_started_at: Date | string | null;
}

interface CursorRow {
  readonly launch_block: string | number | bigint;
}

const tokenColumns = `
  tokens.chain_id,
  tokens.token_address,
  tokens.curve_address,
  tokens.creator_address,
  tokens.name,
  tokens.symbol,
  tokens.metadata_uri,
  tokens.metadata_hash,
  tokens.image_hash,
  tokens.lifecycle_status,
  tokens.native_raised::text,
  tokens.launch_transaction_hash,
  tokens.launch_block,
  graduation_operations.threshold_reached_at as graduation_started_at`;

export class PostgresTokenRepository implements TokenRepository {
  constructor(private readonly database: QueryClient) {}

  async findByAddress(chainId: number, token: Address): Promise<TokenView | null> {
    const rows = await this.database.query<TokenRow>(
      `select ${tokenColumns}
       from tokens
       left join graduation_operations
         on graduation_operations.chain_id = tokens.chain_id
        and graduation_operations.token_address = tokens.token_address
       where tokens.chain_id = $1 and lower(tokens.token_address) = lower($2)
       limit 1`,
      [chainId, token],
    );
    return rows[0] ? tokenView(rows[0]) : null;
  }

  async list(chainId: number, limit: number, cursor: string | null): Promise<readonly TokenView[]> {
    const cursorBlock = cursor === null ? null : await this.cursorBlock(chainId, cursor as Address);
    if (cursor !== null && cursorBlock === null) return [];

    const rows = await this.database.query<TokenRow>(
      `select ${tokenColumns}
       from tokens
       left join graduation_operations
         on graduation_operations.chain_id = tokens.chain_id
        and graduation_operations.token_address = tokens.token_address
       where tokens.chain_id = $1
         and ($3::bigint is null
              or tokens.launch_block < $3
              or (tokens.launch_block = $3 and lower(tokens.token_address) < lower($4)))
       order by tokens.launch_block desc, lower(tokens.token_address) desc
       limit $2`,
      [chainId, limit, cursorBlock, cursor],
    );
    return rows.map(tokenView);
  }

  private async cursorBlock(chainId: number, cursor: Address): Promise<bigint | null> {
    const rows = await this.database.query<CursorRow>(
      `select launch_block
       from tokens
       where chain_id = $1 and lower(token_address) = lower($2)
       limit 1`,
      [chainId, cursor],
    );
    return rows[0] ? integer(rows[0].launch_block, "cursor launch block") : null;
  }
}

function tokenView(row: TokenRow): TokenView {
  const chainId = supportedChainId(row.chain_id);
  const profile = launchProfileForChain(chainId);
  if (!profile) throw new Error(`Chain ${chainId} has no approved launch profile`);
  return {
    chainId,
    address: address(row.token_address, "token"),
    curve: address(row.curve_address, "curve"),
    creator: address(row.creator_address, "creator"),
    name: row.name,
    symbol: row.symbol,
    metadataUri: row.metadata_uri,
    metadataHash: hash(row.metadata_hash, "metadata hash"),
    imageHash: hash(row.image_hash, "image hash"),
    lifecycle: lifecycle(row.lifecycle_status),
    nativeRaised: integer(row.native_raised, "native raised"),
    graduationThreshold: profile.graduationThresholdWei,
    graduationStartedAt: date(row.graduation_started_at),
    launchTransactionHash: hash(row.launch_transaction_hash, "launch transaction hash"),
  };
}

function supportedChainId(value: number): 4_663 | 46_630 | 99_901 | 99_801 {
  if (value !== 4_663 && value !== 46_630 && value !== 99_901 && value !== 99_801)
    throw new Error("Token row contains an unsupported chain ID");
  return value;
}

function lifecycle(value: string): TokenView["lifecycle"] {
  if (value === "active" || value === "graduating" || value === "graduated" || value === "failed") {
    return value;
  }
  throw new Error("Token row contains an unsupported lifecycle status");
}

function address(value: string, label: string): Address {
  if (!/^0x[a-fA-F0-9]{40}$/u.test(value))
    throw new Error(`Token row contains an invalid ${label} address`);
  return value as Address;
}

function hash(value: string, label: string): Hex {
  if (!/^0x[a-fA-F0-9]{64}$/u.test(value))
    throw new Error(`Token row contains an invalid ${label}`);
  return value as Hex;
}

function integer(value: string | number | bigint, label: string): bigint {
  try {
    const result = BigInt(value);
    if (result < 0n) throw new Error();
    return result;
  } catch {
    throw new Error(`Token row contains an invalid ${label}`);
  }
}

function date(value: Date | string | null): Date | null {
  if (value === null) return null;
  const result = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(result.getTime()))
    throw new Error("Token row contains an invalid graduation time");
  return result;
}
