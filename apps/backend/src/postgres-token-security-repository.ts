import type { Address, Hex } from "@topblast/shared";

import type { QueryClient } from "./postgres-identity-repository.js";
import type { TokenSecurityRecord, TokenSecurityRepository } from "./token-security-service.js";

interface SecurityRow {
  readonly token_address: string;
  readonly disposition: string | null;
  readonly transaction_hash: string | null;
}

export class PostgresTokenSecurityRepository implements TokenSecurityRepository {
  constructor(private readonly database: QueryClient) {}

  async findByToken(chainId: number, token: Address): Promise<TokenSecurityRecord | null> {
    const rows = await this.database.query<SecurityRow>(
      `select tokens.token_address, lp_dispositions.disposition,
              lp_dispositions.transaction_hash
       from tokens
       left join lp_dispositions
         on lp_dispositions.chain_id = tokens.chain_id
        and lp_dispositions.token_address = tokens.token_address
       where tokens.chain_id = $1
         and lower(tokens.token_address) = lower($2)
       limit 1`,
      [chainId, token],
    );
    const row = rows[0];
    if (row === undefined) return null;
    return {
      token: address(row.token_address),
      lpDisposition: row.disposition === "burned" ? "burned" : null,
      lpTransactionHash: row.transaction_hash === null ? null : hash(row.transaction_hash),
    };
  }
}

function address(value: string): Address {
  if (!/^0x[a-fA-F0-9]{40}$/u.test(value))
    throw new Error("Security row contains an invalid token");
  return value as Address;
}

function hash(value: string): Hex {
  if (!/^0x[a-fA-F0-9]{64}$/u.test(value))
    throw new Error("Security row contains an invalid transaction hash");
  return value as Hex;
}
