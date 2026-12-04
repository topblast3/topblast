import type { Address, Hex } from "@topblast/shared";

import type { IdentityRecord, IdentityRepository } from "./identity-service.js";

export interface QueryClient {
  query<Row>(statement: string, parameters: readonly unknown[]): Promise<readonly Row[]>;
}

interface IdentityRow {
  readonly chain_id: number;
  readonly account_address: string;
  readonly attestation_id: string | null;
  readonly expires_at: Date | string | null;
  readonly revoked: boolean;
}

export class PostgresIdentityRepository implements IdentityRepository {
  constructor(private readonly database: QueryClient) {}

  async findByAccount(chainId: number, account: Address): Promise<IdentityRecord | null> {
    const rows = await this.database.query<IdentityRow>(
      `select chain_id, account_address, attestation_id, expires_at, revoked
       from identities
       where chain_id = $1 and lower(account_address) = lower($2)
       limit 1`,
      [chainId, account],
    );
    const row = rows[0];
    return row === undefined ? null : identityRecord(row);
  }
}

function identityRecord(row: IdentityRow): IdentityRecord {
  if (
    row.chain_id !== 4_663 &&
    row.chain_id !== 46_630 &&
    row.chain_id !== 99_901 &&
    row.chain_id !== 99_801
  ) {
    throw new Error("Identity row contains an unsupported chain ID");
  }
  return {
    chainId: row.chain_id,
    account: address(row.account_address),
    attestationId: row.attestation_id === null ? null : hash(row.attestation_id),
    expiresAt: date(row.expires_at),
    revoked: row.revoked,
  };
}

function address(value: string): Address {
  if (!/^0x[a-fA-F0-9]{40}$/u.test(value))
    throw new Error("Identity row contains an invalid account");
  return value as Address;
}

function hash(value: string): Hex {
  if (!/^0x[a-fA-F0-9]{64}$/u.test(value)) {
    throw new Error("Identity row contains an invalid attestation ID");
  }
  return value as Hex;
}

function date(value: Date | string | null): Date | null {
  if (value === null) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new Error("Identity row contains an invalid expiry");
  return parsed;
}
