import { launchProfileForChain, type Address, type Hex } from "@topblast/shared";

import type { QueryClient } from "./postgres-identity-repository.js";
import type {
  NttBridgeStatus,
  NttChainView,
  NttTokenView,
  TokenListMode,
  TokenRepository,
  TokenView,
} from "./token-service.js";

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
  readonly ntt_home_chain_id?: number | null;
  readonly ntt_spoke_chain_id?: number | null;
  readonly ntt_graduated?: boolean | null;
  readonly ntt_status?: string | null;
  readonly ntt_bridges?: readonly NttBridgeRow[] | null;
}

interface NttBridgeRow {
  readonly chain_id: number;
  readonly manager_address: string;
  readonly paused: boolean;
  readonly total_supply: string | null;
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

// NTT Mode columns (migration 0006): the expansion row and both chains' bridge state. The
// expansion row lives with the home chain; the spoke chain has no curve and no token row.
const nttColumns = `,
  ntt_expansions.home_chain_id as ntt_home_chain_id,
  ntt_expansions.spoke_chain_id as ntt_spoke_chain_id,
  ntt_expansions.graduated as ntt_graduated,
  ntt_expansions.status as ntt_status,
  (select coalesce(json_agg(json_build_object(
            'chain_id', ntt_bridges.chain_id,
            'manager_address', ntt_bridges.manager_address,
            'paused', ntt_bridges.paused,
            'total_supply', ntt_bridges.total_supply::text
          ) order by ntt_bridges.chain_id), '[]'::json)
     from ntt_bridges
    where ntt_bridges.token_address = tokens.token_address) as ntt_bridges`;

const nttJoin = `
  left join ntt_expansions
    on ntt_expansions.token_address = tokens.token_address
   and ntt_expansions.home_chain_id = tokens.chain_id`;

export class PostgresTokenRepository implements TokenRepository {
  /** nttMode: NTT Mode is on (TOPBLAST_NTT_MODE_ENABLED) and migration 0006 is applied. */
  constructor(
    private readonly database: QueryClient,
    private readonly nttMode = false,
  ) {}

  private get columns(): string {
    return this.nttMode ? tokenColumns + nttColumns : tokenColumns;
  }

  private get joins(): string {
    return this.nttMode ? nttJoin : "";
  }

  async findByAddress(chainId: number, token: Address): Promise<TokenView | null> {
    const rows = await this.database.query<TokenRow>(
      `select ${this.columns}
       from tokens
       left join graduation_operations
         on graduation_operations.chain_id = tokens.chain_id
        and graduation_operations.token_address = tokens.token_address${this.joins}
       where tokens.chain_id = $1 and lower(tokens.token_address) = lower($2)
       limit 1`,
      [chainId, token],
    );
    return rows[0] ? tokenView(rows[0]) : null;
  }

  async list(
    chainId: number,
    limit: number,
    cursor: string | null,
    mode: TokenListMode = "all",
  ): Promise<readonly TokenView[]> {
    // Without NTT Mode every token is single-chain.
    if (mode === "ntt" && !this.nttMode) return [];
    const cursorBlock = cursor === null ? null : await this.cursorBlock(chainId, cursor as Address);
    if (cursor !== null && cursorBlock === null) return [];
    const modeFilter =
      !this.nttMode || mode === "all"
        ? ""
        : mode === "ntt"
          ? "and tokens.ntt_mode"
          : "and not tokens.ntt_mode";

    const rows = await this.database.query<TokenRow>(
      `select ${this.columns}
       from tokens
       left join graduation_operations
         on graduation_operations.chain_id = tokens.chain_id
        and graduation_operations.token_address = tokens.token_address${this.joins}
       where tokens.chain_id = $1
         ${modeFilter}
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
    ntt: nttView(row),
  };
}

function nttView(row: TokenRow): NttTokenView | null {
  if (row.ntt_home_chain_id === null || row.ntt_home_chain_id === undefined) return null;
  const chains = (row.ntt_bridges ?? []).map(
    (bridge): NttChainView => ({
      chainId: nttChainId(bridge.chain_id),
      manager: address(bridge.manager_address, "NTT manager"),
      paused: bridge.paused === true,
      totalSupply: bridge.total_supply === null ? null : integer(bridge.total_supply, "NTT supply"),
    }),
  );
  return {
    homeChainId: nttChainId(row.ntt_home_chain_id),
    spokeChainId: nttChainId(row.ntt_spoke_chain_id ?? Number.NaN),
    status: nttStatus(row.ntt_graduated === true, row.ntt_status ?? "pending", chains),
    chains,
  };
}

/** The bridge is live only once the keeper finished and both chains report unpaused. */
export function nttStatus(
  graduated: boolean,
  expansionStatus: string,
  chains: readonly NttChainView[],
): NttBridgeStatus {
  if (!graduated) return "awaiting-graduation";
  if (expansionStatus !== "completed" || chains.length < 2) return "expanding";
  return chains.some((chain) => chain.paused) ? "paused" : "live";
}

function nttChainId(value: number): 4_663 | 99_901 {
  if (value !== 4_663 && value !== 99_901) throw new Error("NTT row contains an unsupported chain ID");
  return value;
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
