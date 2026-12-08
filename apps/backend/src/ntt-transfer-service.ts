import type { Address, Hex } from "@topblast/shared";

import { failure, type ApiResult } from "./api-result.js";
import type { QueryClient } from "./postgres-identity-repository.js";

/**
 * NTT Mode bridge transfers between Robinhood Chain 4663 and Elysium 99901, as the indexers of
 * both chains saw them. A transfer is "sent" once the source chain burned the tokens,
 * "inbound-queued" when the destination's inbound rate limit holds it, and "redeemed" once the
 * destination minted them. The Wormholescan link shows the guardian signatures (VAA) in between.
 */
export type NttTransferStatus = "sent" | "inbound-queued" | "redeemed";

export interface NttTransferView {
  readonly digest: Hex;
  readonly token: Address;
  readonly sourceChainId: 4_663 | 99_901 | null;
  readonly destinationChainId: 4_663 | 99_901 | null;
  readonly sender: Address | null;
  /** Wormhole universal address (32 bytes) of the recipient on the destination chain. */
  readonly recipient: Hex | null;
  readonly amount: bigint | null;
  readonly status: NttTransferStatus;
  readonly sentTransactionHash: Hex | null;
  readonly sentAt: Date | null;
  readonly redeemedTransactionHash: Hex | null;
  readonly redeemedAt: Date | null;
  readonly wormholescanUrl: string | null;
}

export interface NttTransferFilter {
  readonly token: Address | null;
  readonly sender: Address | null;
  readonly limit: number;
}

export interface NttTransferRepository {
  list(filter: NttTransferFilter): Promise<readonly NttTransferView[]>;
}

export class NttTransferService {
  /** repository is null while NTT Mode is off. */
  constructor(private readonly repository: NttTransferRepository | null) {}

  async list(filter: NttTransferFilter): Promise<ApiResult<readonly NttTransferView[]>> {
    if (this.repository === null) {
      return failure("not-found", "Multichain bridging is not available yet");
    }
    if (!Number.isInteger(filter.limit) || filter.limit < 1 || filter.limit > 100) {
      return failure("invalid-request", "List limit must be between 1 and 100");
    }
    if (filter.token === null && filter.sender === null) {
      return failure("invalid-request", "Filter transfers by token or by sender");
    }
    return { ok: true, data: await this.repository.list(filter) };
  }
}

interface TransferRow {
  readonly digest: string;
  readonly token_address: string;
  readonly source_chain_id: number | null;
  readonly destination_chain_id: number | null;
  readonly sender_address: string | null;
  readonly recipient: string | null;
  readonly amount: string | null;
  readonly status: string;
  readonly sent_transaction_hash: string | null;
  readonly sent_at: Date | string | null;
  readonly redeemed_transaction_hash: string | null;
  readonly redeemed_at: Date | string | null;
}

export class PostgresNttTransferRepository implements NttTransferRepository {
  constructor(private readonly database: QueryClient) {}

  async list(filter: NttTransferFilter): Promise<readonly NttTransferView[]> {
    const rows = await this.database.query<TransferRow>(
      `select digest, token_address, source_chain_id, destination_chain_id, sender_address,
              recipient, amount::text, status, sent_transaction_hash, sent_at,
              redeemed_transaction_hash, redeemed_at
         from ntt_transfers
        where ($1::text is null or lower(token_address) = lower($1))
          and ($2::text is null or lower(sender_address) = lower($2))
        order by coalesce(sent_at, redeemed_at) desc nulls last, digest
        limit $3`,
      [filter.token, filter.sender, filter.limit],
    );
    return rows.map(transferView);
  }
}

export function transferView(row: TransferRow): NttTransferView {
  const sentTransactionHash = optionalHash(row.sent_transaction_hash, "send transaction hash");
  return {
    digest: hash(row.digest, "digest"),
    token: address(row.token_address, "token"),
    sourceChainId: optionalChain(row.source_chain_id),
    destinationChainId: optionalChain(row.destination_chain_id),
    sender: row.sender_address === null ? null : address(row.sender_address, "sender"),
    recipient: optionalHash(row.recipient, "recipient"),
    amount: row.amount === null ? null : BigInt(row.amount),
    status: status(row.status),
    sentTransactionHash,
    sentAt: date(row.sent_at),
    redeemedTransactionHash: optionalHash(row.redeemed_transaction_hash, "redeem transaction hash"),
    redeemedAt: date(row.redeemed_at),
    wormholescanUrl:
      sentTransactionHash === null ? null : `https://wormholescan.io/#/tx/${sentTransactionHash}`,
  };
}

function status(value: string): NttTransferStatus {
  if (value === "sent" || value === "inbound-queued" || value === "redeemed") return value;
  throw new Error("Transfer row contains an unsupported status");
}

function optionalChain(value: number | null): 4_663 | 99_901 | null {
  if (value === null) return null;
  if (value !== 4_663 && value !== 99_901) throw new Error("Transfer row contains an unsupported chain");
  return value;
}

function address(value: string, label: string): Address {
  if (!/^0x[a-fA-F0-9]{40}$/u.test(value)) throw new Error(`Transfer row contains an invalid ${label}`);
  return value as Address;
}

function hash(value: string, label: string): Hex {
  if (!/^0x[a-fA-F0-9]{64}$/u.test(value)) throw new Error(`Transfer row contains an invalid ${label}`);
  return value as Hex;
}

function optionalHash(value: string | null, label: string): Hex | null {
  return value === null ? null : hash(value, label);
}

function date(value: Date | string | null): Date | null {
  if (value === null) return null;
  const result = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(result.getTime())) throw new Error("Transfer row contains an invalid time");
  return result;
}
